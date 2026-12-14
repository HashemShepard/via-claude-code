import { expect, test } from 'claude-code/testing'
import type { Item } from '../hooks/run/core/pull'
import { QUIET_CALL, QUIET_MS, QUIET_ON, QUIET_TITLE, quietHeld } from '../hooks/run/core/quiet'
import type { StepResult } from '../hooks/run/core/step'
import * as steps from '../hooks/run/core/steps'

const TOOL = 'mcp__plugin_via_step__step'
const EVENT = { turnId: 't1', index: 0, agentId: 'fixture' }

type Gate = { open: () => void; opened: Promise<void> }
function gate(): Gate {
  let open!: () => void
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  return { open, opened }
}

function fixture(run: () => AsyncGenerator<Item, StepResult>) {
  const job = steps.startJob('t1', run)
  const world: steps.Steps = { tool: TOOL, spawns: new Map(), jobs: new Map([['fixture', job]]), calls: new Map(), handed: new Map() }
  return { job, world }
}

async function drain(stream: ReturnType<typeof steps.pump>) {
  const chunks: unknown[] = []
  for (;;) {
    const next = await stream.next()
    if (next.done) return { chunks, result: next.value }
    chunks.push(next.value)
  }
}

const done: StepResult = { turnId: 't1', index: 0, answer: 'all done', toolUses: [], stopReason: 'end_turn', usage: null }

test('a step that hears nothing from its harness for QUIET_MS ends with a wait call, so Claude Code sees a tool running', async () => {
  const { job, world } = fixture(async function* () {
    yield* []
    await new Promise<never>(() => {})
    return done
  })
  let now = 0
  const wait = () => {
    now += 5_000
    return Promise.resolve()
  }
  const step = await drain(steps.pump(world, { job, e: EVENT, signal: new AbortController().signal, wait, now: async () => now }))
  expect(step.result.stopReason).toBe('tool_use')
  expect(step.result.toolUses).toEqual([{ name: TOOL, input: { kind: 'wait', title: QUIET_TITLE } }])
  expect(now).toBeGreaterThanOrEqual(QUIET_MS)
  expect(now).toBeLessThan(QUIET_MS + 10_000)
  const tool = step.chunks.find((c) => (c as { kind: string }).kind === 'tool') as { id: string }
  expect(world.calls.get(tool.id)?.id.startsWith(QUIET_CALL)).toBe(true)

  const asked = now
  const answer = await steps.answerCall(world, { toolUseId: tool.id, signal: new AbortController().signal, wait, now: async () => now })
  expect(answer).toEqual({ result: quietHeld(steps.CALL_HOLD_MS) })
  expect(now - asked).toBeGreaterThanOrEqual(steps.CALL_HOLD_MS)
  expect(world.calls.has(tool.id), 'the answered wait call is forgotten').toBe(false)
  expect(steps.jobRunning(job), 'a quiet harness keeps running').toBe(true)
})

test('the wait call answers as soon as the harness goes on, and the next step shows what it said', async () => {
  const said = gate()
  const { job, world } = fixture(async function* () {
    await said.opened
    yield { kind: 'text', index: 0, text: 'back again' }
    return done
  })
  let now = 0
  let waits = 0
  const wait = () => {
    now += 60_000
    waits += 1
    if (waits === 7) said.open()
    return Promise.resolve()
  }
  const signal = new AbortController().signal
  const first = await drain(steps.pump(world, { job, e: EVENT, signal, wait, now: async () => now }))
  expect(first.result.stopReason).toBe('tool_use')
  const tool = first.chunks.find((c) => (c as { kind: string }).kind === 'tool') as { id: string }
  const answer = await steps.answerCall(world, { toolUseId: tool.id, signal, wait, now: async () => now })
  expect(answer).toEqual({ result: QUIET_ON })
  const second = await drain(steps.pump(world, { job, e: { ...EVENT, index: 1 }, signal, wait, now: async () => now }))
  expect(second.chunks).toContainEqual({ kind: 'text', index: 0, text: 'back again' })
  expect(second.result.answer).toBe('all done')
})

test('a harness that ends while the wait call holds answers it, and the next step ends the turn', async () => {
  const end = gate()
  const { job, world } = fixture(async function* () {
    yield* []
    await end.opened
    return done
  })
  let now = 0
  const wait = () => {
    now += 60_000
    if (now > QUIET_MS + 120_000) end.open()
    return Promise.resolve()
  }
  const signal = new AbortController().signal
  const first = await drain(steps.pump(world, { job, e: EVENT, signal, wait, now: async () => now }))
  const tool = first.chunks.find((c) => (c as { kind: string }).kind === 'tool') as { id: string }
  expect(await steps.answerCall(world, { toolUseId: tool.id, signal, wait, now: async () => now })).toEqual({ result: QUIET_ON })
  const second = await drain(steps.pump(world, { job, e: { ...EVENT, index: 1 }, signal, wait, now: async () => now }))
  expect(second.result.stopReason).toBe('end_turn')
  expect(second.result.answer).toBe('all done')
})

test('a harness that speaks more often than QUIET_MS never gets a wait call', async () => {
  const gates = Array.from({ length: 6 }, gate)
  const { job, world } = fixture(async function* () {
    for (const [at, g] of gates.entries()) {
      await g.opened
      yield { kind: 'text', index: 0, text: `${at};` }
    }
    return done
  })
  let now = 0
  let waits = 0
  const wait = () => {
    now += 60_000
    waits += 1
    if (waits % 3 === 0) gates[waits / 3 - 1]?.open()
    return Promise.resolve()
  }
  const step = await drain(steps.pump(world, { job, e: EVENT, signal: new AbortController().signal, wait, now: async () => now }))
  expect(now, 'the run outlasted QUIET_MS').toBeGreaterThan(QUIET_MS * 2)
  expect(step.result.stopReason).toBe('end_turn')
  expect(world.calls.size).toBe(0)
})

test('without a clock the step waits on as before', async () => {
  const end = gate()
  const { job, world } = fixture(async function* () {
    yield* []
    await end.opened
    return done
  })
  let waits = 0
  const wait = () => {
    waits += 1
    if (waits === 200) end.open()
    return Promise.resolve()
  }
  const step = await drain(steps.pump(world, { job, e: EVENT, signal: new AbortController().signal, wait }))
  expect(step.result.stopReason).toBe('end_turn')
  expect(world.calls.size).toBe(0)
})
