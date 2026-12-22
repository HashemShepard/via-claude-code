import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { AGENTS_SPEC } from '../hooks/agents/agents'
import { failureWhy } from '../hooks/agents/forget'
import type { AgentRecord } from '../hooks/agents/record'
import { HARNESSES } from '../hooks/harness/harnesses'
import { child } from './child'
import { agentInfo, agentStore, ENV, hang, lines, NODE, node, pinned, pluginData, ROOT, run, runTurn, type Spawn } from './helpers'

const TOOL = 'mcp__via__agents'
const MINUTE = 60_000
type Seeded = Partial<AgentRecord> & { harness: string }
type Ran = { argv: string[]; cwd?: string; env?: Record<string, string>; stdin?: string }
type TestOn = Parameters<TestBody>[1]
type TestDollar = Parameters<TestBody>[0]

function stored(on: TestOn, records: Record<string, Seeded>) {
  const store = agentStore(on, records)
  const seeds = Object.entries(records)
  on('agent.list', () => ({
    value: seeds.flatMap(([id, seed], index) =>
      store.held.has(`agent:${id}`)
        ? [
            agentInfo({
              id,
              description: seed.description ?? '',
              type: `via:${seed.harness}`,
              ...(seed.cwd ? { cwd: seed.cwd } : {}),
              startTime: index,
              taskStatus: 'completed',
            }),
          ]
        : [],
    ),
  }))
  return store
}

function processes(
  on: TestOn,
  answer: (argv: string[]) => { exitCode: number; stdout: string; stderr?: string } = () => ({ exitCode: 0, stdout: '' }),
) {
  const ran: Ran[] = []
  on('process.run', (_, e) => {
    if (e.argv[0] === 'node' && e.argv[1] === '-p') return { value: NODE }
    ran.push({ argv: [...e.argv], cwd: e.init?.cwd, env: e.init?.env, stdin: e.init?.stdin })
    return { value: { stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...answer([...e.argv]) } }
  })
  return ran
}

function dialog(on: TestOn, label: string | 'dismiss') {
  const asked: string[] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const questions = e.questions as { question: string }[]
    asked.push(...questions.map((q) => q.question))
    if (label === 'dismiss') return { deny: 'dismissed' }
    return { result: { questions, answers: { [questions[0]?.question ?? '']: label } } }
  })
  return asked
}

const call = async ($: TestDollar, input: Record<string, unknown>) => {
  const done = await $.tool.call({ tool: TOOL, tool_use_id: 'u1', ...input } as never)
  return { text: String(done.result), isError: 'isError' in done && done.isError === true }
}
const listed = async ($: TestDollar) => JSON.parse((await call($, { action: 'list' })).text) as Record<string, unknown>[]

const SERVICE_UP = (argv: string[]) => ({
  exitCode: 0,
  stdout: argv.join(' ') === 'opencode service status' ? 'http://127.0.0.1:4096\n' : '',
})

test("list shows via's agents newest first, each with the command that opens it in its harness, from the folder it ran in", async ($, on) => {
  mock.env(on, ENV)
  stored(on, {
    c1: { harness: 'codex', session: 'cs-1', cwd: '/work/my repo', description: 'fix the build' },
    n1: { harness: 'codex', nested: true, description: 'a subagent' },
    o1: { harness: 'opencode', session: 'ses_1', cwd: '/work/app', description: 'review' },
    p1: { harness: 'pi', cwd: '/work/app', description: 'docs' },
    g1: { harness: 'agy', session: 'conv-1', cwd: "/work/it's", description: 'plan' },
  })
  const ran = processes(on, SERVICE_UP)
  expect(await listed($)).toEqual([
    { agent: 'g1', harness: 'agy', title: 'plan', running: false, command: "cd '/work/it'\\''s' && agy --conversation conv-1" },
    { agent: 'p1', harness: 'pi', title: 'docs', running: false, why: 'it has no pi session yet.' },
    {
      agent: 'o1',
      harness: 'opencode',
      title: 'review',
      running: false,
      command: 'cd /work/app && opencode -s ses_1',
      note: expect.stringContaining('same opencode version as the running service'),
    },
    { agent: 'c1', harness: 'codex', title: 'fix the build', running: false, command: "cd '/work/my repo' && codex resume cs-1" },
  ])
  expect(ran).toEqual([{ argv: ['opencode', 'service', 'status'], cwd: '/home/u', env: undefined, stdin: undefined }])
})

test('an OpenCode session is not offered while no background service runs, which opening it would start', async ($, on) => {
  mock.env(on, ENV)
  stored(on, { o1: { harness: 'opencode', session: 'ses_1', cwd: '/w' }, o2: { harness: 'opencode', session: 'ses_2', cwd: '/w' } })
  const ran = processes(on, () => ({ exitCode: 0, stdout: 'stopped\n' }))
  const agents = await listed($)
  expect(agents.map((a) => a.command)).toEqual([undefined, undefined])
  expect(String(agents[0]?.why)).toContain('`opencode service start`')
  expect(ran).toHaveLength(1)
  const open = await call($, { action: 'open', agent: 'o1' })
  expect(open.isError).toBe(true)
  expect(open.text).toContain('anomalyco/opencode#51213')
})

test('open answers the command alone', async ($, on) => {
  mock.env(on, ENV)
  stored(on, { c1: { harness: 'codex', session: 'cs-1', cwd: '/w' }, c2: { harness: 'codex', session: 'cs-2' }, c3: { harness: 'codex' } })
  processes(on)
  expect(await call($, { action: 'open', agent: 'c1' })).toEqual({ text: 'cd /w && codex resume cs-1', isError: false })
  expect((await call($, { action: 'open', agent: 'c2' })).text).toBe('cd /repo && codex resume cs-2')
  expect(await call($, { action: 'open', agent: 'c3' })).toEqual({
    text: "c3 can't be opened now: it has no codex session yet.",
    isError: true,
  })
  expect((await call($, { action: 'open', agent: 'zz' })).text).toBe('via has no record of agent zz.')
})

test('a pi agent with no stored session is not offered for opening', async ($, on) => {
  mock.env(on, ENV)
  stored(on, { p2: { harness: 'pi', cwd: '/w' } })
  processes(on)
  expect(await call($, { action: 'open', agent: 'p2' })).toEqual({
    text: "p2 can't be opened now: it has no pi session yet.",
    isError: true,
  })
})

test('a running pi agent is listed as running, and is not offered for opening until its run ends', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const store = hang(on, spawns)
  store.seed('a1', { harness: 'pi', cwd: '/w', description: 'long job' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  expect(spawns).toHaveLength(1)
  const agents = await listed($)
  expect(agents[0]).toMatchObject({ agent: 'a1', running: true, why: expect.stringContaining('it is running') })
  const forgot = await call($, { action: 'forget', agent: 'a1' })
  expect(forgot).toEqual({ text: 'a1 is running: stop it, or wait for its answer, before forgetting it.', isError: true })
  await clock.advance(30 * 60 * 1000)
  await pending
})

test("forget, once the person says yes, has the relay delete the OpenCode session from home, then drops via's record", async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, {
    o1: { harness: 'opencode', session: 'ses_1', cwd: '/w', description: 'review' },
    c1: { harness: 'codex', session: 'cs-1', cwd: '/w' },
  })
  const asked = dialog(on, 'Forget it')
  const ran = processes(on, (argv) =>
    argv[1]?.endsWith('relay.mjs')
      ? { exitCode: 0, stdout: `${JSON.stringify({ relay: 'forgotten', sessionId: 'ses_1', how: 'deleted' })}\n` }
      : SERVICE_UP(argv),
  )
  const forgot = await call($, { action: 'forget', agent: 'o1' })
  expect(forgot).toEqual({ text: "Forgot o1: opencode session ses_1 deleted, and via's record removed.", isError: false })
  expect(asked).toEqual([
    'Forget the opencode agent "review" (o1)? This deletes its opencode session (ses_1) and via\'s record of it, so it can\'t be resumed.',
  ])
  expect(ran).toEqual([
    {
      argv: ['node', `${ROOT}/relay/relay.mjs`, '--', 'opencode', 'acp'],
      cwd: '/home/u',
      env: { RELAY_DELETE: 'ses_1' },
      stdin: '',
    },
  ])
  expect(store.held.get('agent:o1')).toEqual({ forgotten: true })
  expect(store.held.has('agent-ids')).toBe(false)
  expect((await listed($)).map((a) => a.agent)).toEqual(['c1'])
})

test('forget of a Codex agent says Codex deletes the session for good', async ($, on) => {
  mock.env(on, ENV)
  stored(on, { c1: { harness: 'codex', session: 'cs-1', cwd: '/w' } })
  dialog(on, 'Forget it')
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  const ran = processes(on, () => ({
    exitCode: 0,
    stdout: `${JSON.stringify({ relay: 'forgotten', sessionId: 'cs-1', how: 'deleted' })}\n`,
  }))
  const forgot = await call($, { action: 'forget', agent: 'c1' })
  expect(forgot.text).toBe(
    "Forgot c1: codex session cs-1 deleted (Codex deletes it for good, archive included.), and via's record removed.",
  )
  expect(ran[0]?.argv.slice(0, 4)).toEqual(['node', `${ROOT}/relay/relay.mjs`, '--', 'node'])
  expect(ran[0]?.env).toEqual({ RELAY_DELETE: 'cs-1', RELAY_ACP: '2', CODEX_PATH: 'codex' })
})

test('forget skips a relay line that is not a JSON object', async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, { c1: { harness: 'codex', session: 'cs-1', cwd: '/w' } })
  dialog(on, 'Forget it')
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  processes(on, () => ({
    exitCode: 0,
    stdout: `null\n${JSON.stringify({ relay: 'forgotten', sessionId: 'cs-1', how: 'deleted' })}\n`,
  }))
  const forgot = await call($, { action: 'forget', agent: 'c1' })
  expect(forgot).toEqual({
    text: "Forgot c1: codex session cs-1 deleted (Codex deletes it for good, archive included.), and via's record removed.",
    isError: false,
  })
  expect(store.held.get('agent:c1')).toEqual({ forgotten: true })
})

test("forget keeps via's record when the relay names an outcome via doesn't know", async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, { c1: { harness: 'codex', session: 'cs-1', cwd: '/w' } })
  dialog(on, 'Forget it')
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  processes(on, () => ({
    exitCode: 0,
    stdout: `${JSON.stringify({ relay: 'forgotten', sessionId: 'cs-1', how: 'shredded' })}\n`,
  }))
  const forgot = await call($, { action: 'forget', agent: 'c1' })
  expect(forgot).toEqual({
    text: 'Not forgotten: codex did not delete session cs-1: the relay said {"relay":"forgotten","sessionId":"cs-1","how":"shredded"}. via kept its record.',
    isError: true,
  })
  expect(store.record('c1')).toBeDefined()
})

test("forget keeps via's record when the relay says it forgot another session", async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, { c1: { harness: 'codex', session: 'cs-1', cwd: '/w' } })
  dialog(on, 'Forget it')
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  processes(on, () => ({
    exitCode: 0,
    stdout: `${JSON.stringify({ relay: 'forgotten', sessionId: 'cs-2', how: 'deleted' })}\n`,
  }))
  const forgot = await call($, { action: 'forget', agent: 'c1' })
  expect(forgot).toEqual({
    text: 'Not forgotten: codex did not delete session cs-1: the relay said {"relay":"forgotten","sessionId":"cs-2","how":"deleted"}. via kept its record.',
    isError: true,
  })
  expect(store.record('c1')).toBeDefined()
})

test('forget does nothing when the person keeps the agent, or nobody answers', async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, { o1: { harness: 'opencode', session: 'ses_1', cwd: '/w' } })
  const ran = processes(on)
  dialog(on, 'Keep it')
  expect(await call($, { action: 'forget', agent: 'o1' })).toEqual({ text: 'Not forgotten: the person chose "Keep it".', isError: false })
  expect(ran).toEqual([])
  expect(store.record('o1')).toBeDefined()
})

test('a dismissed forget dialog deletes nothing', async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, { o1: { harness: 'opencode', session: 'ses_1', cwd: '/w' } })
  const ran = processes(on)
  dialog(on, 'dismiss')
  const forgot = await call($, { action: 'forget', agent: 'o1' })
  expect(forgot.isError).toBe(true)
  expect(forgot.text).toContain('Not forgotten: nobody answered')
  expect(ran).toEqual([])
  expect(store.record('o1')).toBeDefined()
})

test('forget is refused, with no dialog, for a harness that offers no delete', async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, {
    g1: { harness: 'agy', session: 'conv-1' },
    m1: { harness: 'mcode', session: 'mvs_1' },
  })
  const asked = dialog(on, 'Forget it')
  const ran = processes(on)
  for (const [agent, harness] of [
    ['g1', 'agy'],
    ['m1', 'mcode'],
  ]) {
    const forgot = await call($, { action: 'forget', agent })
    expect(forgot).toEqual({
      text: `${harness} offers via no way to delete its sessions, so via keeps this agent: its session stays in ${harness}'s history.`,
      isError: true,
    })
  }
  expect(asked).toEqual([])
  expect(ran).toEqual([])
  expect(store.record('g1')).toBeDefined()
})

test('a delete the harness refuses keeps the record, and says why', async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, { o1: { harness: 'opencode', session: 'ses_1', cwd: '/w' } })
  dialog(on, 'Forget it')
  processes(on, () => ({
    exitCode: 1,
    stdout: `${JSON.stringify({ relay: 'error', message: 'the agent offers no way to delete or archive a session' })}\n`,
  }))
  const forgot = await call($, { action: 'forget', agent: 'o1' })
  expect(forgot).toEqual({
    text: 'Not forgotten: opencode did not delete session ses_1: the agent offers no way to delete or archive a session. via kept its record.',
    isError: true,
  })
  expect(store.record('o1')).toBeDefined()
})

test("a spawn records the session's folder, which a resume keeps", async ($, on) => {
  mock.env(on, ENV)
  const store = agentStore(on)
  let cwd = '/work/first'
  on('session.cwd', () => ({ value: cwd }))
  on('agent.spawn', () => ({ model: 'gpt', agentId: 'c1' }))
  const spawn = { tool_use_id: 'toolu_1', subagentType: 'via:codex', prompt: 'go', description: 'd' }
  const engine = { provider: { plugin: 'engine', tier: 'core' }, parentModel: 'haiku', background: true, fork: false } as const
  await $.agent.spawn({ ...spawn, ...engine })
  expect(store.record('c1')?.cwd).toBe('/work/first')
  cwd = '/work/second'
  await $.agent.spawn({ ...spawn, ...engine, resume: { agentId: 'c1' } })
  expect(store.record('c1')?.cwd).toBe('/work/first')
})

const FILE = { kind: 'file', size: 1, mtimeMs: 0, isLink: false } as const
const CLAUDE_LOCK = JSON.stringify({ packages: { 'node_modules/@agentclientprotocol/claude-agent-acp': { version: '0.118.1' } } })
const CODEX_LOCK = JSON.stringify({ packages: { 'node_modules/@agentclientprotocol/codex-acp': { version: '9.4.2' } } })
const CODEX_POOLS = [
  {
    poolId: 'codex',
    state: 'available',
    meters: [
      { meterId: 'primary', label: '5h limit', usedPercent: 0, window: 'PT5H', resetsAt: '2026-12-17T03:59:02.000Z' },
      { meterId: 'secondary', label: 'Weekly limit', usedPercent: 22, window: 'P7D', resetsAt: '2026-12-19T03:59:58.000Z' },
    ],
  },
  {
    poolId: 'credits',
    label: 'Credits',
    state: 'exhausted',
    meters: [{ meterId: 'balance', remaining: 0, unit: 'credits', status: 'exceeded' }],
  },
]
const CLAUDE_POOLS = [
  {
    poolId: 'plan',
    label: 'Plan usage',
    state: 'available',
    meters: [{ meterId: 'seven_day', label: 'Weekly limit', usedPercent: 52.3, window: 'P7D', resetsAt: '2026-12-17T01:00:01.000Z' }],
  },
]
const AGY_USAGE = JSON.stringify({
  conversation_id: '',
  status: 'SUCCESS',
  response: 'Gemini Models\tWeekly Limit Remaining\t19%\t2026-12-17T19:59:05Z\n',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          description: 'Models within this group: Gemini 4 Hydrogen',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 0.18906639516353607,
              reset_time: '2026-12-17T19:59:05Z',
            },
          ],
        },
      ],
    },
  },
})
const AGY_POOLS = [
  {
    poolId: 'Gemini Models',
    label: 'Gemini Models',
    description: 'Models within this group: Gemini 4 Hydrogen',
    meters: [{ meterId: 'gemini-weekly', label: 'weekly limit', usedPercent: 81.1, window: 'P7D', resetsAt: '2026-12-17T19:59:05Z' }],
  },
]
const quotaLine = (pools: unknown) => `${JSON.stringify({ relay: 'quota', pools })}\n`

function installed(on: TestOn, bins: readonly string[]) {
  mock.env(on, { ...ENV, PATH: '/bin' })
  on('fs.stat', (_, e) => {
    if (e.path.startsWith('/bin/') && !bins.includes(e.path.slice(5))) throw new Error('ENOENT')
    return { value: FILE }
  })
  on('fs.read', (_, e) => ({ value: e.path.endsWith('/relay/claude-agent-acp/package-lock.json') ? CLAUDE_LOCK : CODEX_LOCK }))
  pluginData(on)
}

test('usage asks each installed harness for what is left of its plan: Codex and claude through the relay, agy through its own CLI', async ($, on) => {
  installed(on, ['codex', 'agy', 'opencode', 'claude'])
  const ran = processes(on, (argv) => {
    if (argv.join(' ') === 'agy usage --json') return { exitCode: 0, stdout: AGY_USAGE }
    return { exitCode: 0, stdout: quotaLine(argv.some((word) => word.includes('claude-agent-acp')) ? CLAUDE_POOLS : CODEX_POOLS) }
  })
  const usage = await call($, { action: 'usage' })
  expect(usage.isError).toBe(false)
  expect(JSON.parse(usage.text)).toEqual([
    { harness: 'codex', pools: CODEX_POOLS },
    { harness: 'agy', pools: AGY_POOLS },
    { harness: 'opencode', why: 'opencode reports no usage to via.' },
    { harness: 'claude', pools: CLAUDE_POOLS },
  ])
  const asked = (word: string) => ran.find((r) => r.argv.some((arg) => arg.includes(word)))
  expect(ran.length).toBe(3)
  expect([asked('codex-acp'), asked('agy'), asked('claude-agent-acp')]).toEqual([
    {
      argv: ['node', `${ROOT}/relay/relay.mjs`, '--', 'node', expect.stringContaining('/acp/codex-acp-9.4.2/')],
      cwd: '/home/u',
      env: { RELAY_QUOTA: '1', RELAY_ACP: '2', CODEX_PATH: 'codex' },
      stdin: '',
    },
    { argv: ['agy', 'usage', '--json'], cwd: '/home/u', env: {}, stdin: '' },
    {
      argv: ['node', `${ROOT}/relay/relay.mjs`, '--', 'node', expect.stringContaining('/acp/claude-agent-acp-0.118.1/')],
      cwd: '/home/u',
      env: {
        RELAY_QUOTA: 'session',
        RELAY_ACP: '2',
        RELAY_SESSION_META: expect.stringContaining('remoteControlAtStartup'),
        CLAUDE_CODE_EXECUTABLE: 'claude',
      },
      stdin: '',
    },
  ])
})

test('usage of one harness asks that harness alone, and says why when it gave no usage', async ($, on) => {
  installed(on, ['codex', 'agy', 'claude'])
  const ran = processes(on, (argv) => {
    if (argv[0] === 'agy')
      return {
        exitCode: 0,
        stdout: '{"command":{"data":{"groups":[{"name":"Gemini Models","buckets":[{"id":"w","remaining_fraction":null}]}]}}}',
      }
    if (argv.some((word) => word.includes('claude-agent-acp'))) return { exitCode: 0, stdout: quotaLine([]) }
    return { exitCode: 1, stdout: `${JSON.stringify({ relay: 'error', message: 'the agent is not signed in' })}\n` }
  })
  for (const [harness, why] of [
    ['codex', 'codex did not report its usage: the agent is not signed in.'],
    ['agy', 'agy did not report its usage: via could not read what it printed.'],
    ['claude', 'claude reported no usage data.'],
  ] as const) {
    const before = ran.length
    expect(JSON.parse((await call($, { action: 'usage', harness })).text)).toEqual([{ harness, why }])
    expect(ran.length - before).toBe(1)
  }
})

test('usage refuses a harness via does not drive or that is not installed, by name', async ($, on) => {
  installed(on, ['codex'])
  processes(on)
  expect(await call($, { action: 'usage', harness: 'cursor' })).toEqual({
    text: 'via drives no harness named cursor: pi, codex, agy, opencode, muse, mcode, claude or vibe.',
    isError: true,
  })
  expect(await call($, { action: 'usage', harness: 'agy' })).toEqual({
    text: 'agy is not installed: via found no agy on PATH.',
    isError: true,
  })
})

test('the tool is registered at session start, behind ToolSearch', async ($, on) => {
  mock.env(on, { PATH: '', HOME: '/home/u' })
  on('session.model', () => ({ value: 'claude-haiku-5-5' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const registered: { name: string; isDeferred?: unknown; description: string }[] = []
  on('tool.register', (_, e) => {
    registered.push({ name: e.name, isDeferred: e.isDeferred, description: e.description })
    return { value: { tool: `mcp__via__${e.name}` } }
  })
  await $.session.start({ cwd: '/', surface: null, isInteractive: true })
  expect(registered).toEqual([{ name: 'agents', isDeferred: true, description: expect.stringContaining('- forget (agent)') }])
  expect(registered[0]?.description).toContain('- list: the running and recent agents in this session')
  expect(registered[0]?.description).toContain('An earlier agent is opened or forgotten by its id.')
})

test("an agent another Claude Code session is running shows as running, and can't be opened mid-run or forgotten", async ($, on) => {
  mock.clock(on)
  mock.env(on, ENV)
  stored(on, {
    o1: { harness: 'opencode', session: 'ses_1', cwd: '/w', runningUntil: MINUTE },
    c1: { harness: 'codex', session: 'cs-1', cwd: '/w', runningUntil: MINUTE },
  })
  const asked = dialog(on, 'Forget it')
  const ran = processes(on, SERVICE_UP)
  const agents = await listed($)
  expect(agents.map((a) => [a.agent, a.running, a.command ?? a.why])).toEqual([
    ['c1', true, 'cd /w && codex resume cs-1'],
    ['o1', true, expect.stringContaining('it is running')],
  ])
  expect(await call($, { action: 'open', agent: 'o1' })).toEqual({
    text: "o1 can't be opened now: it is running: open it once its run ends, as a second opencode on a session that is being written is unsafe.",
    isError: true,
  })
  expect(await call($, { action: 'forget', agent: 'c1' })).toEqual({
    text: 'c1 is running: stop it, or wait for its answer, before forgetting it.',
    isError: true,
  })
  expect(asked).toEqual([])
  expect(ran.filter((r) => r.argv[1]?.endsWith('relay.mjs'))).toEqual([])
})

test('a pi run marks its record while it runs, and clears the mark when it ends', { options: { timeoutMinutes: 1 } }, async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const store = hang(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = runTurn($)
  await clock.settle()
  expect(store.record('a1')?.runningUntil).toBe(2 * MINUTE)
  await clock.advance(MINUTE)
  await pending
  expect(store.record('a1')?.runningUntil).toBeUndefined()
})

test('forget deletes the session the store holds now, which another session may have set since this one last read it', async ($, on) => {
  mock.env(on, ENV)
  const store = stored(on, { o1: { harness: 'opencode', cwd: '/w' } })
  const asked = dialog(on, 'Forget it')
  const ran = processes(on, (argv) =>
    argv[1]?.endsWith('relay.mjs')
      ? { exitCode: 0, stdout: `${JSON.stringify({ relay: 'forgotten', sessionId: 'ses_new', how: 'deleted' })}\n` }
      : SERVICE_UP(argv),
  )
  expect((await listed($))[0]?.why).toBe('it has no opencode session yet.')
  store.seed('o1', { harness: 'opencode', session: 'ses_new' })
  expect((await call($, { action: 'forget', agent: 'o1' })).text).toBe(
    "Forgot o1: opencode session ses_new deleted, and via's record removed.",
  )
  expect(asked[0]).toContain('(ses_new)')
  expect(ran.find((r) => r.argv[1]?.endsWith('relay.mjs'))?.env).toEqual({ RELAY_DELETE: 'ses_new' })
})

test("usage and forget say the harness's own last words when it dies, not only the relay's line about it", async ($, on) => {
  mock.env(on, ENV)
  stored(on, { o1: { harness: 'opencode', session: 'ses_1' } })
  dialog(on, 'Forget it')
  processes(on, (argv) =>
    argv[1]?.endsWith('relay.mjs')
      ? { exitCode: 3, stdout: '', stderr: 'unknown command acp\nacp relay: the harness exited with 3\n' }
      : SERVICE_UP(argv),
  )
  expect((await call($, { action: 'forget', agent: 'o1' })).text).toContain('unknown command acp')
  expect(failureWhy([], { exitCode: 3, stdout: '', stderr: 'acp relay: the harness exited with 3\n' })).toBe(
    'acp relay: the harness exited with 3',
  )
})

test('forget deletes nothing when the session changes, or a run starts, while the person is asked', async ($, on) => {
  mock.clock(on)
  mock.env(on, ENV)
  const store = stored(on, {
    o1: { harness: 'opencode', session: 'ses_1', cwd: '/w' },
    o2: { harness: 'opencode', session: 'ses_2', cwd: '/w' },
  })
  const ran = processes(on)
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const questions = e.questions as { question: string }[]
    const question = questions[0]?.question ?? ''
    if (question.includes('(o1)')) store.seed('o1', { session: 'ses_9' })
    else store.seed('o2', { runningUntil: MINUTE })
    return { result: { questions, answers: { [question]: 'Forget it' } } }
  })
  expect(await call($, { action: 'forget', agent: 'o1' })).toEqual({
    text: "Not forgotten: o1's session changed while you were asked. Ask again.",
    isError: true,
  })
  expect(await call($, { action: 'forget', agent: 'o2' })).toEqual({
    text: 'o2 is running: stop it, or wait for its answer, before forgetting it.',
    isError: true,
  })
  expect(ran).toEqual([])
  expect(store.record('o1')).toBeDefined()
  expect(store.record('o2')).toBeDefined()
})

test(
  "a pi agent's mark is held by its own timeoutMinutes, and an interrupt's run holds it again from then",
  { options: { timeoutMinutes: 2 } },
  async ($, on) => {
    const clock = mock.clock(on)
    mock.env(on, ENV)
    const store = agentStore(on, { a1: { harness: 'pi' } })
    on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'x', type: 'via:pi' })] }))
    on('turn.start', (_, e) => ({ turnId: e.turnId }))
    on('turn.complete', (_, e, next) => next(e))
    on('session.messages', () => ({ value: [] }))
    node(on)
    let interrupted!: () => void
    const asked = new Promise<void>((resolve) => {
      interrupted = resolve
    })
    const marks: (number | undefined)[] = []
    let spawned = 0
    const onLine = (line: string) => line.includes('"interrupt"') && interrupted()
    child(
      on,
      async function* () {
        spawned += 1
        marks.push(store.record('a1')?.runningUntil)
        if (spawned === 1) {
          const opening = [{ relay: 'session', sessionId: 'pi-a1' }, { relay: 'model', name: 'openrouter/kimi' }, { relay: 'steered' }]
          yield { stream: 'stdout' as const, text: `${opening.map((event) => JSON.stringify(event)).join('\n')}\n` }
          await asked
          return { value: { code: 0, signal: null } }
        }
        yield { stream: 'stdout' as const, text: lines }
        return { value: { code: 0, signal: null } }
      },
      { onLine },
    )
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const pending = run($)
    await clock.settle()
    await clock.advance(MINUTE)
    await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'interrupt: now do C', tool_use_id: 'i' })
    await pending
    expect(marks).toEqual([3 * MINUTE, 4 * MINUTE])
    expect(store.record('a1')?.runningUntil).toBeUndefined()
  },
)

test("list shows this session's via agents and none the store alone holds", async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, {
    x9: { harness: 'codex', session: 'xs-1', cwd: '/w', description: 'old' },
    c1: { harness: 'codex', session: 'cs-1', cwd: '/w', description: 'fresh' },
  })
  on('agent.list', () => ({
    value: [agentInfo({ id: 'c1', description: 'fresh', type: 'via:codex', cwd: '/w', startTime: 1, taskStatus: 'completed' })],
  }))
  processes(on)
  expect((await listed($)).map((a) => a.agent)).toEqual(['c1'])
})

test('the folder in the open command is the folder via recorded, falling back to Claude Code', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, {
    c1: { harness: 'codex', session: 'cs-1', cwd: '/w', description: 'fresh' },
    c2: { harness: 'codex', session: 'cs-2', description: 'other' },
  })
  on('agent.list', () => ({
    value: [
      agentInfo({ id: 'c1', description: 'fresh', type: 'via:codex', cwd: '/wt/a', startTime: 1, taskStatus: 'completed' }),
      agentInfo({ id: 'c2', description: 'other', type: 'via:codex', cwd: '/wt/b', startTime: 2, taskStatus: 'completed' }),
    ],
  }))
  processes(on)
  expect((await listed($)).map((a) => a.command)).toEqual(['cd /wt/b && codex resume cs-2', 'cd /w && codex resume cs-1'])
  expect(await call($, { action: 'open', agent: 'c1' })).toEqual({ text: 'cd /w && codex resume cs-1', isError: false })
  expect(await call($, { action: 'open', agent: 'c2' })).toEqual({ text: 'cd /wt/b && codex resume cs-2', isError: false })
})

test('open and forget read the stored record by id, and refuse an id via has no record of', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, { o9: { harness: 'opencode', session: 'ses_9', cwd: '/w', description: 'old' } })
  on('agent.list', () => ({ value: [] }))
  const asked = dialog(on, 'Forget it')
  const ran = processes(on, (argv) =>
    argv[1]?.endsWith('relay.mjs')
      ? { exitCode: 0, stdout: `${JSON.stringify({ relay: 'forgotten', sessionId: 'ses_9', how: 'deleted' })}\n` }
      : SERVICE_UP(argv),
  )
  expect(await call($, { action: 'open', agent: 'zz' })).toEqual({ text: 'via has no record of agent zz.', isError: true })
  expect(await call($, { action: 'forget', agent: 'zz' })).toEqual({ text: 'via has no record of agent zz.', isError: true })
  expect(asked).toEqual([])
  expect(ran.filter((r) => r.argv[1]?.endsWith('relay.mjs'))).toEqual([])
  expect((await call($, { action: 'open', agent: 'o9' })).text).toContain('opencode -s ses_9')
  expect((await call($, { action: 'forget', agent: 'o9' })).text).toBe(
    "Forgot o9: opencode session ses_9 deleted, and via's record removed.",
  )
})

test("an agent Claude Code lists under another type is still via's when the store names its harness", async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, { p1: { harness: 'pi', session: 's1', cwd: '/w', description: 'docs' } })
  on('agent.list', () => ({
    value: [agentInfo({ id: 'p1', description: 'docs', type: 'general-purpose', cwd: '/w', startTime: 1, taskStatus: 'completed' })],
  }))
  processes(on)
  expect(await listed($)).toEqual([{ agent: 'p1', harness: 'pi', title: 'docs', running: false, command: 'cd /w && pi --session s1' }])
})

test('a rebuilt record has no session to offer or forget', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, { p1: { harness: 'pi', rebuilt: true, cwd: '/w', description: 'docs' } })
  on('agent.list', () => ({
    value: [agentInfo({ id: 'p1', description: 'docs', type: 'via:pi', cwd: '/w', startTime: 1, taskStatus: 'completed' })],
  }))
  const asked = dialog(on, 'Forget it')
  const ran = processes(on)
  expect(await listed($)).toEqual([{ agent: 'p1', harness: 'pi', title: 'docs', running: false, why: 'it has no pi session yet.' }])
  expect(await call($, { action: 'open', agent: 'p1' })).toEqual({
    text: "p1 can't be opened now: it has no pi session yet.",
    isError: true,
  })
  expect(await call($, { action: 'forget', agent: 'p1' })).toEqual({
    text: "via has no record of p1's pi session, so it can't forget it: delete it in pi itself.",
    isError: true,
  })
  expect(asked).toEqual([])
  expect(ran).toEqual([])
})

test('forget of a via agent with no record is refused, with no dialog and nothing forgotten', async ($, on) => {
  mock.env(on, ENV)
  const store = agentStore(on)
  on('agent.list', () => ({
    value: [agentInfo({ id: 'c1', description: 'fresh', type: 'via:codex', cwd: '/w', startTime: 1, taskStatus: 'completed' })],
  }))
  const asked = dialog(on, 'Forget it')
  const ran = processes(on)
  expect(await call($, { action: 'forget', agent: 'c1' })).toEqual({
    text: "via has no record of c1's codex session, so it can't forget it: delete it in codex itself.",
    isError: true,
  })
  expect(asked).toEqual([])
  expect(ran).toEqual([])
  expect(store.held.has('agent:c1')).toBe(false)
})

test('an empty list says an earlier agent can still be opened or forgotten by id', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, { o9: { harness: 'opencode', session: 'ses_9', cwd: '/w' } })
  on('agent.list', () => ({ value: [] }))
  processes(on)
  expect((await call($, { action: 'list' })).text).toBe(
    "via has no running or recent agents in this session. open and forget still take an earlier agent's id.",
  )
})

test('a forgotten agent Claude Code still lists is not listed, and open says it was forgotten', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, {
    o1: { harness: 'opencode', session: 'ses_1', cwd: '/w', description: 'review' },
    c1: { harness: 'codex', session: 'cs-1', cwd: '/w', description: 'fresh' },
  })
  on('agent.list', () => ({
    value: [
      agentInfo({ id: 'o1', description: 'review', type: 'via:opencode', cwd: '/w', startTime: 2, taskStatus: 'completed' }),
      agentInfo({ id: 'c1', description: 'fresh', type: 'via:codex', cwd: '/w', startTime: 1, taskStatus: 'completed' }),
    ],
  }))
  const asked = dialog(on, 'Forget it')
  const ran = processes(on, (argv) =>
    argv[1]?.endsWith('relay.mjs')
      ? { exitCode: 0, stdout: `${JSON.stringify({ relay: 'forgotten', sessionId: 'ses_1', how: 'deleted' })}\n` }
      : SERVICE_UP(argv),
  )
  expect((await call($, { action: 'forget', agent: 'o1' })).text).toBe(
    "Forgot o1: opencode session ses_1 deleted, and via's record removed.",
  )
  expect((await listed($)).map((a) => a.agent)).toEqual(['c1'])
  expect(await call($, { action: 'open', agent: 'o1' })).toEqual({ text: 'o1 was already forgotten.', isError: false })
  expect(await call($, { action: 'forget', agent: 'o1' })).toEqual({ text: 'o1 was already forgotten.', isError: false })
  expect(asked).toHaveLength(1)
  expect(ran.filter((r) => r.argv[1]?.endsWith('relay.mjs'))).toHaveLength(1)
})

test('a record decides nested alone, and parentId only fills in where there is no record', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, {
    c1: { harness: 'codex', session: 'cs-1', cwd: '/w', description: 'parent' },
    c2: { harness: 'codex', session: 'cs-2', cwd: '/w', description: 'child' },
  })
  on('agent.list', () => ({
    value: [
      agentInfo({ id: 'c1', description: 'parent', type: 'via:codex', cwd: '/w', startTime: 1, taskStatus: 'completed' }),
      agentInfo({ id: 'c2', description: 'child', type: 'via:codex', cwd: '/w', startTime: 2, parentId: 'c1', taskStatus: 'completed' }),
      agentInfo({ id: 'n1', description: 'nested', type: 'via:codex', cwd: '/w', startTime: 3, parentId: 'c1', taskStatus: 'completed' }),
    ],
  }))
  processes(on)
  expect((await listed($)).map((a) => a.agent)).toEqual(['c2', 'c1'])
  expect(await call($, { action: 'open', agent: 'c2' })).toEqual({ text: 'cd /w && codex resume cs-2', isError: false })
  expect(await call($, { action: 'open', agent: 'n1' })).toEqual({
    text: "n1 can't be opened now: a subagent of a codex run: open its parent instead.",
    isError: true,
  })
})

test('a rebuilt record with a session set in this process uses that session', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, { p1: { harness: 'pi', rebuilt: true, session: 's1', cwd: '/w', description: 'docs' } })
  on('agent.list', () => ({
    value: [agentInfo({ id: 'p1', description: 'docs', type: 'via:pi', cwd: '/w', startTime: 1, taskStatus: 'completed' })],
  }))
  processes(on)
  expect(await listed($)).toEqual([{ agent: 'p1', harness: 'pi', title: 'docs', running: false, command: 'cd /w && pi --session s1' }])
  expect(await call($, { action: 'open', agent: 'p1' })).toEqual({ text: 'cd /w && pi --session s1', isError: false })
})

test('an agent Claude Code says is running counts as running here, with no job of ours', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, { p1: { harness: 'pi', session: 's1', cwd: '/w', description: 'docs' } })
  on('agent.list', () => ({
    value: [agentInfo({ id: 'p1', description: 'docs', type: 'via:pi', cwd: '/w', startTime: 1, taskStatus: 'running' })],
  }))
  const asked = dialog(on, 'Forget it')
  processes(on)
  expect(await listed($)).toEqual([
    { agent: 'p1', harness: 'pi', title: 'docs', running: true, why: expect.stringContaining('it is running') },
  ])
  expect(await call($, { action: 'open', agent: 'p1' })).toEqual({
    text: "p1 can't be opened now: it is running: open it once its run ends, as a second pi on a session that is being written is unsafe.",
    isError: true,
  })
  expect(await call($, { action: 'forget', agent: 'p1' })).toEqual({
    text: 'p1 is running: stop it, or wait for its answer, before forgetting it.',
    isError: true,
  })
  expect(asked).toEqual([])
})

test('an agent Claude Code holds paused or pending counts as running too, so it is never opened or forgotten mid-run', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, { p1: { harness: 'pi', session: 's1', cwd: '/w', description: 'docs' } })
  on('agent.list', () => ({
    value: [agentInfo({ id: 'p1', description: 'docs', type: 'via:pi', cwd: '/w', startTime: 1, taskStatus: 'paused' })],
  }))
  const asked = dialog(on, 'Forget it')
  processes(on)
  expect(await listed($)).toEqual([
    { agent: 'p1', harness: 'pi', title: 'docs', running: true, why: expect.stringContaining('it is running') },
  ])
  expect(await call($, { action: 'open', agent: 'p1' })).toEqual({
    text: "p1 can't be opened now: it is running: open it once its run ends, as a second pi on a session that is being written is unsafe.",
    isError: true,
  })
  expect(await call($, { action: 'forget', agent: 'p1' })).toEqual({
    text: 'p1 is running: stop it, or wait for its answer, before forgetting it.',
    isError: true,
  })
  expect(asked).toEqual([])
})

test('open with no folder known says to run it in the folder the agent worked in', async ($, on) => {
  mock.env(on, ENV)
  agentStore(on, {
    c1: { harness: 'codex', session: 'cs-1', description: 'fresh' },
    c2: { harness: 'codex', session: 'cs-2', description: 'other' },
  })
  on('agent.list', () => ({
    value: [agentInfo({ id: 'c1', description: 'fresh', type: 'via:codex', cwd: '', startTime: 1, taskStatus: 'completed' })],
  }))
  processes(on)
  const note = 'Run it in the folder the agent worked in: via did not record it.'
  expect(await listed($)).toEqual([{ agent: 'c1', harness: 'codex', title: 'fresh', running: false, command: 'codex resume cs-1', note }])
  expect((await call($, { action: 'open', agent: 'c1' })).text).toBe(`codex resume cs-1\n\n${note}`)
  expect((await call($, { action: 'open', agent: 'c2' })).text).toBe(`codex resume cs-2\n\n${note}`)
})

test('forget is refused when Claude Code says the agent started running while the person was asked', async ($, on) => {
  mock.env(on, ENV)
  const store = agentStore(on, { c1: { harness: 'codex', session: 'cs-1', cwd: '/w', description: 'fresh' } })
  let status: 'completed' | 'running' = 'completed'
  on('agent.list', () => ({
    value: [agentInfo({ id: 'c1', description: 'fresh', type: 'via:codex', cwd: '/w', startTime: 1, taskStatus: status })],
  }))
  const ran = processes(on)
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const questions = e.questions as { question: string }[]
    status = 'running'
    return { result: { questions, answers: { [questions[0]?.question ?? '']: 'Forget it' } } }
  })
  expect(await call($, { action: 'forget', agent: 'c1' })).toEqual({
    text: 'c1 is running: stop it, or wait for its answer, before forgetting it.',
    isError: true,
  })
  expect(ran).toEqual([])
  expect(store.record('c1')).toBeDefined()
})

test("the agents tool names every harness via has, and says which report usage, from the harnesses' own specs", () => {
  const [about, , , , usage] = AGENTS_SPEC.description.split('\n')
  for (const harness of HARNESSES) expect(about).toContain(harness.name)
  const reporting = (HARNESSES as readonly { name: string; usage?: unknown }[])
    .filter((harness) => harness.usage !== undefined)
    .map((harness) => harness.name)
  expect(usage).toContain(`${reporting.slice(0, -1).join(', ')} and ${reporting.at(-1)} report it`)
})

const ENGINE = { provider: { plugin: 'engine', tier: 'core' }, parentModel: 'haiku', background: false, fork: false } as const

function spawning(on: TestOn) {
  const clock = mock.clock(on)
  const at = { session: 'cc-1', id: 'c1' }
  on('session.id', () => ({ value: at.session }))
  on('session.cwd', () => ({ value: '/w' }))
  on('agent.spawn', () => ({ model: 'gpt', agentId: at.id }))
  const spawn = async ($: TestDollar, id: string, more: { resume?: { agentId: string } } = {}) => {
    at.id = id
    await $.agent.spawn({
      ...ENGINE,
      tool_use_id: `toolu_${id}`,
      subagentType: 'via:codex',
      prompt: 'go',
      description: `task ${id}`,
      ...more,
    })
    await clock.advance(1000)
  }
  return { at, spawn }
}

test('list keeps an agent this session started once Claude Code drops it, as finished, newest first and once each', async ($, on) => {
  mock.env(on, ENV)
  const store = agentStore(on)
  const { spawn } = spawning(on)
  let held: ReturnType<typeof agentInfo>[] = []
  on('agent.list', () => ({ value: held }))
  processes(on)
  await spawn($, 'c1')
  await spawn($, 'c2')
  store.seed('c1', { harness: 'codex', session: 'cs-1' })
  expect(await listed($)).toEqual([
    { agent: 'c2', harness: 'codex', title: 'task c2', running: false, why: 'it has no codex session yet.' },
    { agent: 'c1', harness: 'codex', title: 'task c1', running: false, command: 'cd /w && codex resume cs-1' },
  ])
  await spawn($, 'c1', { resume: { agentId: 'c1' } })
  expect((await listed($)).map((a) => a.agent)).toEqual(['c1', 'c2'])
  held = [agentInfo({ id: 'c1', description: 'task c1', type: 'via:codex', startTime: 9_999_999_999_999, taskStatus: 'running' })]
  expect((await listed($)).map((a) => [a.agent, a.running])).toEqual([
    ['c1', true],
    ['c2', false],
  ])
})

test('list leaves out a dropped agent that was forgotten, is nested, or was started before a /clear', async ($, on) => {
  mock.env(on, ENV)
  const store = agentStore(on)
  const { at, spawn } = spawning(on)
  on('agent.list', () => ({ value: [] }))
  processes(on)
  for (const id of ['c1', 'c2', 'c3']) await spawn($, id)
  store.held.set('agent:c1', { forgotten: true })
  store.seed('c2', { harness: 'codex', nested: true })
  expect((await listed($)).map((a) => a.agent)).toEqual(['c3'])
  at.session = 'cc-2'
  expect((await call($, { action: 'list' })).text).toContain('via has no running or recent agents in this session.')
  await spawn($, 'c4')
  expect((await listed($)).map((a) => a.agent)).toEqual(['c4'])
})
