import type { AgentInfo } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import type { AgentRecord } from '../../hooks/agents/record'
import { MCODE } from '../../hooks/harness/adapters/mcode'
import { acpMode } from '../../hooks/harness/spec'
import { child } from '../child'
import { agentInfo, agentStore, idle, pluginData, ROOT, runTurn, STEP } from '../helpers'

type TestOn = Parameters<TestBody>[1]
type Spawn = { argv: string[]; input: string | undefined; env?: Record<string, string> }

const SID = '01a25a85-af19-79e3-80ff-979e9cfc9ffd'
const update = (u: Record<string, unknown>) => ({ sessionId: SID, update: u })
const CAPTURED = [
  { relay: 'session', sessionId: SID, cwd: '/w' },
  { relay: 'model', name: 'minimax/DeepSeek-Flash' },
  { relay: 'steered' },
  update({ content: { text: 'Fixed. ', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  update({ content: { text: 'Done.', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  idle(SID, 'end_turn', { inputTokens: 100, outputTokens: 10, totalTokens: 110 }),
  { relay: 'done', stopReason: 'end_turn' },
]
const lines = (events: unknown[]) => `${events.map((e) => JSON.stringify(e)).join('\n')}\n`

function arrange(
  on: TestOn,
  spawns: Spawn[],
  out: {
    stdout?: string
    code?: number
    record?: Partial<AgentRecord>
    effort?: AgentInfo['effort']
    taskStatus?: AgentInfo['taskStatus']
  } = { stdout: lines(CAPTURED) },
) {
  mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  pluginData(on)
  on('agent.list', () => ({
    value: [
      agentInfo({
        id: 'a1',
        description: 'x',
        type: 'via:mcode',
        ...(out.effort === undefined ? {} : { effort: out.effort }),
        ...(out.taskStatus === undefined ? {} : { taskStatus: out.taskStatus }),
      }),
    ],
  }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: '26.15.0 strip\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('fs.write', () => ({ value: undefined }))
  const records = agentStore(on, { a1: { harness: 'mcode', mode: 'default', ...out.record } })
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    if (out.stdout) yield { stream: 'stdout' as const, text: out.stdout }
    return { value: { code: out.code ?? 0, signal: null } }
  })
  return records
}

const RELAY = ['node', `${ROOT}/relay/relay.mjs`, '--']
const configOf = (spawn: Spawn | undefined) => JSON.parse(spawn?.env?.RELAY_CONFIG ?? '{}') as Record<string, unknown>

test('an mcode agent runs `mcode acp` behind the relay in Ask permission mode, asking the person', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'mcode', 'acp'])
  expect(spawns[0]?.env).toMatchObject({
    RELAY_AGENT_MODE: 'default',
    RELAY_POLICY: 'ask',
    RELAY_STEER: 'prompt',
    RELAY_CONFIG: JSON.stringify({ permissionMode: 'default' }),
  })
  expect(result.answer).toBe('Fixed. Done.\n\n— answered by mcode, minimax/DeepSeek-Flash')
})

test("a model line becomes the relay's model, which mcode sets as its model config option", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: minimax/MiniMax-M4\ngo' })
  await runTurn($)
  expect(spawns[0]?.env?.RELAY_MODEL).toBe('minimax/MiniMax-M4')
  expect(configOf(spawns[0])).toEqual({ permissionMode: 'default' })
})

test("an AgentInfo effort 'high' becomes mcode's thinkingEffort config option", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), effort: 'high' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(configOf(spawns[0])).toEqual({ permissionMode: 'default', thinkingEffort: 'high' })
})

test('a config line becomes the relay options, for options that tune the model', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'config: contextWindow=1000000\ngo' })
  await runTurn($)
  expect(JSON.parse(spawns[0]?.env?.RELAY_OPTIONS ?? '{}')).toEqual({ contextWindow: '1000000' })
})

test('tools: read is refused: mcode offers via no enforced read-only mode, and its readOnly fallback stays default+deny', async ($, on) => {
  expect(acpMode(MCODE, true, 'bypassPermissions')).toEqual({
    policy: 'deny',
    config: { permissionMode: 'default' },
  })
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read\nlook around' })
  const { result } = await runTurn($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain('mcode cannot enforce read-only tools, so a tools line is refused.')
})

test('bypass mode runs mcode in full-access permission mode, approving what it asks', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), record: { mode: 'bypassPermissions' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'default', RELAY_POLICY: 'allow' })
  expect(configOf(spawns[0])).toEqual({ permissionMode: 'bypassPermissions' })
})

test('dontAsk mode runs mcode in Ask permission mode and denies what it asks', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), record: { mode: 'dontAsk' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'default', RELAY_POLICY: 'deny' })
  expect(configOf(spawns[0])).toEqual({ permissionMode: 'default' })
})

test('acceptEdits mode runs mcode in Ask permission mode and asks the person, as default does', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), record: { mode: 'acceptEdits' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'default', RELAY_POLICY: 'ask' })
  expect(configOf(spawns[0])).toEqual({ permissionMode: 'default' })
})

test('auto mode runs mcode in Auto permission mode and asks the person what that mode leaves to them', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), record: { mode: 'auto' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'default', RELAY_POLICY: 'ask' })
  expect(configOf(spawns[0])).toEqual({ permissionMode: 'auto' })
})

test('every runnable mcode mode sets agentMode default so a session left in plan mode exits it', () => {
  for (const mode of ['default', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions'] as const) {
    expect(acpMode(MCODE, false, mode).agentMode).toBe('default')
  }
})

test('plan mode is refused for mcode on a new run, and nothing spawns', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), record: { mode: 'plan' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await runTurn($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toBe(
    'mcode cannot run in plan mode: it has no read-only mode that via can enforce. Leave plan mode to run it, or ask a harness that can enforce read-only.',
  )
})

test('a follow-up to an existing mcode agent after switching to plan mode is refused, and nothing spawns', async ($, on) => {
  const spawns: Spawn[] = []
  const records = arrange(on, spawns)
  on('agent.spawn', () => ({ model: 'mcode', agentId: 'a1' }))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns).toHaveLength(1)
  expect(records.record('a1')?.session).toBe(SID)
  await $.agent.spawn({
    tool_use_id: 'toolu_mcode_plan',
    subagentType: 'via:mcode',
    description: 'x',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: false,
    fork: false,
    prompt: 'go on',
    permissionMode: 'plan',
    resume: { agentId: 'a1' },
  })
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'go on' })
  const { result } = await runTurn($, { ...STEP, turnId: 't2', messageCount: 2 })
  expect(spawns).toHaveLength(1)
  expect(result.answer).toBe(
    'mcode cannot run in plan mode: it has no read-only mode that via can enforce. Leave plan mode to run it, or ask a harness that can enforce read-only.',
  )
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

test('open answers the mcode --session command, and forget is refused with no dialog through the agents tool', async ($, on) => {
  const spawns: Spawn[] = []
  const asked: string[] = []
  arrange(on, spawns, { record: { session: SID, cwd: '/w' }, taskStatus: 'completed' })
  on('tool.call', { tool: 'AskUserQuestion' }, () => {
    asked.push('asked')
    return { deny: 'dismissed' }
  })
  const opened = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u1', action: 'open', agent: 'a1' } as never)
  expect(opened.result).toBe(`cd /w && mcode --session ${SID}`)
  expect('isError' in opened && opened.isError === true).toBe(false)
  const forgot = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u2', action: 'forget', agent: 'a1' } as never)
  expect(forgot.result).toBe(
    "mcode offers via no way to delete its sessions, so via keeps this agent: its session stays in mcode's history.",
  )
  expect('isError' in forgot && forgot.isError === true).toBe(true)
  expect(asked).toEqual([])
  expect(spawns).toEqual([])
})
