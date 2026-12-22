import type { AgentInfo } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { PI, pi } from '../../hooks/harness/adapters/pi'
import { acpMode } from '../../hooks/harness/spec'
import { child } from '../child'
import { bottom, ENV, expectPiSpawn, idle, ROOT, run, runTurn, type Spawn, STEP, type Write } from '../helpers'

type TestOn = Parameters<TestBody>[1]

const SID = 'pi-session-1'
const chunk = (messageId: string, text: string) => ({
  sessionId: SID,
  update: { content: { type: 'text', text }, messageId, sessionUpdate: 'agent_message_chunk' },
})
const CAPTURED = [
  { relay: 'session', sessionId: SID },
  { relay: 'model', name: 'openrouter/kimi' },
  { relay: 'steered' },
  { sessionId: SID, update: { sessionUpdate: 'tool_call_update', toolCallId: 'c1', title: 'ls', kind: 'execute', status: 'in_progress' } },
  {
    sessionId: SID,
    update: {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c1',
      title: 'ls',
      kind: 'execute',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'a.txt' } }],
    },
  },
  chunk('msg_1', 'done'),
  { sessionId: SID, update: { sessionUpdate: 'usage_update', used: 3, size: 200_000 } },
  idle(SID, 'end_turn', { outputTokens: 4 }),
  { relay: 'done', stopReason: 'end_turn' },
]
const lines = (events: unknown[]) => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
const BANNER = 'pi v1.8.0\n---\n\n## Skills\n- write tests'

function arrange(
  on: TestOn,
  spawns: Spawn[],
  out: { stdout?: string; stderr?: string; code?: number } = { stdout: lines(CAPTURED) },
  o: { version?: string; second?: string; writes?: Write[]; effort?: AgentInfo['effort'] } = {},
) {
  const store = bottom(on, o.writes, ENV, o.version, o.effort)
  on('session.messages', () => ({ value: [] }))
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    const text = spawns.length === 1 ? out.stdout : (o.second ?? out.stdout)
    if (text) yield { stream: 'stdout' as const, text }
    if (out.stderr) yield { stream: 'stderr' as const, text: out.stderr }
    return { value: { code: out.code ?? 0, signal: null } }
  })
  return store
}

test('a prompt starting with @ reaches pi as the message, not as a file argument', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, undefined, { effort: 'high' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: openrouter/kimi\n@README.md summarise this' })
  await runTurn($)
  expect(spawns[0]?.argv.some((arg) => arg.startsWith('@'))).toBe(false)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi', thinking: 'high' })
  expect(spawns[0]?.input).toBe('@README.md summarise this')
})

test('the session registers an agent type only for a harness on PATH', async ($, on) => {
  const seen: unknown[] = []
  mock.env(on, { PATH: '/usr/bin:/opt/pi/bin' })
  on('fs.stat', (_, e) => {
    if (e.path !== '/opt/pi/bin/pi') throw new Error('ENOENT')
    return { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const tools: unknown[] = []
  on('agent.register', (_, e) => {
    seen.push(e.name)
    tools.push(...(e.tools ?? []))
    return { value: { agent: `pi:${e.name}` } }
  })
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  expect(seen).toEqual(['pi'])
  expect(tools).toEqual(['mcp__plugin_via_step__step', 'Agent', 'SendMessage'])
})

test('a read-only tool list sets VIA_PI_NA on the wrapper; a list with a writing tool does not', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: read,grep,find,ls\ngo' })
  await runTurn($)
  expectPiSpawn(spawns[0], ROOT, { tools: 'read,grep,find,ls' })
  expect(spawns[0]?.env?.VIA_PI_NA).toBe('1')
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'tools: read,bash\ngo' })
  await runTurn($, { ...STEP, turnId: 't2', messageCount: 2 })
  expectPiSpawn(spawns[1], ROOT, { tools: 'read,bash', session: SID })
  expect(spawns[1]?.env?.VIA_PI_NA).toBeUndefined()
})

test('no tools line and peer messages off sets no wrapper env', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.env?.PI_ACP_PI_COMMAND).toBeUndefined()
  expect(spawns[0]?.env?.VIA_PI_TOOLS).toBeUndefined()
  expect(spawns[0]?.env?.VIA_PI_NA).toBeUndefined()
  expect(spawns[0]?.env?.PI_SKIP_VERSION_CHECK).toBe('1')
  expect(spawns[0]?.env?.RELAY_DIALOGS).toBe('pi-ui-')
  expect(spawns[0]?.env?.RELAY_ASYNC_ASKS).toBeUndefined()
  expect(spawns[0]?.env?.RELAY_LOGIN).toBe('pi auth login <provider>')
})

test('pi has no agent modes: read-only, plan and dontAsk deny, bypassPermissions allows, every other mode asks', () => {
  expect(PI.command).toEqual(['pi-acp'])
  expect(PI.steer).toBe('steering')
  expect(PI.thinking).toBe('thought_level')
  expect(acpMode(PI, false, 'default')).toEqual({ policy: 'ask' })
  expect(acpMode(PI, false, 'acceptEdits')).toEqual({ policy: 'ask' })
  expect(acpMode(PI, false, 'auto')).toEqual({ policy: 'ask' })
  expect(acpMode(PI, false, 'bypassPermissions')).toEqual({ policy: 'allow' })
  expect(acpMode(PI, false, 'dontAsk')).toEqual({ policy: 'deny' })
  expect(acpMode(PI, false, 'plan')).toEqual({ policy: 'deny' })
  expect(acpMode(PI, true, 'bypassPermissions')).toEqual({ policy: 'deny' })
})

test('pi needs a current Node too, for the step server and the relay, and says so instead of running', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, undefined, { version: '20.19.0 undefined\n' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain(
    'via needs a Node that runs TypeScript by default, 22.18 or later (23.6 or later on Node 23), on PATH to run pi, not 20.19.0',
  )
})

test('the startup banner pi-acp sends before the prompt does not become the answer', async ($, on) => {
  const spawns: Spawn[] = []
  const events = [
    { relay: 'session', sessionId: SID },
    chunk('banner', BANNER),
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    chunk('msg_1', 'PONG'),
    idle(SID, 'end_turn', { outputTokens: 4 }),
  ]
  arrange(on, spawns, { stdout: lines(events) })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { chunks, result } = await runTurn($)
  expect(result.answer).toBe('PONG\n\n— answered by pi, openrouter/kimi')
  expect(chunks.some((c) => c.kind === 'text' && c.text.includes('Skills'))).toBe(false)
})

test('the session the relay reports is saved and resumed, without replaying its history into the answer', async ($, on) => {
  const spawns: Spawn[] = []
  const replayed = [
    { relay: 'session', sessionId: SID },
    chunk('banner', BANNER),
    chunk('msg_old', 'OLD ANSWER'),
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    chunk('msg_2', 'again done'),
    idle(SID, 'end_turn', { outputTokens: 4 }),
  ]
  const store = arrange(on, spawns, undefined, { second: lines(replayed) })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expect(store.record('a1')?.session).toBe(SID)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'and again' })
  const { chunks, result } = await runTurn($, { ...STEP, turnId: 't2', messageCount: 2 })
  expectPiSpawn(spawns[1], ROOT, { session: SID })
  expect(result.answer).toBe('again done\n\n— answered by pi, openrouter/kimi')
  expect(result.answer).not.toContain('OLD ANSWER')
  expect(chunks.some((c) => c.kind === 'text' && c.text.includes('Skills'))).toBe(false)
})

test('a pi record with no session starts a new pi session, whatever else it holds', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns)
  store.seed('a1', { report: 'an old answer' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.env?.RELAY_SESSION).toBeUndefined()
})

test('a new pi agent whose first turn fails before a session starts its second turn with no session to resume', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns)
  store.held.delete('agent:a1')
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await $.agent.spawn({
    tool_use_id: 'toolu_pi_spawn',
    subagentType: 'via:pi',
    prompt: 'go',
    description: '',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-tools: read bash\ngo' })
  await runTurn($)
  expect(spawns).toHaveLength(0)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'go' })
  await runTurn($, { ...STEP, turnId: 't2', messageCount: 2 })
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.env?.RELAY_SESSION).toBeUndefined()
})

test('a new pi agent passes no session on its first turn', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await runTurn($)
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.env?.RELAY_SESSION).toBeUndefined()
})

test("pi's command ends the step with a call to via's tool, and the turn ends with its answer", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result, calls } = await runTurn($)
  expect(calls).toEqual([{ result: 'a.txt' }])
  expect(result.answer).toBe('done\n\n— answered by pi, openrouter/kimi')
  expect(spawns).toHaveLength(1)
})

test("an edit's row shows its changed lines under its path", async ($, on) => {
  const spawns: Spawn[] = []
  const edited = {
    sessionId: SID,
    update: {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c2',
      title: 'Edit a.txt',
      kind: 'edit',
      status: 'completed',
      content: [
        {
          type: 'diff',
          changes: [{ operation: 'modify', path: 'a.txt', fileType: 'text' }],
          _meta: { 'via/v1Diff': { oldText: 'world', newText: 'there' } },
        },
      ],
    },
  }
  const events = [
    { relay: 'session', sessionId: SID },
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    {
      sessionId: SID,
      update: { sessionUpdate: 'tool_call_update', toolCallId: 'c2', title: 'Edit a.txt', kind: 'edit', status: 'in_progress' },
    },
    edited,
    chunk('msg_1', 'done'),
    idle(SID, 'end_turn', { outputTokens: 4 }),
  ]
  arrange(on, spawns, { stdout: lines(events) })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { calls, result } = await runTurn($)
  expect(calls).toEqual([{ result: 'a.txt\n- world\n+ there' }])
  expect(result.answer).toBe('done\n\n— answered by pi, openrouter/kimi')
})

test(
  'no tools line with peer messages on runs pi through the wrapper, which loads the peer extension',
  { options: { peerMessages: true } },
  async ($, on) => {
    const spawns: Spawn[] = []
    arrange(on, spawns)
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    await runTurn($)
    expectPiSpawn(spawns[0], ROOT, { peer: true })
    expect(spawns[0]?.env?.PI_ACP_PI_COMMAND).toBe(`${ROOT}/relay/pi-tools.sh`)
    expect(spawns[0]?.env?.VIA_PI_TOOLS).toBeUndefined()
  },
)

test('forgetting a pi agent has the pinned pi-acp delete its session', () => {
  expect(pi.forget.request({ root: ROOT, session: SID, installed: '/acp/index.js' })).toEqual({
    argv: ['node', `${ROOT}/relay/relay.mjs`, '--', 'node', '/acp/index.js'],
    env: { RELAY_DELETE: SID },
  })
})
