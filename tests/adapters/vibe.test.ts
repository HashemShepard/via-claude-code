import type { AgentInfo } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import type { AgentRecord } from '../../hooks/agents/record'
import { child } from '../child'
import { agentInfo, agentStore, idle, pluginData, ROOT, runTurn } from '../helpers'

type TestOn = Parameters<TestBody>[1]
type Spawn = { argv: string[]; input: string | undefined; env?: Record<string, string> }

const SID = 'f128aa39-e2e5-83ac-3ca5-c69317f8ce4a'
const update = (u: Record<string, unknown>) => ({ sessionId: SID, update: u })
const CAPTURED = [
  { relay: 'session', sessionId: SID, cwd: '/w' },
  { relay: 'model', name: 'mistral-large-4-0' },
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
    ran?: { argv: string[]; env?: Record<string, string> }[]
    runs?: string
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
        type: 'via:vibe',
        ...(out.effort === undefined ? {} : { effort: out.effort }),
        ...(out.taskStatus === undefined ? {} : { taskStatus: out.taskStatus }),
      }),
    ],
  }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('process.run', (_, e) => {
    const node = e.argv[0] === 'node' && e.argv[1] === '-p'
    if (!node) out.ran?.push({ argv: [...e.argv], env: e.init?.env })
    const stdout = node || out.runs === undefined ? '26.15.0 strip\n' : out.runs
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.write', () => ({ value: undefined }))
  const records = agentStore(on, { a1: { harness: 'vibe', mode: 'default', ...out.record } })
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    if (out.stdout) yield { stream: 'stdout' as const, text: out.stdout }
    return { value: { code: out.code ?? 0, signal: null } }
  })
  return records
}

const RELAY = ['node', `${ROOT}/relay/relay.mjs`, '--']
const configOf = (spawn: Spawn | undefined) => JSON.parse(spawn?.env?.RELAY_CONFIG ?? '{}') as Record<string, unknown>

test('a vibe agent runs `vibe-acp` behind the relay over ACP v1 in its ask mode, asking the person', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'vibe-acp'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'ask', RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' })
  expect(spawns[0]?.env).not.toHaveProperty('RELAY_ACP')
  expect(spawns[0]?.env).not.toHaveProperty('VIBE_ACTIVE_MODEL')
  expect(result.answer).toBe('Fixed. Done.\n\n— answered by vibe, mistral-large-4-0')
})

test("a model line and an AgentInfo effort become the relay's model and vibe's thinking option", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), effort: 'high' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: mistral-large-4-0\ngo' })
  await runTurn($)
  expect(spawns[0]?.env?.RELAY_MODEL).toBe('mistral-large-4-0')
  expect(spawns[0]?.env?.VIBE_ACTIVE_MODEL).toBe('mistral-large-4-0')
  expect(configOf(spawns[0])).toEqual({ thinking: 'high' })
})

test('a config line is refused: a vibe session offers no option that tunes the model', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'config: max_turns=20\ngo' })
  expect((await runTurn($)).result.answer).toContain('config')
  expect(spawns).toHaveLength(0)
})

for (const [mode, agentMode, policy] of [
  ['acceptEdits', 'accept-edits', 'ask'],
  ['auto', 'accept-edits', 'ask'],
  ['dontAsk', 'ask', 'deny'],
  ['bypassPermissions', 'auto-approve', 'allow'],
] as const) {
  test(`${mode} mode runs vibe in its ${agentMode} policy, and the relay answers its questions with ${policy}`, async ($, on) => {
    const spawns: Spawn[] = []
    arrange(on, spawns, { stdout: lines(CAPTURED), record: { mode } })
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    await runTurn($)
    expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: agentMode, RELAY_POLICY: policy })
  })
}

test('tools: read is refused: vibe-acp has no read-only mode, and nothing spawns', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read\nlook around' })
  expect((await runTurn($)).result.answer).toContain('vibe cannot enforce read-only tools, so a tools line is refused.')
  expect(spawns).toHaveLength(0)
})

test('plan mode is refused for vibe, and nothing spawns', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { stdout: lines(CAPTURED), record: { mode: 'plan' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  expect((await runTurn($)).result.answer).toContain('vibe cannot run in plan mode')
  expect(spawns).toHaveLength(0)
})

test('open answers the vibe --resume command, and forget has the relay delete the session', async ($, on) => {
  const spawns: Spawn[] = []
  const ran: { argv: string[]; env?: Record<string, string> }[] = []
  const forgotten = `${JSON.stringify({ relay: 'forgotten', sessionId: SID, how: 'deleted' })}\n`
  arrange(on, spawns, { record: { session: SID, cwd: '/w' }, taskStatus: 'completed', ran, runs: forgotten })
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const questions = e.questions as { question: string }[]
    return { result: { questions, answers: { [questions[0]?.question ?? '']: 'Forget it' } } }
  })
  const opened = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u1', action: 'open', agent: 'a1' } as never)
  expect(opened.result).toBe(`cd /w && vibe --resume ${SID}`)
  const forgot = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u2', action: 'forget', agent: 'a1' } as never)
  expect(forgot.result).toBe(`Forgot a1: vibe session ${SID} deleted, and via's record removed.`)
  expect(ran).toEqual([{ argv: [...RELAY, 'vibe-acp'], env: { RELAY_DELETE: SID } }])
})
