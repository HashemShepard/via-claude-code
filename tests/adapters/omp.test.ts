import type { AgentInfo } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import type { AgentRecord } from '../../hooks/agents/record'
import { omp } from '../../hooks/harness/adapters/omp'
import { child } from '../child'
import { agentInfo, agentStore, idle, pluginData, ROOT, runTurn, STEP } from '../helpers'

type TestOn = Parameters<TestBody>[1]
type Spawn = { argv: string[]; input: string | undefined; env?: Record<string, string> }

const SID = '01a29e43-ded1-773d-93c1-39c27081491b'
const update = (u: Record<string, unknown>) => ({ sessionId: SID, update: u })
const CAPTURED = [
  { relay: 'session', sessionId: SID, cwd: '/w' },
  { relay: 'model', name: 'openai/gpt-6-luna' },
  { relay: 'steered' },
  update({ content: { text: 'Fixed. ', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  update({ content: { text: 'Done.', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' }),
  idle(SID, 'end_turn', { inputTokens: 100, outputTokens: 10, totalTokens: 110 }),
  { relay: 'done', stopReason: 'end_turn' },
]
const STDOUT = `${CAPTURED.map((event) => JSON.stringify(event)).join('\n')}\n`

function arrange(
  on: TestOn,
  o: {
    record?: Partial<AgentRecord>
    effort?: AgentInfo['effort']
    taskStatus?: AgentInfo['taskStatus']
    source?: Partial<AgentRecord>
  } = {},
) {
  const spawns: Spawn[] = []
  mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  pluginData(on)
  on('agent.list', () => ({
    value: [
      agentInfo({
        id: 'a1',
        description: 'x',
        type: 'via:omp',
        ...(o.effort === undefined ? {} : { effort: o.effort }),
        ...(o.taskStatus === undefined ? {} : { taskStatus: o.taskStatus }),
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
  const records = agentStore(on, {
    a1: { harness: 'omp', mode: 'default', ...o.record },
    ...(o.source ? { a0: { harness: 'omp', ...o.source } } : {}),
  })
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    yield { stream: 'stdout' as const, text: STDOUT }
    return { value: { code: 0, signal: null } }
  })
  const send = async ($: Parameters<TestBody>[0], text: string) => {
    await $.turn.start({ turnId: 't1', agentId: 'a1', text })
    return (await runTurn($)).result.answer
  }
  return { spawns, records, send }
}

const RELAY = ['node', `${ROOT}/relay/relay.mjs`, '--']
const READ = ['omp', 'acp', '--approval-mode', 'always-ask', '--no-tools', '--tools', 'read,grep,glob']

for (const [mode, approval, policy] of [
  ['default', 'always-ask', 'ask'],
  ['auto', 'always-ask', 'ask'],
  ['acceptEdits', 'always-ask', 'ask'],
  ['dontAsk', 'always-ask', 'deny'],
  ['bypassPermissions', 'yolo', 'allow'],
] as const)
  test(`${mode} mode runs omp with --approval-mode ${approval}, and the relay's policy is ${policy}`, async ($, on) => {
    const { spawns, send } = arrange(on, { record: { mode } })
    expect(await send($, 'go')).toBe('Fixed. Done.\n\n— answered by omp, openai/gpt-6-luna')
    expect(spawns[0]?.argv).toEqual([...RELAY, 'omp', 'acp', '--approval-mode', approval])
    expect(spawns[0]?.env).toMatchObject({ RELAY_POLICY: policy, RELAY_STEER: 'steering' })
    expect(spawns[0]?.env?.RELAY_AGENT_MODE).toBeUndefined()
    expect(spawns[0]?.env?.RELAY_CONFIG).toBeUndefined()
  })

for (const [why, mode, text] of [
  ['tools: read in default mode', 'default', 'tools: read\nlook around'],
  ['tools: read in bypass mode', 'bypassPermissions', 'tools: read\nlook around'],
  ['plan mode', 'plan', 'look around'],
] as const)
  test(`${why} gives omp its reading tools alone, and denies what it asks`, async ($, on) => {
    const { spawns, send } = arrange(on, { record: { mode } })
    await send($, text)
    expect(spawns[0]?.argv).toEqual([...RELAY, ...READ])
    expect(spawns[0]?.env?.RELAY_POLICY).toBe('deny')
  })

test('a tools line other than read is refused, naming read, and nothing runs', async ($, on) => {
  const { spawns, send } = arrange(on)
  expect(await send($, 'tools: bash\ngo')).toContain('tools must be read, or left out; got "bash".')
  expect(spawns).toHaveLength(0)
})

test("a model line and the effort reach omp as its model and its 'thinking' option", async ($, on) => {
  const { spawns, send } = arrange(on, { effort: 'high' })
  await send($, 'model: anthropic/claude-opus-5-5\ngo')
  expect(spawns[0]?.env?.RELAY_MODEL).toBe('anthropic/claude-opus-5-5')
  expect(JSON.parse(spawns[0]?.env?.RELAY_CONFIG ?? '{}')).toEqual({ thinking: 'high' })
})

test('a config line is refused: omp offers no other model option', async ($, on) => {
  const { spawns, send } = arrange(on)
  expect(await send($, 'config: speed=fast\ngo')).toContain('omp takes no config options.')
  expect(spawns).toHaveLength(0)
})

test('the session is saved, and a follow-up loads it', async ($, on) => {
  const { spawns, records, send } = arrange(on)
  await send($, 'go')
  expect(records.record('a1')?.session).toBe(SID)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'go on' })
  await runTurn($, { ...STEP, turnId: 't2', messageCount: 2 })
  expect(spawns[1]?.env?.RELAY_SESSION).toBe(SID)
})

test("a fork starts from its source's session, and only in its source's folder: omp refuses one from another", async ($, on) => {
  const { spawns, send } = arrange(on, { source: { session: 'omp-source', folder: '/elsewhere' } })
  await send($, 'fork: a0\ngo')
  expect(spawns[0]?.env?.RELAY_FORK).toBe('omp-source')
  expect(spawns[0]?.env?.RELAY_FORK_FOLDER).toBe('/elsewhere')
})

test('open answers the omp --session command, and forget is refused: omp offers no delete', async ($, on) => {
  arrange(on, { record: { session: SID, cwd: '/w' }, taskStatus: 'completed' })
  const opened = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u1', action: 'open', agent: 'a1' } as never)
  expect(opened.result).toBe(`cd /w && omp --session ${SID}`)
  const forgot = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u2', action: 'forget', agent: 'a1' } as never)
  expect(forgot.result).toBe("omp offers via no way to delete its sessions, so via keeps this agent: its session stays in omp's history.")
})

test('the model list is the selectors `omp models --json` prints', () => {
  const listed = JSON.stringify({
    models: [
      { provider: 'openai', id: 'gpt-6-luna', selector: 'openai/gpt-6-luna' },
      { provider: 'openrouter', id: 'z/glm', selector: 'openrouter/z/glm' },
      { provider: 'broken' },
    ],
  })
  expect(omp.catalogue.argv).toEqual(['omp', 'models', '--json'])
  expect(omp.catalogue.ids(listed)).toEqual(['openai/gpt-6-luna', 'openrouter/z/glm'])
  expect(omp.catalogue.ids('not json')).toEqual([])
  const sized = [
    { selector: 'apple/on-device', contextWindow: 8192 },
    { selector: 'custom/unsized' },
    { selector: 'openai/gpt-6-luna', contextWindow: 400_000 },
  ]
  expect(omp.catalogue.ids(JSON.stringify({ models: sized }))).toEqual(['openai/gpt-6-luna', 'apple/on-device', 'custom/unsized'])
})

for (const [what, options, config] of [
  ["with peer messages on, omp runs via's own message tools without asking", { peerMessages: true }, `${ROOT}/relay/omp-peer.yml`],
  ['with peer messages off, omp gets no settings from via', {}, undefined],
] as const)
  test(what, { options }, async ($, on) => {
    const { spawns, send } = arrange(on)
    await send($, 'go')
    expect(spawns[0]?.env?.RELAY_PEER_CONFIG).toBe(config)
  })
