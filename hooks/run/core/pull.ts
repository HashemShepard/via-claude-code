import { cap } from '../../harness/core/events'
import { advance, oweAt } from './reading'
import type { StepChunk, StepResult } from './step'
import type { Job, Mark, Steps } from './steps'

export type Item = StepChunk | Mark

export type Life = { k: 'running' } | Ended
type Ended = { k: 'ended'; how: 'finished' | 'stopped' | 'failed'; result: StepResult }
type End = { how: 'finished'; result: StepResult } | { how: 'stopped' } | { how: 'failed'; why: string }
export type Pulled = 'read' | 'waited' | { readonly failed: string }
export type Clock = number | { readonly failed: string }

export function ended(turnId: string): StepResult {
  return { turnId, index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
}

const notFollowed = (why: string) => `The harness run could not be followed: ${why}.`

export function reason(error: unknown): string {
  let text = ''
  try {
    text = String(error instanceof Error ? error.message : error).trim()
  } catch {}
  return cap(text || 'an error with no message', 300)
}

export const endedBefore = (job: Job) =>
  job.life.k === 'ended' && job.life.how === 'failed' ? job.life.result.answer : 'The harness run ended before this call finished.'

function settle(job: Job, end: End): Ended {
  if (job.life.k === 'running') {
    const result =
      end.how === 'finished'
        ? end.result
        : end.how === 'failed'
          ? { ...ended(job.turnId), answer: notFollowed(end.why) }
          : ended(job.turnId)
    job.life = { k: 'ended', how: end.how, result }
  }
  if (end.how !== 'finished') {
    job.abort.abort()
    void job.gen.return(undefined as never).catch(() => {})
  }
  return job.life
}

export function over(job: Job): boolean {
  if (job.life.k === 'running' && job.abort.signal.aborted) settle(job, { how: 'stopped' })
  return job.life.k === 'ended'
}

export function fail(job: Job, why: string): string {
  return settle(job, { how: 'failed', why }).result.answer
}

export function pull(job: Job): Promise<void> {
  job.pulling ??= job.gen.next().then(
    (result) => {
      job.pulling = undefined
      if (result.done) settle(job, { how: 'finished', result: result.value ?? ended(job.turnId) })
      else job.log.push(result.value)
    },
    (error: unknown) => {
      job.pulling = undefined
      if (!over(job)) fail(job, `reading its output failed: ${reason(error)}`)
      throw error
    },
  )
  return job.pulling
}

export function pulled(job: Job, wait: () => Promise<void>): Promise<Pulled> {
  return Promise.race([
    pull(job).then(
      () => 'read' as const,
      (error: unknown) => ({ failed: `reading its output failed: ${reason(error)}` }),
    ),
    wait().then(
      () => 'waited' as const,
      (error: unknown) => ({ failed: `the wait for its output failed: ${reason(error)}` }),
    ),
  ])
}

export function endOf(log: readonly Item[], id: string): Extract<Mark, { kind: 'call-end' }> | undefined {
  return log.findLast((c): c is Extract<Mark, { kind: 'call-end' }> => c.kind === 'call-end' && c.id === id)
}

export function closedAt(log: readonly Item[], id: string, from: number): number {
  return log.findIndex((c, i) => i >= from && c.kind === 'question-closed' && c.id === id)
}

export function lend(job: Job, signal: AbortSignal): () => void {
  const forward = () => job.abort.abort()
  if (signal.aborted) forward()
  signal.addEventListener('abort', forward, { once: true })
  return () => signal.removeEventListener('abort', forward)
}

export function next(job: Job): Item | undefined {
  const { item, reading } = advance(job.reading, job.log)
  job.reading = reading
  return item
}

export function oweAfterRead(job: Job, mark: Mark): void {
  job.reading = oweAt(job.reading, mark, job.log.length)
}

export async function unreadable(job: Job, wait: () => Promise<void>): Promise<string | undefined> {
  const got = await pulled(job, wait)
  return typeof got === 'object' && !over(job) ? fail(job, got.failed) : undefined
}

export type Turn = { turnId: string; index: number; agentId?: string }

export function drained(world: Steps, job: Job, event: Turn): StepResult {
  if (world.jobs.get(event.agentId ?? '') === job) {
    world.jobs.delete(event.agentId ?? '')
    world.handed.delete(event.agentId ?? '')
  }
  return { ...(job.life.k === 'ended' ? job.life.result : ended(event.turnId)), turnId: event.turnId, index: event.index }
}

export const clockOf = (now: () => Promise<number>) => (): Promise<Clock> =>
  Promise.resolve()
    .then(now)
    .catch((error: unknown) => ({ failed: `its clock could not be read: ${reason(error)}` }))
