import { tail } from '../../harness/core/events'
import type { Ask, Norm } from '../../harness/core/norm'
import { plain } from '../../shared/text'
import type { Mark } from './jobs'
import { finish } from './report'
import { closeOpen, type RunPorts, type RunState, runState, take } from './run-state'
import type { Exit, Feed, Piece, StepChunk, StepUsage, Timer } from './step'

const MISSING_MODEL = /refused model|model.*not found|not found.*model|unknown model|invalid model|no such model|model.*does not exist/i
const STDERR_SHOWN = 2000
export type RunResult = { aborted: boolean; signed: string; usage: StepUsage | null; block: number; next?: string }

export type EngineHost = {
  readonly name: string
  readonly where?: string
  readonly timeoutMinutes: number
  after(ms: number, wake: () => void): Timer
  save(session: string, folder?: string): Promise<void>
  answer(ask: Ask): void
  failPeers(): void
  listPeers(asked: { readonly id: string; readonly child?: string }): void
  close(stopped: 'limit' | 'abort' | undefined): Promise<void>
  askStop(): Promise<boolean>
  endInput(): Promise<void>
  terminate(): Promise<void>
  interrupt(): string | undefined
  steersLeft(steered: number): string[]
  undelivered(steered: number): string | undefined
  nearest(model: string): string[]
}

export type EngineInput = {
  readonly ports: RunPorts
  readonly parse: (line: string) => Norm[]
  readonly block: number
  readonly prompt: string
  readonly model: string | undefined
  readonly models: readonly string[]
  readonly signal: AbortSignal
}

type Chunk = StepChunk | Mark
type Stop = 'limit' | 'abort'

type Loop = {
  readonly s: RunState
  readonly take: (line: string) => Chunk[]
  buffer: string
  stderr: string
  failure: string
  stopped: Stop | undefined
  exited: boolean
  dropped: boolean
  timer: Timer | undefined
}

function deadline(host: EngineHost, signal: AbortSignal, loop: Loop): Promise<Stop> {
  return new Promise<Stop>((resolve) => {
    if (signal.aborted) resolve('abort')
    else signal.addEventListener('abort', () => resolve('abort'), { once: true })
    loop.timer = host.after(host.timeoutMinutes * 60_000, () => resolve('limit'))
  })
}

async function* ingest(host: EngineHost, loop: Loop, text: string): AsyncGenerator<Chunk, void> {
  const state = loop.s
  loop.buffer += text
  const lines = loop.buffer.split('\n')
  loop.buffer = lines.pop() ?? ''
  for (const line of lines) for (const chunk of loop.take(line)) yield chunk
  while (state.asks.length > 0) host.answer(state.asks.shift() as Ask)
  for (const asked of state.lists.splice(0)) host.listPeers(asked)
  if (state.issued !== undefined) {
    await host.save(state.issued.id, state.issued.folder)
    state.issued = undefined
  }
}

async function* pump(pieces: AsyncIterator<Piece, Exit>, host: EngineHost, loop: Loop, until: Promise<Stop>): AsyncGenerator<Chunk, void> {
  for (;;) {
    const first = await Promise.race([
      pieces.next().then((piece) => ({ kind: 'piece' as const, piece })),
      until.then((why) => ({ kind: why })),
    ])
    if (first.kind !== 'piece') {
      loop.stopped = first.kind
      return
    }
    if (first.piece.done) {
      loop.exited = true
      return
    }
    const piece = first.piece.value
    if (piece.stream === 'stderr') loop.stderr += piece.text
    else yield* ingest(host, loop, piece.text)
  }
}

function lostNotice(host: EngineHost, state: RunState): string | undefined {
  return state.lost
    ? `${host.name} could not find this agent's earlier session, so this message did not run. Send it again to start a new ${host.name} session.`
    : undefined
}

function failureOf(host: EngineHost, loop: Loop, exit: Exit, why: string): string {
  const state = loop.s
  if (state.error) return state.error
  if (exit.code === 0 && state.writer.report.trim()) return ''
  if (loop.dropped) return `The ssh connection to ${host.where} failed.\n${why}`
  return exit.code !== 0 ? `${host.name} exited with ${exit.code ?? exit.signal}.\n${why}` : `${host.name} ended with no answer.\n${why}`
}

function didYouMean(host: EngineHost, input: EngineInput, failure: string): string {
  const model = input.model
  if (!model || input.models.includes(model)) return ''
  if (!failure.toLowerCase().includes(model.toLowerCase()) || !MISSING_MODEL.test(failure)) return ''
  const near = host.nearest(model)
  return near.length > 0 ? `\nDid you mean ${near.join(', ')}?` : ''
}

function onlyCompacted(input: EngineInput, state: RunState, exit: Exit): boolean {
  return exit.code === 0 && !state.writer.report.trim() && state.compacted && /^\/compact\b/.test(input.prompt.trim()) && !state.error
}

async function settleExit(host: EngineHost, input: EngineInput, loop: Loop, exit: Exit): Promise<string> {
  const lost = lostNotice(host, loop.s)
  if (lost !== undefined) await host.save('')
  if (lost === undefined && onlyCompacted(input, loop.s, exit)) loop.s.writer.report = 'Compacted the conversation.'
  const why = plain(loop.stderr) || '(no stderr)'
  const full = lost ?? failureOf(host, loop, exit, why)
  const shown = lost ?? failureOf(host, loop, exit, tail(why, STDERR_SHOWN))
  return shown + didYouMean(host, input, full)
}

async function* exited(feed: Feed, host: EngineHost, input: EngineInput, loop: Loop): AsyncGenerator<Chunk, void> {
  for (const chunk of loop.take(loop.buffer)) yield chunk
  if (loop.s.issued !== undefined) await host.save(loop.s.issued.id, loop.s.issued.folder)
  const exit = await feed.result
  loop.dropped = host.where !== undefined && exit.code === SSH_FAILED && !loop.stderr.includes(RELAY_SAYS)
  loop.failure = await settleExit(host, input, loop, exit)
}

async function* cutOff(host: EngineHost, loop: Loop): AsyncGenerator<Chunk, void> {
  const rest = loop.take(loop.buffer)
  if (loop.stopped === 'limit') for (const chunk of rest) yield chunk
  const why = plain(loop.stderr)
  if (loop.stopped === 'limit' && why && !loop.s.writer.report.trim())
    loop.s.notices.push(`${host.name}'s stderr:\n${tail(why, STDERR_SHOWN)}`)
  if (loop.s.issued !== undefined) await host.save(loop.s.issued.id, loop.s.issued.folder)
}

const STOP_GRACE_MS = 3000
const SSH_FAILED = 255
const RELAY_SAYS = 'acp relay: '

async function drain(pieces: AsyncIterator<Piece, Exit>): Promise<void> {
  for (;;) if ((await pieces.next()).done) return
}

async function letItStop(feed: Feed, pieces: AsyncIterator<Piece, Exit>, host: EngineHost): Promise<boolean> {
  let timer: Timer | undefined
  const grace = new Promise<false>((resolve) => (timer = host.after(STOP_GRACE_MS, () => resolve(false))))
  void drain(pieces).catch(() => {})
  const asked = await Promise.race([host.askStop(), grace])
  const ended = asked && (await Promise.race([feed.result.then(() => true), grace]))
  timer?.cancel()
  return ended
}

async function release(feed: Feed, pieces: AsyncIterator<Piece, Exit>, host: EngineHost, loop: Loop): Promise<void> {
  host.failPeers()
  if (loop.exited) await host.endInput()
  else if (!(await letItStop(feed, pieces, host))) await host.terminate()
  loop.timer?.cancel()
  await host.close(loop.stopped)
}

function closingReason(host: EngineHost, stopped: Stop | undefined): string {
  if (stopped === 'limit') return `stopped at the ${host.timeoutMinutes}-minute limit`
  return stopped === 'abort' ? 'interrupted' : 'the run ended before this call finished'
}

function closing(host: EngineHost, loop: Loop): Mark[] {
  const state = loop.s
  const left = [...state.open].filter(([id]) => !state.compacting.has(id)).map(([, title]) => `\`${title}\``)
  if (loop.stopped === undefined && !loop.failure && left.length > 0)
    state.notices.push(
      `${host.name} ended its turn before ${left.join(', ')} finished, so ${left.length > 1 ? 'their results are' : 'its result is'} not in this answer.`,
    )
  return closeOpen(state, closingReason(host, loop.stopped))
}

async function* conclude(host: EngineHost, loop: Loop): AsyncGenerator<Chunk, RunResult> {
  const state = loop.s
  if (loop.stopped === 'abort') return { aborted: true, signed: '', usage: null, block: state.writer.index }
  const interrupt = host.interrupt()
  if (interrupt !== undefined && loop.failure && loop.stopped === undefined && !loop.dropped) {
    yield state.writer.say('\n▸ interrupted\n')
    return {
      aborted: false,
      signed: '',
      usage: null,
      block: state.writer.index + 1,
      next: [...host.steersLeft(state.steered), interrupt].join('\n\n'),
    }
  }
  if (state.cut) state.notices.push(`${host.name} was interrupted: the answer above is what it said before.`)
  if (host.where && state.opened)
    state.notices.push(`${host.name} works on ${host.where}: the files it read or changed are there, not on this machine.`)
  if (loop.dropped && state.opened)
    state.notices.push(`${host.name} may still be working there, and a follow-up starts a second run beside it: check that machine first.`)
  const done = finish({
    name: host.name,
    notices: state.notices,
    stopped: loop.stopped,
    timeoutMinutes: host.timeoutMinutes,
    report: state.writer.report,
    answeredBy: state.answeredBy,
    failure: loop.failure,
    undelivered: host.undelivered(state.steered),
    total: state.last,
    writer: state.writer,
  })
  for (const chunk of done.chunks) yield chunk
  return { aborted: false, signed: done.signed, usage: done.usage, block: state.writer.index + 1 }
}

export async function* engine(feed: Feed, host: EngineHost, input: EngineInput): AsyncGenerator<StepChunk | Mark, RunResult> {
  const state = runState(input.block)
  const loop: Loop = {
    s: state,
    take: (line) => input.parse(line).flatMap((event) => take(state, input.ports, event)),
    buffer: '',
    stderr: '',
    failure: '',
    stopped: undefined,
    exited: false,
    dropped: false,
    timer: undefined,
  }
  const pieces = feed[Symbol.asyncIterator]()
  try {
    yield* pump(pieces, host, loop, deadline(host, input.signal, loop))
    yield* loop.stopped === undefined ? exited(feed, host, input, loop) : cutOff(host, loop)
  } catch (err) {
    loop.failure = `${host.name} could not run (is it installed and on PATH?): ${String(err)}`
  } finally {
    await release(feed, pieces, host, loop)
  }
  for (const chunk of closing(host, loop)) yield chunk
  return yield* conclude(host, loop)
}
