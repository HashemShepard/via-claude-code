import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { child } from './child'
import { agentInfo, agentStore, NODE, pinned, pluginData, run, runTurn, STEP } from './helpers'

type On = Parameters<TestBody>[1]

function fallback(on: On) {
  let requests = 0
  on('turn.step', async function* (_, e) {
    requests += 1
    yield { kind: 'text', index: 0, text: 'API fallback' }
    return { turnId: e.turnId, index: e.index, answer: 'API fallback', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  return () => requests
}

const ROOT = '01a18155-81d4-7ba0-8246-5cba1d8adb3b'
const CHILD = `${ROOT}:subagent:01a18155-8b4f-7403-bb8f-f472976c48cd`
const MODEL = {
  configOptions: [{ currentValue: 'gpt-6-luna', type: 'select', id: 'model', name: 'Model', category: 'model', options: [] }],
}
const CAPTURED = [
  { relay: 'session', sessionId: ROOT, cwd: '/repo' },
  { relay: 'steered' },
  { sessionId: ROOT, update: { sessionId: CHILD, title: 'List acp', capabilities: {}, sessionUpdate: 'subagent_update' } },
  { sessionId: CHILD, update: { ...MODEL, sessionUpdate: 'config_option_update' } },
  { sessionId: ROOT, update: { sessionId: CHILD, state: { state: 'running' }, sessionUpdate: 'subagent_update' } },
  { sessionId: CHILD, update: { content: { text: 'steps.ts', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' } },
  { sessionId: ROOT, update: { sessionId: CHILD, state: { stopReason: 'end_turn', state: 'idle' }, sessionUpdate: 'subagent_update' } },
]

async function nestedChild($: Parameters<TestBody>[0], on: On, failure?: string, auto?: boolean, afterText: unknown[] = []) {
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  const store = agentStore(on, { a1: { harness: 'codex' } })
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'parent', type: 'via:codex' })] }))
  on('session.messages', () => ({ value: [] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('agent.spawn', (_, e) => ({ agentId: 'n1', model: e.model ?? 'codex' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  on('fs.write', () => ({ value: undefined }))
  on('process.run', () => ({ value: NODE }))
  const line = (events: unknown[]) => `${events.map((e) => JSON.stringify(e)).join('\n')}\n`
  child(on, async function* () {
    yield { stream: 'stdout', text: line(CAPTURED.slice(0, 5)) }
    yield {
      stream: 'stdout',
      text: line([
        CAPTURED[5],
        ...afterText,
        failure
          ? {
              sessionId: ROOT,
              update: {
                sessionId: CHILD,
                state: { state: 'idle', stopReason: 'error', error: { message: failure } },
                sessionUpdate: 'subagent_update',
              },
            }
          : CAPTURED[6],
        { relay: 'done', stopReason: 'end_turn' },
      ]),
    }
    return { value: { code: 0, signal: null } }
  })
  const requests = fallback(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'List acp' })
  const parent = await run($)
  const tool = parent.chunks.find((c) => c.kind === 'tool')
  expect(tool?.kind === 'tool' && tool.name).toBe('Agent')
  await $.agent.spawn({
    tool_use_id: tool?.kind === 'tool' ? tool.id : '',
    subagentType: 'via:codex',
    prompt: 'List acp',
    description: 'List acp',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'codex',
    parentAgentId: 'a1',
    background: true,
    fork: false,
    ...(auto ? { permissionMode: 'auto' as const } : {}),
  })
  await $.turn.start({ turnId: 'nested', agentId: 'n1', text: 'List acp' })
  return { clock, requests, store, finish: () => run($, { ...STEP, index: 1 }) }
}

test("a nested agent's report is taken before Claude Code tells anyone of it, and its parent's goes on", async ($, on) => {
  on('agent.report', (_, event) => ({ text: event.text }))
  await nestedChild($, on)
  const report = {
    subagentType: 'via:codex',
    provider: { plugin: 'via', tier: 'user' as const },
    status: 'completed' as const,
    text: 'done',
  }
  expect(await $.agent.report({ ...report, agentId: 'n1', parentAgentId: 'a1' })).toEqual({ consumed: expect.any(String) })
  expect(await $.agent.report({ ...report, agentId: 'a1' })).toEqual({ text: 'done' })
})

const REPORT = {
  subagentType: 'via:codex',
  provider: { plugin: 'via', tier: 'user' as const },
  status: 'completed' as const,
  text: 'done',
  agentId: 'n1',
}
const RESUME = {
  tool_use_id: 'send',
  subagentType: 'via:codex',
  prompt: 'What did you find?',
  description: 'List acp',
  provider: { plugin: 'engine', tier: 'core' as const },
  parentModel: 'codex',
  background: true,
  fork: false,
  resume: { agentId: 'n1' },
}

test('a message to a nested agent is refused at once, running or finished, and names the agent to message instead', async ($, on) => {
  const passed: string[] = []
  on('tool.call', { tool: 'SendMessage' }, (_, e) => {
    passed.push(String(e.to))
    return { result: { success: true, message: 'queued' } }
  })
  await nestedChild($, on)
  const sent = await $.tool.call({ tool: 'SendMessage', tool_use_id: 'm1', to: 'n1', message: 'What did you find?' })
  expect(sent.result).toEqual({
    success: false,
    message: "n1 is codex's own subagent, which takes messages only from codex. Send this to a1, the agent that started it.",
  })
  expect(await $.agent.spawn(RESUME)).toEqual({ deny: expect.stringContaining('Send this to a1') })
  await $.tool.call({ tool: 'SendMessage', tool_use_id: 'm2', to: 'other', message: 'hi' })
  expect(passed).toEqual(['other'])
})

test('a nested agent an earlier load of the plugin started neither reports to its parent nor takes a message', async ($, on) => {
  on('agent.report', (_, event) => ({ text: event.text }))
  agentStore(on, { n1: { harness: 'codex', nested: true } })
  on('agent.list', () => ({ value: [] }))
  expect(await $.agent.report({ ...REPORT, parentAgentId: 'a1' })).toEqual({ consumed: expect.any(String) })
  expect(await $.agent.report({ ...REPORT, agentId: 'other' })).toEqual({ text: 'done' })
  const sent = await $.tool.call({ tool: 'SendMessage', tool_use_id: 'm1', to: 'n1', message: 'hi' })
  expect(sent.result).toMatchObject({ success: false, message: expect.stringContaining('Send this to the agent that started it') })
})

test('a failed nested child keeps its partial text and ends with the failure, never a signature', async ($, on) => {
  const child = await nestedChild($, on, 'Authentication required')
  const pending = run($, { ...STEP, turnId: 'nested', agentId: 'n1', model: 'gpt-6-luna' })
  await child.clock.settle()
  await child.finish()
  const { chunks, result } = await pending
  expect(result.answer).toBe('steps.ts\n\nThe codex subagent failed: Authentication required')
  expect(
    chunks
      .filter((c) => c.kind === 'text')
      .map((c) => (c.kind === 'text' ? c.text : ''))
      .join(''),
  ).toBe(result.answer)
  expect(result.stopReason).toBe('end_turn')
  expect(child.requests()).toBe(0)
})

test("a nested child's notice is said in its own answer, after what it said and before its signature", async ($, on) => {
  const notice = {
    sessionId: CHILD,
    update: { sessionUpdate: 'notice', severity: 'info', title: 'Model rerouted', description: 'Switched from a to b.' },
  }
  const child = await nestedChild($, on, undefined, false, [notice])
  const pending = run($, { ...STEP, turnId: 'nested', agentId: 'n1', model: 'gpt-6-luna' })
  await child.clock.settle()
  await child.finish()
  const { result } = await pending
  expect(result.answer).toBe('steps.ts\n\nModel rerouted. Switched from a to b.\n\n— answered by codex subagent, gpt-6-luna')
})

test('a step whose hook throws ends in via, never as a model request, and says why in the log', async ($, on) => {
  const logged: string[] = []
  on('ui.log', (_, e) => {
    logged.push(e.text)
    return { value: undefined }
  })
  agentStore(on, { a1: { harness: 'codex' } })
  on('agent.list', () => ({ deny: 'list unavailable' }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  const requests = fallback(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'List acp' })
  const { result } = await run($)
  expect(result.answer).toBe('The codex failed: via could not render its next step.')
  expect(result.stopReason).toBe('end_turn')
  expect(result.toolUses).toEqual([])
  expect(requests()).toBe(0)
  expect(logged.some((line) => line.includes("via's step for codex failed") && line.includes('list unavailable'))).toBe(true)
})

test("a nested agent's spawn and answer are kept for a new process", async ($, on) => {
  const child = await nestedChild($, on)
  expect(child.store.record('n1')).toMatchObject({ harness: 'codex', handback: false, nested: true })
  const pending = run($, { ...STEP, turnId: 'nested', agentId: 'n1', model: 'gpt-6-luna' })
  await child.clock.settle()
  await child.finish()
  const { result } = await pending
  expect(child.store.record('n1')?.report).toBe(result.answer)
})

function newProcess(on: On, report?: string, handback?: { handedBack: boolean }) {
  mock.env(on, { HOME: '/home/u' })
  on('agent.list', () => ({ value: [agentInfo({ id: 'n1', description: 'List acp', type: 'general-purpose' })] }))
  agentStore(on, {
    n1: {
      harness: 'codex',
      nested: true,
      handback: handback !== undefined,
      ...(report ? { report } : {}),
      handedBack: handback?.handedBack,
    },
  })
  let spawned = 0
  // biome-ignore lint/correctness/useYield: a streaming hook must be an async generator, even one that answers at once
  child(on, async function* () {
    spawned += 1
    return { value: { code: 0, signal: null } }
  })
  on('session.messages', () => ({ value: [] }))
  return { requests: fallback(on), spawned: () => spawned }
}

test('a nested agent in a new process answers with its saved answer', async ($, on) => {
  const fresh = newProcess(on, 'steps.ts\n\n— answered by codex subagent, gpt-6-luna')
  const { result } = await run($, { ...STEP, turnId: 'resumed', agentId: 'n1' })
  expect(result.answer).toBe('steps.ts\n\n— answered by codex subagent, gpt-6-luna')
  expect(fresh.requests()).toBe(0)
  expect(fresh.spawned()).toBe(0)
})

test('a nested agent in a new process with no saved answer says it was cut off, and runs nothing', async ($, on) => {
  const fresh = newProcess(on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  await $.turn.start({ turnId: 'resumed', agentId: 'n1', text: 'List acp' })
  const { result } = await run($, { ...STEP, turnId: 'resumed', agentId: 'n1' })
  expect(result.answer).toContain('codex run was cut off before it answered')
  expect(fresh.requests()).toBe(0)
  expect(fresh.spawned()).toBe(0)
})

test('an auto-mode nested agent its old process handed back is not handed back again in a new process', async ($, on) => {
  const report = 'steps.ts\n\n— answered by codex subagent, gpt-6-luna'
  newProcess(on, report, { handedBack: true })
  const { result } = await run($, { ...STEP, turnId: 'resumed', agentId: 'n1' })
  expect(result.toolUses).toEqual([])
  expect(result.answer).toBe(report)
})

test('an auto-mode nested agent never handed back hands its saved answer back in a new process', async ($, on) => {
  newProcess(on, 'steps.ts', { handedBack: false })
  const { result } = await run($, { ...STEP, turnId: 'resumed', agentId: 'n1' })
  expect(result.toolUses[0]?.name).toBe('SubagentHandback')
})

test("an auto-mode nested agent's handback is marked done once it hands back, for a new process to see", async ($, on) => {
  const child = await nestedChild($, on, undefined, true)
  const pending = run($, { ...STEP, turnId: 'nested', agentId: 'n1', model: 'gpt-6-luna' })
  await child.clock.settle()
  await child.finish()
  const { result } = await pending
  expect(result.toolUses[0]?.name).toBe('SubagentHandback')
  expect(child.store.record('n1')?.handedBack).toBe(true)
})

test("a nested child's answer said before its last call is said again in its last step", async ($, on) => {
  const child = await nestedChild($, on, undefined, false, [
    { sessionId: CHILD, update: { toolCallId: 'x', title: 'ls', kind: 'read', status: 'in_progress', sessionUpdate: 'tool_call_update' } },
    { sessionId: CHILD, update: { toolCallId: 'x', status: 'failed', sessionUpdate: 'tool_call_update' } },
  ])
  const pending = runTurn($, { ...STEP, turnId: 'nested', agentId: 'n1', model: 'gpt-6-luna' })
  await child.clock.settle()
  await child.finish()
  const { chunks, result } = await pending
  expect(result.answer).toBe('steps.ts\n\n— answered by codex subagent, gpt-6-luna')
  const lastCall = chunks.findLastIndex((c) => c.kind === 'tool')
  const after = chunks.slice(lastCall + 1).map((c) => (c.kind === 'text' ? c.text : ''))
  expect(after.join('')).toBe(result.answer)
})
