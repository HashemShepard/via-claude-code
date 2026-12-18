import { expect, mock, test } from 'claude-code/testing'
import type { Item, Steps } from '../hooks/run/core/jobs'
import { QUIET_MS, QUIET_ON, QUIET_TITLE, quietHeld } from '../hooks/run/core/quiet'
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
  const world: Steps = {
    tool: TOOL,
    spawns: new Map(),
    jobs: new Map([['fixture', job]]),
    calls: new Map(),
    handed: new Map(),
    peers: new Map(),
  }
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

import { hang, hold, idle, run, type Spawn, type Write } from './helpers'

const MINUTE = 60_000
const CLAUDE_CODE_STALLS_A_SILENT_STEP_WITH_NO_OPEN_CALL_AFTER = 10 * MINUTE
const OPENING = [{ relay: 'session', sessionId: 'pi-a1' }, { relay: 'model', name: 'openrouter/kimi' }, { relay: 'steered' }]
const say = (text: string) => ({
  sessionId: 'pi-a1',
  update: { content: { type: 'text', text }, messageId: 'm2', sessionUpdate: 'agent_message_chunk' },
})

type Step = Awaited<ReturnType<typeof run>>
function waitCall(step: Step) {
  const tool = step.chunks.find((c) => c.kind === 'tool')
  const input = step.chunks.find((c) => c.kind === 'input')
  return tool?.kind === 'tool' && input?.kind === 'input' ? { tool, args: JSON.parse(input.json) as Record<string, unknown> } : undefined
}

test('a pi silent for minutes ends its step with a wait call before Claude Code would stall it, and the call holds while pi stays quiet', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  let first: Step | undefined
  const pending = run($).then((step) => {
    first = step
  })
  await clock.settle()
  await clock.advance(CLAUDE_CODE_STALLS_A_SILENT_STEP_WITH_NO_OPEN_CALL_AFTER - MINUTE)
  const before = first
  if (before === undefined) {
    await clock.advance(30 * MINUTE)
    await pending
  }
  expect(before?.result.stopReason, 'the step ended before Claude Code stalls a silent step').toBe('tool_use')
  const call = before ? waitCall(before) : undefined
  expect(call?.args).toEqual({ kind: 'wait', title: QUIET_TITLE })
  let answer: unknown
  const held = $.tool.call({ tool: call?.tool.name, tool_use_id: call?.tool.id, ...call?.args } as never).then((a) => {
    answer = a
  })
  await clock.advance(14 * MINUTE)
  expect(answer, 'the open call keeps Claude Code waiting').toBeUndefined()
  await clock.advance(MINUTE)
  await held
  expect(answer).toEqual({ result: quietHeld(15 * MINUTE) })
  expect(spawns).toHaveLength(1)
})

test('the wait call answers as soon as pi goes on, and the next step shows what pi said', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  const pi = hold(on, spawns, writes, OPENING, [say('back again'), idle('pi-a1', 'end_turn', { outputTokens: 4 })])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  let first: Step | undefined
  const pending = run($).then((step) => {
    first = step
  })
  await clock.settle()
  await clock.advance(QUIET_MS + MINUTE)
  const before = first
  if (before === undefined) {
    pi.release()
    await pending
  }
  expect(before?.result.stopReason, 'the step ended with a wait call while pi was quiet').toBe('tool_use')
  const call = before ? waitCall(before) : undefined
  expect(call?.args).toEqual({ kind: 'wait', title: QUIET_TITLE })
  const held = $.tool.call({ tool: call?.tool.name, tool_use_id: call?.tool.id, ...call?.args } as never)
  await clock.advance(MINUTE)
  pi.release()
  expect(await held).toEqual({ result: QUIET_ON })
  const next = await run($, { turnId: 't1', index: 1, model: 'haiku', messageCount: 3, agentId: 'a1' })
  expect(next.result.stopReason).toBe('end_turn')
  expect(next.result.answer).toContain('back again')
})

const BROKEN_CLOCKS: [string, () => Promise<number>, string][] = [
  ['throws', () => Promise.reject(new Error('no clock here')), 'its clock could not be read: no clock here'],
  ['gives NaN', () => Promise.resolve(Number.NaN), 'its clock could not be read: it gave NaN'],
]
for (const [what, now, said] of BROKEN_CLOCKS) {
  test(`a clock that ${what} fails the run with the reason, instead of turning the wait call off`, async () => {
    const later = gate()
    const { job, world } = fixture(async function* () {
      yield* []
      await later.opened
      return done
    })
    let waits = 0
    const wait = () => {
      waits += 1
      if (waits === 5) later.open()
      return Promise.resolve()
    }
    const step = await drain(steps.pump(world, { job, e: EVENT, signal: new AbortController().signal, wait, now }))
    expect(waits).toBe(1)
    expect(step.result.answer).toContain(said)
  })
}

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
