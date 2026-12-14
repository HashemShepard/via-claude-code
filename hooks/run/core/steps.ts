import type { Question } from '../../harness/core/norm'
import {
  type Clock,
  clockOf,
  closedAt,
  drained,
  endedBefore,
  endOf,
  fail,
  type Item,
  type Life,
  lend,
  next,
  over,
  oweAfterRead,
  type Pulled,
  pull,
  pulled,
  reason,
  type Turn,
} from './pull'
import { holdQuiet, idle, QUIET_CALL, type Quiet } from './quiet'
import { oweNow, type Reading, reading, take } from './reading'
import { NO_OUTPUT, type StepChunk, type StepResult, type StepUsage, type Timer } from './step'

export type Mark =
  | { kind: 'call-start'; id: string; input: CallInput; usage: StepUsage | null }
  | { kind: 'call-end'; id: string; output: string; failed: boolean }
  | { kind: 'question-closed'; id: string }
  | { kind: 'spawn'; child: string; type: string; title: string; prompt?: string }
  | { kind: 'send'; to: string; summary: string; message: string; question?: string }
export type Send = Extract<Mark, { kind: 'send' }>
export type CallInput = { kind: string; title: string; path?: string; question?: Question }

export type Job = {
  readonly turnId: string
  readonly gen: AsyncGenerator<Item, StepResult>
  readonly abort: AbortController
  readonly log: Item[]
  reading: Reading<Mark>
  life: Life
  count: number
  pulling?: Promise<void>
}

export function startJob(turnId: string, run: (signal: AbortSignal) => AsyncGenerator<Item, StepResult>): Job {
  const abort = new AbortController()
  return { turnId, gen: run(abort.signal), abort, log: [], reading: reading(), life: { k: 'running' }, count: 0 }
}

export function jobResult(job: Job): StepResult | undefined {
  return job.life.k === 'ended' ? job.life.result : undefined
}

export function jobRunning(job: Job): boolean {
  return job.life.k === 'running' && !job.abort.signal.aborted
}

export function owe(job: Job, ...marks: Mark[]): void {
  job.reading = oweNow(job.reading, marks)
}

type Line = { id: string; send: Send; sent?: true }
export type Steps<Handed extends Line = Line> = {
  tool: string
  spawns: Map<string, string>
  jobs: Map<string, Job>
  calls: Map<string, { agentId: string; id: string; input?: CallInput; question?: true }>
  handed: Map<string, Handed[]>
}

export function dropHanded(world: Pick<Steps, 'handed'>, job: Job | undefined, agentId: string, id: string): void {
  const line = world.handed.get(agentId)
  const at = line?.findIndex((h) => h.id === id) ?? -1
  if (line === undefined || at < 0) return
  line.splice(at, 1)
  const [next] = line
  if (next === undefined) world.handed.delete(agentId)
  else if (at === 0 && job !== undefined) oweAfterRead(job, next.send)
}

export const CHILD_CALL = 'toolu_via_child_'
export const STEP_CALL = 'toolu_step_'
export const SEND_CALL = 'toolu_via_send_'

export async function waitStep(world: Steps, agentId: string, turnId: string, after: (wake: () => void) => Timer): Promise<void> {
  const job = world.jobs.get(agentId)
  if (job === undefined || job.turnId !== turnId || !jobRunning(job)) return
  let timer: Timer | undefined
  try {
    await Promise.race([
      pull(job).then(
        () => undefined,
        () => undefined,
      ),
      new Promise<void>((resolve) => {
        timer = after(resolve)
      }),
    ])
  } finally {
    timer?.cancel()
  }
}

export function endJob(world: Steps, agentId: string): void {
  const job = world.jobs.get(agentId)
  if (job === undefined) return
  world.jobs.delete(agentId)
  world.handed.delete(agentId)
  for (const [id, call] of world.calls) if (call.agentId === agentId) world.calls.delete(id)
  job.abort.abort()
  void job.gen.return(undefined as never).catch(() => {})
}

type Move = { chunks: StepChunk[]; result?: StepResult }
type Lane = { w: Steps; job: Job; e: Turn; block: (index: number) => number }

const callId = (prefix: string, turnId: string, count: number) => `${prefix}${turnId.replace(/[^A-Za-z0-9_]/g, '_')}_${count}`

type ToolUse = { id: string; name: string; input: unknown; usage: StepUsage | null }

function toolMove(event: Turn, block: number, { id, name, input, usage }: ToolUse): Move {
  return {
    chunks: [
      { kind: 'tool', index: block, id, name },
      { kind: 'input', index: block, json: JSON.stringify(input) },
      { kind: 'stop', stopReason: 'tool_use', usage },
    ],
    result: { turnId: event.turnId, index: event.index, answer: '', toolUses: [{ name, input }], stopReason: 'tool_use', usage },
  }
}

function sendMove({ w: world, job, e: event, block }: Lane, send: Send): Move {
  const head = send.question === undefined ? undefined : world.handed.get(event.agentId ?? '')?.[0]
  if (send.question !== undefined && head?.id !== send.question) return { chunks: [] }
  if (head !== undefined) head.sent = true
  job.count += 1
  const input = { to: send.to, summary: send.summary, message: send.message }
  return toolMove(event, block(-1 - job.count), { id: callId(SEND_CALL, event.turnId, job.count), name: 'SendMessage', input, usage: null })
}

function spawnMove({ w: world, job, e: event, block }: Lane, spawn: Extract<Mark, { kind: 'spawn' }>): Move {
  job.count += 1
  const id = callId(CHILD_CALL, event.turnId, job.count)
  world.spawns.set(id, spawn.child)
  const input = { description: spawn.title, prompt: spawn.prompt || spawn.title, subagent_type: spawn.type, run_in_background: true }
  return toolMove(event, block(-1 - job.count), { id, name: 'Agent', input, usage: null })
}

function callStartMove({ w: world, job, e: event, block }: Lane, call: Extract<Mark, { kind: 'call-start' }>): Move {
  job.count += 1
  const id = callId(STEP_CALL, event.turnId, job.count)
  world.calls.set(id, {
    agentId: event.agentId ?? '',
    id: call.id,
    input: call.input,
    ...(call.input.question ? { question: true as const } : {}),
  })
  return toolMove(event, block(-1 - job.count), { id, name: world.tool, input: call.input, usage: call.usage })
}

function move(lane: Lane, item: Item): Move {
  const { w, job, e, block } = lane
  if (item.kind === 'call-end') return { chunks: [] }
  if (item.kind === 'question-closed') {
    dropHanded(w, job, e.agentId ?? '', item.id)
    return { chunks: [] }
  }
  if (item.kind === 'send') return sendMove(lane, item)
  if (item.kind === 'spawn') return spawnMove(lane, item)
  if (item.kind === 'call-start') return callStartMove(lane, item)
  return { chunks: ['index' in item ? { ...item, index: block(item.index) } : item] }
}

export type PumpInput = { job: Job; e: Turn; signal: AbortSignal; wait: () => Promise<void>; now?: () => Promise<number> }

export async function* pump(world: Steps, { job, e: event, signal, wait, now }: PumpInput): AsyncGenerator<StepChunk, StepResult> {
  const unlend = lend(job, signal)
  const blocks = new Map<number, number>()
  const block = (index: number) => {
    if (!blocks.has(index)) blocks.set(index, blocks.size)
    return blocks.get(index) as number
  }
  let quiet: Quiet
  try {
    for (;;) {
      const item = next(job)
      if (item === undefined) {
        if (over(job)) return drained(world, job, event)
        quiet = yield* idle({ job, wait, now, quiet, block })
        continue
      }
      const moveResult = move({ w: world, job, e: event, block }, item)
      for (const chunk of moveResult.chunks) yield chunk
      if (moveResult.result !== undefined) return moveResult.result
      if (moveResult.chunks.length > 0) quiet = undefined
    }
  } finally {
    unlend()
  }
}

export async function questionClosed(
  world: Pick<Steps, 'jobs'>,
  ref: { agentId: string; id: string },
  stop: AbortSignal,
): Promise<boolean> {
  const job = world.jobs.get(ref.agentId)
  if (job === undefined) return true
  const stopped = new Promise<'stopped'>((resolve) => {
    if (stop.aborted) resolve('stopped')
    stop.addEventListener('abort', () => resolve('stopped'), { once: true })
  })
  const from = job.log.length
  for (;;) {
    const at = closedAt(job.log, ref.id, from)
    if (at >= 0) {
      job.reading = take(job.reading, at)
      return true
    }
    if (over(job)) return true
    const result = await Promise.race([
      pull(job).catch((error: unknown) => ({ failed: `reading its output failed: ${reason(error)}` })),
      stopped,
    ])
    if (result === 'stopped') return false
    if (typeof result === 'object') {
      fail(job, result.failed)
      return true
    }
  }
}

export const CALL_HOLD_MS = 15 * 60_000

type Answer = { result: string; isError?: true } | { deny: string }
type Call = { w: Steps; job: Job; ref: { agentId: string; id: string }; toolUseId: string; waiting: Mark }

function callDone(call: Call, done: Extract<Mark, { kind: 'call-end' }>): Answer {
  call.w.calls.delete(call.toolUseId)
  return done.failed ? { result: done.output || 'failed', isError: true } : { result: done.output || NO_OUTPUT }
}

function afterClock(call: Call, since: Clock, at: Clock): Answer | undefined {
  if (over(call.job)) return { result: endedBefore(call.job) }
  if (typeof since === 'object') return { result: fail(call.job, since.failed) }
  if (typeof at === 'object') return { result: fail(call.job, at.failed) }
  if (at - since < CALL_HOLD_MS) return undefined
  owe(call.job, call.waiting)
  call.w.calls.delete(call.toolUseId)
  return { result: `The harness tool is still running after ${CALL_HOLD_MS / 60_000} minutes; waiting on in the next step.` }
}

function showAside(call: Call, from: number): { from: number; answer?: Answer } {
  for (let at = from; at < call.job.log.length; at += 1) {
    const item = call.job.reading.taken.has(at) ? undefined : call.job.log[at]
    if (item?.kind === 'call-end' && item.id === call.ref.id) return { from: at }
    if (item?.kind === 'spawn' || (item?.kind === 'call-start' && item.input.question)) {
      const prefix = 'The harness tool is still running; '
      call.job.reading = take(call.job.reading, at)
      owe(call.job, item, call.waiting)
      call.w.calls.delete(call.toolUseId)
      return { from: at, answer: { result: prefix + (item.kind === 'spawn' ? 'showing its subagent now.' : 'asking its question now.') } }
    }
  }
  return { from: call.job.log.length }
}

function callOf(world: Steps, toolUseId: string | undefined): Call | undefined {
  const ref = toolUseId === undefined ? undefined : world.calls.get(toolUseId)
  const job = ref === undefined ? undefined : world.jobs.get(ref.agentId)
  if (toolUseId === undefined || ref === undefined || job === undefined) return undefined
  const input = ref.input ?? { kind: 'other', title: 'harness tool' }
  const waiting: Mark = {
    kind: 'call-start',
    id: ref.id,
    input: input.kind === 'wait' ? input : { kind: 'wait', title: `Waiting for ${input.title}` },
    usage: null,
  }
  return { w: world, job, ref, toolUseId, waiting }
}

function unarrived(job: Job, arrived: Pulled): Answer | undefined {
  if (typeof arrived !== 'object') return undefined
  return { result: over(job) ? endedBefore(job) : fail(job, arrived.failed) }
}

async function holdCall(
  call: Call,
  wait: (agentId: string, turnId: string) => Promise<void>,
  read: () => Promise<Clock>,
  started: Promise<Clock>,
): Promise<Answer> {
  const { job, ref } = call
  let from = job.reading.cursor
  let waited = false
  for (;;) {
    const done = endOf(job.log, ref.id)
    if (done !== undefined) return callDone(call, done)
    if (over(job)) return { result: endedBefore(job) }
    const seen = showAside(call, from)
    if (seen.answer !== undefined) return seen.answer
    from = seen.from
    const held = waited ? afterClock(call, await started, await read()) : undefined
    if (held !== undefined) return held
    const arrived = await pulled(job, () => wait(ref.agentId, job.turnId))
    waited = true
    const lost = unarrived(job, arrived)
    if (lost !== undefined) return lost
  }
}

export type AnswerCallInput = {
  toolUseId: string | undefined
  signal: AbortSignal
  wait: (agentId: string, turnId: string) => Promise<void>
  now: () => Promise<number>
}

export async function answerCall(world: Steps, { toolUseId, signal, wait, now }: AnswerCallInput): Promise<Answer> {
  const call = callOf(world, toolUseId)
  if (call === undefined) return { deny: 'This tool only reports a tool call an agent harness made; it does nothing when called.' }
  const unlend = lend(call.job, signal)
  const read = clockOf(now)
  try {
    if (call.ref.id.startsWith(QUIET_CALL)) return await holdQuiet(call, wait, read, CALL_HOLD_MS)
    return await holdCall(call, wait, read, read())
  } finally {
    unlend()
  }
}
