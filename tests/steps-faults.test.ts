import type { TurnStepResult } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { answerCall } from '../hooks/run/core/answer-call'
import type { Job, Steps } from '../hooks/run/core/jobs'
import * as steps from '../hooks/run/core/steps'

async function finish(stream: ReturnType<typeof steps.pump>): Promise<TurnStepResult> {
  for (;;) {
    const next = await stream.next()
    if (next.done) return next.value
  }
}

test('a read that threw ends its step with an explicit answer, and is not kept', async () => {
  const job = steps.startJob('t1', () =>
    (async function* () {
      yield* []
      throw new Error('producer failed')
    })(),
  )
  const world: Steps = {
    tool: 'mcp__plugin_via_step__step',
    spawns: new Map(),
    jobs: new Map([['fixture', job]]),
    calls: new Map(),
    handed: new Map(),
    peers: new Map(),
  }
  const event = { turnId: 't1', index: 0, agentId: 'fixture' }
  const never = () => new Promise<void>(() => {})
  const first = await finish(steps.pump(world, { job, e: event, signal: new AbortController().signal, wait: never }))
  expect(first.stopReason).toBe('end_turn')
  expect(first.answer).toBe('The harness run could not be followed: reading its output failed: producer failed.')
  const second = await finish(steps.pump(world, { job, e: { ...event, index: 1 }, signal: new AbortController().signal, wait: never }))
  expect(second.stopReason).toBe('end_turn')
  expect(second.answer).toBe(first.answer)
})

test('a tool call waits on a silent harness through the bounded wait, and a failed wait answers it', async () => {
  const job = steps.startJob('t1', () =>
    (async function* () {
      await new Promise<never>(() => {})
      return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: null }
    })(),
  )
  const world: Steps = {
    tool: 'mcp__plugin_via_step__step',
    spawns: new Map(),
    jobs: new Map([['fixture', job]]),
    calls: new Map([['toolu_one', { agentId: 'fixture', id: 'one' }]]),
    handed: new Map(),
    peers: new Map(),
  }
  let waits = 0
  const wait = () => {
    waits += 1
    return waits < 3 ? Promise.resolve() : Promise.reject(new Error('engine wait failed'))
  }
  const answer = await answerCall(world, {
    toolUseId: 'toolu_one',
    signal: new AbortController().signal,
    wait,
    now: () => Promise.resolve(0),
  })
  expect(waits).toBe(3)
  expect(answer).toEqual({ result: 'The harness run could not be followed: the wait for its output failed: engine wait failed.' })
  expect(steps.jobRunning(job)).toBe(false)
})

test('a tool call whose clock cannot be read ends its step as a failed wait does', async () => {
  const job = steps.startJob('t1', () =>
    (async function* () {
      await new Promise<never>(() => {})
      return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: null }
    })(),
  )
  const world: Steps = {
    tool: 'mcp__plugin_via_step__step',
    spawns: new Map(),
    jobs: new Map([['fixture', job]]),
    calls: new Map([['toolu_one', { agentId: 'fixture', id: 'one' }]]),
    handed: new Map(),
    peers: new Map(),
  }
  const answer = await answerCall(world, {
    toolUseId: 'toolu_one',
    signal: new AbortController().signal,
    wait: () => Promise.resolve(),
    now: () => Promise.reject(new Error('clock failed')),
  })
  expect(answer).toEqual({ result: 'The harness run could not be followed: its clock could not be read: clock failed.' })
  expect(steps.jobRunning(job)).toBe(false)
})

const fixture = (job: Job, calls: Steps['calls'] = new Map()): Steps => ({
  tool: 'mcp__plugin_via_step__step',
  spawns: new Map(),
  jobs: new Map([['fixture', job]]),
  calls,
  handed: new Map(),
  peers: new Map(),
})

test("a read that only Claude Code's wait saw fail still names the cause in the next step", async () => {
  const job = steps.startJob('t1', () =>
    (async function* () {
      yield* []
      throw new Error('relay vanished')
    })(),
  )
  const world = fixture(job)
  await steps.waitStep(world, 'fixture', 't1', () => ({ cancel: () => {} }))
  const event = { turnId: 't1', index: 0, agentId: 'fixture' }
  const result = await finish(
    steps.pump(world, { job, e: event, signal: new AbortController().signal, wait: () => new Promise<void>(() => {}) }),
  )
  expect(result.answer).toBe('The harness run could not be followed: reading its output failed: relay vanished.')
})

test('a failure whose value cannot be turned into text is still reported', async () => {
  const job = steps.startJob('t1', () =>
    (async function* () {
      yield* []
      throw Object.create(null)
    })(),
  )
  const event = { turnId: 't1', index: 0, agentId: 'fixture' }
  const result = await finish(
    steps.pump(fixture(job), { job, e: event, signal: new AbortController().signal, wait: () => new Promise<void>(() => {}) }),
  )
  expect(result.answer).toBe('The harness run could not be followed: reading its output failed: an error with no message.')
})

test('a run stopped while a tool call reads the clock answers that it ended, not that the clock failed', async () => {
  const job = steps.startJob('t1', () =>
    (async function* () {
      await new Promise<never>(() => {})
      return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: null }
    })(),
  )
  const world = fixture(job, new Map([['toolu_one', { agentId: 'fixture', id: 'one' }]]))
  let reads = 0
  let reject!: (error: Error) => void
  let readAgain!: () => void
  const second = new Promise<void>((resolve) => {
    readAgain = resolve
  })
  const now = () => {
    reads += 1
    if (reads === 1) return Promise.resolve(0)
    readAgain()
    return new Promise<number>((_, no) => {
      reject = no
    })
  }
  const answering = answerCall(world, {
    toolUseId: 'toolu_one',
    signal: new AbortController().signal,
    wait: () => Promise.resolve(),
    now,
  })
  await second
  steps.endJob(world, 'fixture')
  reject(new Error('clock failed'))
  expect(await answering).toEqual({ result: 'The harness run ended before this call finished.' })
})

test("a read that fails while a tool call reads the clock names the cause in the call's answer", async () => {
  let failRead!: (error: Error) => void
  const job = steps.startJob('t1', () =>
    (async function* () {
      await new Promise<never>((_, no) => {
        failRead = no
      })
      return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: null }
    })(),
  )
  const world = fixture(job, new Map([['toolu_one', { agentId: 'fixture', id: 'one' }]]))
  let reads = 0
  let tick!: (at: number) => void
  let readAgain!: () => void
  const second = new Promise<void>((resolve) => {
    readAgain = resolve
  })
  const now = () => {
    reads += 1
    if (reads === 1) return Promise.resolve(0)
    readAgain()
    return new Promise<number>((resolve) => {
      tick = resolve
    })
  }
  const answering = answerCall(world, {
    toolUseId: 'toolu_one',
    signal: new AbortController().signal,
    wait: () => Promise.resolve(),
    now,
  })
  await second
  failRead(new Error('relay vanished'))
  await steps.waitStep(world, 'fixture', 't1', () => ({ cancel: () => {} }))
  tick(1)
  expect(await answering).toEqual({
    result: 'The harness run could not be followed: reading its output failed: relay vanished.',
  })
})

test('an error whose message is not text is still reported by its value', async () => {
  const job = steps.startJob('t1', () =>
    (async function* () {
      yield* []
      throw Object.assign(new Error(), { message: 42 })
    })(),
  )
  const event = { turnId: 't1', index: 0, agentId: 'fixture' }
  const result = await finish(
    steps.pump(fixture(job), { job, e: event, signal: new AbortController().signal, wait: () => new Promise<void>(() => {}) }),
  )
  expect(result.answer).toBe('The harness run could not be followed: reading its output failed: 42.')
})

test('a run stopped while a tool call waits on it, whose read then fails, answers that it ended', async () => {
  let failRead!: (error: Error) => void
  let started!: () => void
  const reading = new Promise<void>((resolve) => {
    started = resolve
  })
  const job = steps.startJob('t1', () =>
    (async function* () {
      started()
      await new Promise<never>((_, no) => {
        failRead = no
      })
      return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: null }
    })(),
  )
  const world = fixture(job, new Map([['toolu_one', { agentId: 'fixture', id: 'one' }]]))
  const answering = answerCall(world, {
    toolUseId: 'toolu_one',
    signal: new AbortController().signal,
    wait: () => new Promise<void>(() => {}),
    now: () => Promise.resolve(0),
  })
  await reading
  steps.endJob(world, 'fixture')
  failRead(new Error('stopped'))
  expect(await answering).toEqual({ result: 'The harness run ended before this call finished.' })
})
