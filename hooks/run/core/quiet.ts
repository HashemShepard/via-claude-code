import { type Clock, clockOf, fail, over, pulled } from './pull'
import { advance, oweNow } from './reading'
import type { StepChunk } from './step'
import type { Job, Mark } from './steps'

export const QUIET_MS = 4 * 60_000
export const QUIET_CALL = 'via-quiet-'
export const QUIET_TITLE = 'the harness is working; no new step yet'
export const QUIET_ON = 'The harness went on.'
export const quietHeld = (holdMs: number) => `The harness stayed quiet for ${holdMs / 60_000} more minutes; waiting on in the next step.`

export type Quiet = { readonly since: number; readonly at: number } | undefined
type Now = (() => Promise<number>) | undefined

let quiets = 0

export type Idle = { job: Job; wait: () => Promise<void>; now: Now; quiet: Quiet; block: (index: number) => number }

export async function* idle({ job, wait, now, quiet, block }: Idle): AsyncGenerator<StepChunk, Quiet> {
  if (quiet !== undefined && quiet.at - quiet.since >= QUIET_MS) {
    quiets += 1
    const mark: Mark = { kind: 'call-start', id: `${QUIET_CALL}${quiets}`, input: { kind: 'wait', title: QUIET_TITLE }, usage: null }
    job.reading = oweNow(job.reading, [mark])
    return undefined
  }
  const got = await pulled(job, wait)
  const at = got === 'waited' && now !== undefined ? await clockOf(now)() : undefined
  const failed = typeof got === 'object' ? got.failed : typeof at === 'object' ? at.failed : undefined
  if (failed !== undefined) {
    if (!over(job)) yield { kind: 'text', index: block(-2), text: fail(job, failed) }
    return quiet
  }
  return typeof at === 'number' ? { since: quiet?.since ?? at, at } : quiet
}

export type QuietCall = {
  w: { calls: Map<string, unknown> }
  job: Job
  ref: { agentId: string }
  toolUseId: string
}

function afterQuiet(job: Job, since: Clock, at: Clock, holdMs: number): { result: string } | undefined {
  if (typeof since === 'object') return { result: fail(job, since.failed) }
  if (typeof at === 'object') return { result: fail(job, at.failed) }
  return at - since >= holdMs ? { result: quietHeld(holdMs) } : undefined
}

export async function holdQuiet(
  call: QuietCall,
  wait: (agentId: string, turnId: string) => Promise<void>,
  read: () => Promise<Clock>,
  holdMs: number,
): Promise<{ result: string }> {
  const { job } = call
  const started = read()
  try {
    for (;;) {
      if (over(job) || advance(job.reading, job.log).item !== undefined) return { result: QUIET_ON }
      const held = afterQuiet(job, await started, await read(), holdMs)
      if (held !== undefined) return held
      const got = await pulled(job, () => wait(call.ref.agentId, job.turnId))
      if (typeof got === 'object') return { result: over(job) ? QUIET_ON : fail(job, got.failed) }
    }
  } finally {
    call.w.calls.delete(call.toolUseId)
  }
}
