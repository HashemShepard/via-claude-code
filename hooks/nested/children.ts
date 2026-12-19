import type { TurnStepChunk, TurnStepResult } from 'claude-code'
import type { Mark } from '../run/core/jobs'
import { answeredBy, each, StepWriter } from '../run/core/writer'
import { deliver, respond } from '../run/handback'
import { type Channel, type Children, spawnMark } from './core/children'

type Ended = { readonly k: 'end'; readonly failure?: string; readonly cancelled?: boolean }
type Item = NonNullable<ReturnType<typeof nextItem>>
type Outcome = { failure: string | undefined; cancelled: boolean; readonly notices: string[] }

function nextItem(channel: Channel | undefined) {
  return channel?.queue.shift() ?? (channel === undefined ? ({ k: 'end' } as Ended) : undefined)
}

async function pause(channel: Channel, signal: AbortSignal, wait: (key: string) => Promise<void>): Promise<string | undefined> {
  const wake = () => channel.wake?.()
  signal.addEventListener('abort', wake, { once: true })
  try {
    await wait(channel.key)
    return undefined
  } catch {
    return 'could not wait for its next event'
  } finally {
    signal.removeEventListener('abort', wake)
  }
}

function finish(world: Children, channel: Channel | undefined, item: Ended, outcome: Outcome): void {
  outcome.failure = item.failure ?? outcome.failure
  outcome.cancelled = item.cancelled === true
  if (channel) channel.read = true
  if (channel?.closed) for (const [key, held] of world.channels) if (held === channel) world.channels.delete(key)
}

function* relay(
  world: Children,
  writer: StepWriter,
  item: Exclude<Item, Ended>,
  run: { readonly notices: string[]; readonly owner: string },
): Generator<TurnStepChunk | Mark> {
  const { notices, owner } = run
  if (item.k === 'peer') {
    writer.boundary()
    yield { kind: 'peer', id: item.id, use: { name: 'SendMessage', input: { to: item.to, message: item.message } }, owner }
  } else if (item.k === 'spawn') {
    const grand = world.channels.get(item.child)
    writer.boundary()
    if (grand) yield spawnMark(grand)
  } else if (item.k === 'told') yield* each(writer.told(item.t))
  else if (item.k === 'message') writer.message()
  else if (item.k === 'text') yield writer.text(item.t)
  else if (item.k === 'thinking') yield writer.thinking(item.t)
  else if (item.k === 'plan') yield* each(writer.plan(item.entries, null))
  else if (item.k === 'call')
    yield writer.call(item.id, { kind: item.kind, title: item.title, ...(item.path ? { path: item.path } : {}) }, null)
  else if (item.k === 'called') yield { kind: 'call-end', id: item.id, output: item.output, failed: item.failed }
  else if (item.k === 'notice') notices.push(item.t)
}

function closing(name: string, writer: StepWriter, outcome: Outcome, model: string | undefined) {
  const { failure, cancelled } = outcome
  const tail = failure
    ? `The ${name} subagent failed: ${failure}`
    : cancelled
      ? `The ${name} subagent was cancelled before it finished.`
      : answeredBy(`${name} subagent`, model)
  const report = writer.report.trim()
  const said = report || (failure || cancelled ? '' : `The ${name} subagent ended without a message.`)
  const noted = outcome.notices.join('\n')
  return {
    signed: [said, noted, tail].filter(Boolean).join('\n\n'),
    say: `${report && writer.spoke ? '\n\n' : said ? `${said}\n\n` : ''}${noted ? `${noted}\n\n` : ''}${tail}`,
  }
}

export type ChildRunInput = {
  agentId: string
  name: string
  e: { turnId: string; index: number }
  signal: AbortSignal
  handback: boolean
  wait: (key: string) => Promise<void>
}

export async function* childRun(
  world: Children,
  { agentId, name, e: event, signal, handback, wait }: ChildRunInput,
): AsyncGenerator<TurnStepChunk | Mark, TurnStepResult> {
  const key = world.nested.get(agentId)
  const channel = key === undefined ? undefined : world.channels.get(key)
  const writer = new StepWriter()
  const outcome: Outcome = { failure: undefined, cancelled: false, notices: [] }
  for (;;) {
    const item = nextItem(channel)
    if (item === undefined) {
      if (signal.aborted) break
      outcome.failure = await pause(channel as Channel, signal, wait)
      if (outcome.failure !== undefined) break
      continue
    }
    if (item.k === 'end') {
      finish(world, channel, item, outcome)
      break
    }
    yield* relay(world, writer, item, { notices: outcome.notices, owner: key?.slice(0, key.indexOf('/')) ?? agentId })
  }
  const { signed, say } = closing(name, writer, outcome, channel?.model)
  yield writer.say(say)
  if (handback) return yield* deliver(name, { e: event, block: writer.index + 1, report: signed, usage: null })
  return yield* respond(event, [{ kind: 'stop', stopReason: 'end_turn', usage: null }], signed)
}
