import type { AgentInfo } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import type { AgentRecord } from '../../hooks/agents/record'
import { claude } from '../../hooks/harness/adapters/claude'
import { child } from '../child'
import { agentInfo, agentStore, DATA, idle, pluginData, ROOT, runTurn } from '../helpers'

type TestOn = Parameters<TestBody>[1]
type Spawn = { argv: string[]; input: string | undefined; env?: Record<string, string> }
type Arranged = {
  stdout?: string
  record?: Partial<AgentRecord>
  effort?: AgentInfo['effort']
  uninstalled?: boolean
  installs?: string[][]
}

const SID = '04f9914a-c39c-4004-9c69-cad7bbea8237'
const update = (u: Record<string, unknown>) => ({ sessionId: SID, update: u })
const CAPTURED = [
  { relay: 'session', sessionId: SID, cwd: '/w' },
  { relay: 'model', name: 'haiku' },
  { relay: 'steered' },
  update({ content: { text: 'PO', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  update({ content: { text: 'NG', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  idle(SID, 'end_turn', { inputTokens: 2, outputTokens: 5, totalTokens: 42752 }),
  { relay: 'done', stopReason: 'end_turn' },
]
const lines = (events: unknown[]) => `${events.map((e) => JSON.stringify(e)).join('\n')}\n`
const PIN = '7.8.9'
const LOCK = JSON.stringify({ packages: { 'node_modules/@agentclientprotocol/claude-agent-acp': { version: PIN } } })
const INSTALL = `${DATA}/acp/claude-agent-acp-${PIN}`
const ENTRY = `${INSTALL}/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js`
const RELAY = ['node', `${ROOT}/relay/relay.mjs`, '--', 'node', ENTRY]

function arrange(on: TestOn, spawns: Spawn[], out: Arranged = {}) {
  mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  pluginData(on)
  on('agent.list', () => ({
    value: [agentInfo({ id: 'a1', description: 'x', type: 'via:claude', ...(out.effort === undefined ? {} : { effort: out.effort }) })],
  }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('process.run', (_, e) => {
    if (e.argv[0] === 'npm') out.installs?.push([...e.argv])
    return { value: { exitCode: 0, stdout: '26.12.1 strip\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.write', () => ({ value: undefined }))
  on('fs.read', (_, e) => ({ value: e.path.endsWith('/relay/claude-agent-acp/package-lock.json') ? LOCK : `contents of ${e.path}` }))
  on('fs.stat', (_, e) => {
    if (out.uninstalled && e.path.startsWith(INSTALL)) throw new Error('ENOENT')
    return { value: { kind: e.path.startsWith(INSTALL) ? 'file' : 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } }
  })
  on('fs.list', () => ({ value: [] }))
  const records = agentStore(on, { a1: { harness: 'claude', mode: 'default', ...out.record } })
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    yield { stream: 'stdout' as const, text: out.stdout ?? lines(CAPTURED) }
    return { value: { code: 0, signal: null } }
  })
  return records
}

test("a claude agent runs the pinned claude-agent-acp behind the relay over ACP v2, on the person's own claude, asking the person", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await runTurn($)
  expect(spawns[0]?.argv).toEqual(RELAY)
  expect(spawns[0]?.input).toBe('go')
  expect(spawns[0]?.env).toMatchObject({
    RELAY_ACP: '2',
    RELAY_AGENT_MODE: 'default',
    RELAY_POLICY: 'ask',
    RELAY_STEER: 'prompt',
    RELAY_LOGIN: 'claude auth login',
    RELAY_LOGIN_UNLESS: 'ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN',
    CLAUDE_CODE_EXECUTABLE: 'claude',
  })
  expect(result.answer).toBe('PONG\n\n— answered by claude, haiku')
})

test('in a session with nobody to ask, a signed-out claude starts no login', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(spawns[0]?.env?.RELAY_LOGIN).toBe('claude auth login')
  expect(spawns[0]?.env?.RELAY_LOGIN_UNLESS).toBeUndefined()
})

test("a claude agent's sessions stay out of Remote Control, as Claude Code's own agents do: a run's and a usage check's", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  const usage = claude.usage.request({ root: ROOT, installed: '/acp/index.js' })
  for (const env of [spawns[0]?.env, usage.env]) {
    expect(JSON.parse(env?.RELAY_SESSION_META ?? '{}')).toEqual({
      claudeCode: { options: { settings: { remoteControlAtStartup: false }, settingsDelivery: 'argv' } },
    })
  }
})

test('claude-agent-acp is installed from its committed lockfile on first use', async ($, on) => {
  const spawns: Spawn[] = []
  const installs: string[][] = []
  arrange(on, spawns, { uninstalled: true, installs })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(installs).toEqual([['npm', 'ci', '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund']])
})

test("a model line becomes the relay's model, which Claude Code sets as its model option", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: haiku\ngo' })
  await runTurn($)
  expect(spawns[0]?.env?.RELAY_MODEL).toBe('haiku')
})

test("an AgentInfo effort becomes Claude Code's effort option, passed as is", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, { effort: 'xhigh' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(JSON.parse(spawns[0]?.env?.RELAY_CONFIG ?? '{}')).toEqual({ effort: 'xhigh' })
})

test("a config line goes to the relay as the person's option", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'config: ultracode=true\ngo' })
  await runTurn($)
  expect(JSON.parse(spawns[0]?.env?.RELAY_OPTIONS ?? '{}')).toEqual({ ultracode: 'true' })
})

test('a tools line is refused: Claude Code has no read-only mode to enforce', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read\nlook around' })
  const { result } = await runTurn($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain('claude cannot enforce read-only tools, so a tools line is refused.')
})

for (const [mode, agentMode, policy] of [
  ['plan', 'plan', 'deny'],
  ['acceptEdits', 'acceptEdits', 'ask'],
  ['auto', 'auto', 'ask'],
  ['bypassPermissions', 'bypassPermissions', 'allow'],
  ['dontAsk', 'default', 'deny'],
] as const)
  test(`${mode} mode runs claude in its ${agentMode} mode, and what it asks gets: ${policy}`, async ($, on) => {
    const spawns: Spawn[] = []
    arrange(on, spawns, { record: { mode } })
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    await runTurn($)
    expect(spawns[0]?.argv).toEqual(RELAY)
    expect(spawns[0]?.env).toMatchObject({ RELAY_AGENT_MODE: agentMode, RELAY_POLICY: policy })
  })
