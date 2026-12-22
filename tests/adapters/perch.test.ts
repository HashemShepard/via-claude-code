import type { AgentInfo } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import type { AgentRecord } from '../../hooks/agents/record'
import { perch } from '../../hooks/harness/adapters/perch'
import { child } from '../child'
import { agentInfo, agentStore, idle, pluginData, ROOT, runTurn, STEP } from '../helpers'

type TestOn = Parameters<TestBody>[1]
type Spawn = { argv: string[]; input: string | undefined; env?: Record<string, string> }

const SID = 'perch-5b0f0d63-3a5e-4c0e-93b1-0d5e6f1d9a11'
const update = (u: Record<string, unknown>) => ({ sessionId: SID, update: u })
const CAPTURED = [
  { relay: 'session', sessionId: SID, cwd: '/w' },
  { relay: 'model', name: 'deepseek-flash-starter' },
  { relay: 'steered' },
  update({ content: { text: 'Fixed. ', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  update({ content: { text: 'Done.', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  idle(SID, 'end_turn', { inputTokens: 100, outputTokens: 10, totalTokens: 110 }),
  { relay: 'done', stopReason: 'end_turn' },
]
const lines = (events: unknown[]) => `${events.map((e) => JSON.stringify(e)).join('\n')}\n`

function arrange(on: TestOn, spawns: Spawn[], out: { record?: Partial<AgentRecord>; effort?: AgentInfo['effort'] } = {}) {
  mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  pluginData(on)
  on('agent.list', () => ({
    value: [agentInfo({ id: 'a1', description: 'x', type: 'via:perch', ...(out.effort === undefined ? {} : { effort: out.effort }) })],
  }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: '26.12.1 strip\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('fs.write', () => ({ value: undefined }))
  const records = agentStore(on, { a1: { harness: 'perch', mode: 'default', ...out.record } })
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    yield { stream: 'stdout' as const, text: lines(CAPTURED) }
    return { value: { code: 0, signal: null } }
  })
  return records
}

const RELAY = ['node', `${ROOT}/relay/relay.mjs`, '--']
const SHIM = ['node', `${ROOT}/relay/perch-acp.mjs`]

test('a perch agent runs the shim around `perch run` behind the relay, in auto_review, and says which model answered', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, ...SHIM, '--permission', 'auto_review'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' })
  expect(spawns[0]?.env).not.toHaveProperty('RELAY_AGENT_MODE')
  expect(result.answer).toBe('Fixed. Done.\n\n— answered by perch, deepseek-flash-starter')
})

test("a model line becomes the relay's model, which the shim takes as its model config option", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: glm-5.3-flash-starter\ngo' })
  await runTurn($)
  expect(spawns[0]?.env?.RELAY_MODEL).toBe('glm-5.3-flash-starter')
})

test("an AgentInfo effort becomes the shim's effort config option, one-to-one", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { effort: 'xhigh' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(JSON.parse(spawns[0]?.env?.RELAY_CONFIG ?? '{}')).toEqual({ effort: 'xhigh' })
})

for (const [mode, permission, policy] of [
  ['default', 'auto_review', 'ask'],
  ['acceptEdits', 'auto_review', 'ask'],
  ['auto', 'take_the_wheel', 'allow'],
  ['bypassPermissions', 'take_the_wheel', 'allow'],
  ['dontAsk', 'plan', 'deny'],
  ['plan', 'plan', 'deny'],
] as const)
  test(`${mode} mode runs perch with --permission ${permission}, and the relay answers its questions with ${policy}`, async ($, on) => {
    const spawns: Spawn[] = []
    arrange(on, spawns, { record: { mode } })
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    await runTurn($)
    expect(spawns[0]?.argv).toEqual([...RELAY, ...SHIM, '--permission', permission])
    expect(spawns[0]?.env).toMatchObject({ RELAY_POLICY: policy })
  })

test('plan mode runs the shim in plan, denying what it asks', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { record: { mode: 'plan' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'look around' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, ...SHIM, '--permission', 'plan'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_POLICY: 'deny' })
})

test('a tools: read line is refused and nothing runs: perch writes its .perch folder whatever the mode', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read\nlook around' })
  const { result } = await runTurn($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain('perch cannot enforce read-only tools')
})

test('the session is saved, and a follow-up loads it', async ($, on) => {
  const spawns: Spawn[] = []
  const records = arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(records.record('a1')?.session).toBe(SID)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'go on' })
  await runTurn($, { ...STEP, turnId: 't2', messageCount: 2 })
  expect(spawns[1]?.env?.RELAY_SESSION).toBe(SID)
})

const USAGE = [
  'Perch Tokens',
  '- Plan: Starter · 20,000 PT / month (up to $20 API usage)',
  '- Month      ░░░ 67 PT / 20,000 PT · 0%',
  '- 5h         3% · used · resets in 1h 5m',
  '- Weekly     2% · used · resets in 1d 3h',
  '- Activity   16 chats this month · 67 PT in 7 days · 441,352 model tokens',
].join('\n')

test('`perch usage` text becomes one pool with a meter for the month, the 5 hour window and the week', () => {
  expect(perch.usage.pools(USAGE)).toEqual([
    {
      poolId: 'perch',
      label: 'Perch Tokens',
      description: 'Starter · 20,000 PT / month (up to $20 API usage)',
      meters: [
        { meterId: 'month', label: 'Month', used: 67, limit: 20000, unit: 'PT', usedPercent: 0, window: 'P1M' },
        { meterId: '5h', label: '5 hours, resets in 1h 5m', usedPercent: 3, window: 'PT5H' },
        { meterId: 'weekly', label: 'Weekly, resets in 1d 3h', usedPercent: 2, window: 'P7D' },
      ],
    },
  ])
})

test('usage text with no meter in it is unknown, never an empty pool', () => {
  expect(perch.usage.pools('')).toBeUndefined()
  expect(perch.usage.pools('Perch Tokens\n- Plan: Starter\nnot signed in\n')).toBeUndefined()
  expect(perch.usage.pools('{"team": null}')).toBeUndefined()
})

test("usage runs the shim's usage command with no relay in between", () => {
  expect(perch.usage.request({ root: ROOT })).toEqual({ argv: [...SHIM, 'usage'], env: {} })
})
