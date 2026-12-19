import type { AgentInfo } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import type { AgentRecord } from '../../hooks/agents/record'
import { muse } from '../../hooks/harness/adapters/muse'
import { child } from '../child'
import { agentInfo, agentStore, idle, pluginData, ROOT, runTurn, STEP } from '../helpers'

type TestOn = Parameters<TestBody>[1]
type Spawn = { argv: string[]; input: string | undefined; env?: Record<string, string> }

const SID = '01a25a85-af19-79e3-80ff-979e9cfc9ffd'
const update = (u: Record<string, unknown>) => ({ sessionId: SID, update: u })
const CAPTURED = [
  { relay: 'session', sessionId: SID, cwd: '/w' },
  { relay: 'model', name: 'muse-ember-1.1' },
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
  } = { stdout: lines(CAPTURED) },
) {
  mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  pluginData(on)
  on('agent.list', () => ({
    value: [agentInfo({ id: 'a1', description: 'x', type: 'via:muse', ...(out.effort === undefined ? {} : { effort: out.effort }) })],
  }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: '26.12.1 strip\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('fs.write', () => ({ value: undefined }))
  const records = agentStore(on, { a1: { harness: 'muse', mode: 'default', ...out.record } })
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    if (out.stdout) yield { stream: 'stdout' as const, text: out.stdout }
    return { value: { code: out.code ?? 0, signal: null } }
  })
  return records
}

const RELAY = ['node', `${ROOT}/relay/relay.mjs`, '--']

const noProjectMcp = (on: TestOn) =>
  on('fs.stat', (_, e) => {
    if (e.path.endsWith('.mcp.json')) throw new Error('ENOENT')
    return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } }
  })

test('a muse agent runs `muse acp` behind the relay in promptUnmatched mode, asking the person', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp'])
  expect(spawns[0]?.env).toMatchObject({
    RELAY_AGENT_MODE: 'promptUnmatched',
    RELAY_POLICY: 'ask',
    RELAY_STEER: 'prompt',
  })
  expect(result.answer).toBe('Fixed. Done.\n\n— answered by muse, muse-ember-1.1')
})

test("a model line becomes the relay's model, which muse sets as its model config option", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: muse-spark-1.3\ngo' })
  await runTurn($)
  expect(spawns[0]?.env?.RELAY_MODEL).toBe('muse-spark-1.3')
  expect(spawns[0]?.env?.RELAY_CONFIG).toBeUndefined()
})

test("a thinking line is refused, naming the Agent tool's effort parameter instead", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'thinking: high\ngo' })
  const { result } = await runTurn($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain("thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max).")
})

test("an AgentInfo effort 'max' becomes muse's reasoning_effort config, passed as is", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { effort: 'max' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp', '-c', 'reasoning_effort="max"'])
})

test('every AgentInfo effort level reaches muse reasoning_effort one-to-one, its quotes escaped for cmd on Windows', () => {
  for (const level of ['low', 'medium', 'high', 'xhigh', 'max']) {
    const effortFrom = (root: string) =>
      muse.start({ choice: { thinking: level }, prompt: 'go', agentId: 'a1', root, mode: 'default' }).argv.at(-1)
    expect(effortFrom('/plugin')).toBe(`reasoning_effort="${level}"`)
    expect(effortFrom('C:\\plugin')).toBe(`reasoning_effort=\\"${level}\\"`)
  }
})

test('a config line is refused: muse takes no config options', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'config: fast-mode=on\ngo' })
  const { result } = await runTurn($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain('muse takes no config options.')
})

test('tools: read runs muse with writes and shell disabled, in denyUnmatched mode, denying what it asks', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  noProjectMcp(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read\nlook around' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp', '--disable-write', '--disable-shell'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'denyUnmatched', RELAY_POLICY: 'deny' })
})

test('tools: read in bypass mode stays read-only: writes and shell disabled, never unsandboxed', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { record: { mode: 'bypassPermissions' } })
  noProjectMcp(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read\nlook around' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp', '--disable-write', '--disable-shell'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'denyUnmatched', RELAY_POLICY: 'deny' })
})

test("tools: read is refused under a project's .mcp.json, whose servers muse starts at session start when the folder is trusted", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  on('fs.stat', (_, e) =>
    e.path.endsWith('.mcp.json')
      ? { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false, realPath: e.path } }
      : { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } },
  )
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read\nlook around' })
  const { result } = await runTurn($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain('muse cannot run read-only here')
  expect(result.answer).toContain('.mcp.json)')
})

test('bypass mode runs muse unsandboxed with its workspace trusted in allowAll mode, approving what it asks', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { record: { mode: 'bypassPermissions' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp', '--disable-sandbox', '--trust-workspace'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'allowAll', RELAY_POLICY: 'allow' })
})

test('dontAsk mode runs muse in denyUnmatched mode, denying what it asks', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { record: { mode: 'dontAsk' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'denyUnmatched', RELAY_POLICY: 'deny' })
})

test('acceptEdits mode runs muse in promptUnmatched mode and asks the person, as default does', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { record: { mode: 'acceptEdits' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'promptUnmatched', RELAY_POLICY: 'ask' })
})

test('auto mode runs muse in onRequest mode with its workspace trusted, asking what that mode leaves to the person', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { record: { mode: 'auto' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.argv).toEqual([...RELAY, 'muse', 'acp', '--trust-workspace'])
  expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: 'onRequest', RELAY_POLICY: 'ask' })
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
