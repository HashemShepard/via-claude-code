import type { Item, Job, Mark, Steps } from './jobs'
import { type Clock, clockOf, closedAt, endedBefore, endOf, fail, lend, over, type Pulled, pull, pulled, reason } from './pull'
import { holdQuiet, QUIET_CALL } from './quiet'
import { take } from './reading'
import { NO_OUTPUT } from './step'
import { owe } from './steps'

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

function asideOf(item: Item | undefined): { mark: Mark; says: string } | undefined {
  if (item?.kind === 'spawn') return { mark: item, says: 'showing its subagent now.' }
  if (item?.kind === 'call-start' && item.input.question) return { mark: item, says: 'asking its question now.' }
  if (item?.kind === 'peer') return { mark: item, says: 'sending its message now.' }
  return undefined
}

function showAside(call: Call, from: number): { from: number; answer?: Answer } {
  for (let at = from; at < call.job.log.length; at += 1) {
    const item = call.job.reading.taken.has(at) ? undefined : call.job.log[at]
    if (item?.kind === 'call-end' && item.id === call.ref.id) return { from: at }
    const aside = asideOf(item)
    if (aside !== undefined) {
      call.job.reading = take(call.job.reading, at)
      owe(call.job, aside.mark, call.waiting)
      call.w.calls.delete(call.toolUseId)
      return { from: at, answer: { result: `The harness tool is still running; ${aside.says}` } }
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

type AnswerCallInput = {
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
