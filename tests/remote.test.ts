import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { opencode } from '../hooks/harness/adapters/opencode'
import { helpOf, promptOf } from '../hooks/harness/core/prompt'
import { inLoginPath, onHost, placedTest, quote, RELAY_FILES, ssh } from '../hooks/harness/core/remote'
import { child } from './child'
import { agentInfo, agentStore, ENV, idle, NODE, pluginData, ROOT, runTurn, STEP } from './helpers'

type TestOn = Parameters<TestBody>[1]
type Ran = { argv: string[]; stdin?: string }
type Spawn = { argv: string[]; input: string | undefined; env?: Record<string, string> }
type Spec = { env: Record<string, string>; files?: Record<string, string>; cwd?: string; argv: string[] }

const SID = 'ses_remote'
const DONE = [
  { relay: 'session', sessionId: SID },
  { relay: 'steered' },
  { sessionId: SID, update: { content: { text: 'DONE', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' } },
  idle(SID, 'end_turn', { inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  { relay: 'done', stopReason: 'end_turn' },
]
const lines = (events: unknown[]) => `${events.map((e) => JSON.stringify(e)).join('\n')}\n`
const RELAY_AT = /; exec node "\$HOME"\/\.cache\/via-relay\/([0-9a-f]{16})\/relay\.mjs --spec ([A-Za-z0-9+/=]+)'$/
const decoded = (word: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(word), (c) => c.charCodeAt(0)))) as Spec

function remote(on: TestOn, o: { placed?: boolean; seeded?: Record<string, unknown>; events?: unknown[] } = {}) {
  const ran: Ran[] = []
  const spawns: Spawn[] = []
  let placed = o.placed ?? false
  pluginData(on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('fs.read', (_, e) => ({ value: `contents of ${e.path}` }))
  on('process.run', (_, e) => {
    if (e.argv[0] === 'node') return { value: NODE }
    ran.push({ argv: [...e.argv], ...(e.init?.stdin === undefined ? {} : { stdin: e.init.stdin }) })
    const testing = e.argv.at(-1)?.includes('; test -f "$HOME"') === true
    const exitCode = testing && !placed ? 1 : 0
    if (!testing) placed = true
    const stdout = e.argv.at(-1)?.endsWith("; opencode service status'") ? 'http://127.0.0.1:4096\n' : ''
    return { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const store = agentStore(on, { a1: { harness: 'opencode', mode: 'default', ...o.seeded } })
  on('agent.list', () => ({
    value: store.record('a1') ? [agentInfo({ id: 'a1', description: 'r', type: 'via:opencode', taskStatus: 'completed' })] : [],
  }))
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    yield { stream: 'stdout' as const, text: lines(o.events ?? DONE) }
    return { value: { code: o.events ? 1 : 0, signal: null } }
  })
  return { ran, spawns, store }
}

test('an agent with `host: box:/srv/app` runs its relay on box over ssh, put there once, the run in one shell-safe --spec word', async ($, on) => {
  const { ran, spawns } = remote(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box:/srv/app\nrun the tests' })
  await runTurn($)
  const [test1, place] = ran
  expect(test1?.argv.slice(0, 10)).toEqual([
    'ssh',
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '--',
    'box',
  ])
  const hash = /via-relay\/([0-9a-f]{16})\/peer\.mjs/.exec(test1?.argv.at(-1) ?? '')?.[1]
  expect(hash).toMatch(/^[0-9a-f]{16}$/)
  expect(place?.argv.slice(0, 10)).toEqual([
    'ssh',
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '--',
    'box',
  ])
  expect(JSON.parse(place?.stdin ?? '{}')).toEqual({
    'relay.mjs': `contents of ${ROOT}/relay/relay.mjs`,
    'peer.mjs': `contents of ${ROOT}/relay/peer.mjs`,
    'pi-tools.sh': `contents of ${ROOT}/relay/pi-tools.sh`,
    'pi-peer.ts': `contents of ${ROOT}/relay/pi-peer.ts`,
    'omp-peer.yml': `contents of ${ROOT}/relay/omp-peer.yml`,
  })
  const argv = spawns[0]?.argv ?? []
  expect(argv.slice(0, 10)).toEqual([
    'ssh',
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '--',
    'box',
  ])
  const [, at, word] = RELAY_AT.exec(argv.at(-1) ?? '') ?? []
  expect(at).toBe(hash)
  const spec = decoded(word ?? '')
  expect(spec.cwd).toBe('/srv/app')
  expect(spec.argv).toEqual(['opencode', 'acp'])
  expect(spec.env.RELAY_POLICY).toBeDefined()
  expect(Object.keys(spec.env).filter((key) => key === 'RELAY_FILES' || key === 'RELAY_TRACE')).toEqual([])
  expect(spawns[0]?.input).toBe('run the tests')
  expect(spawns[0]?.env ?? {}).toEqual({})
})

test("the host holds for the agent's later turns, and the relay is not put there again", async ($, on) => {
  const { ran, spawns } = remote(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box\nfirst' })
  await runTurn($)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'second' })
  await runTurn($, { ...STEP, turnId: 't2' })
  expect(spawns.map((s) => s.argv.slice(0, 10))).toEqual([
    ['ssh', '-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--', 'box'],
    ['ssh', '-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--', 'box'],
  ])
  expect(decoded(RELAY_AT.exec(spawns[1]?.argv.at(-1) ?? '')?.[2] ?? '').env.RELAY_SESSION).toBe(SID)
  expect(decoded(RELAY_AT.exec(spawns[0]?.argv.at(-1) ?? '')?.[2] ?? '').cwd).toBeUndefined()
  expect(ran).toHaveLength(2)
})

test('a run on a host tells Claude where it ran, before the signature, on every turn', async ($, on) => {
  remote(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box:/srv/app\nfirst' })
  const first = (await runTurn($)).result.answer
  expect(first).toMatch(
    /^DONE\n\nopencode works on box in \/srv\/app: the files it read or changed are there, not on this machine\.\n\n— answered by opencode/,
  )
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'second' })
  const second = (await runTurn($, { ...STEP, turnId: 't2' })).result.answer
  expect(second).toContain('opencode works on box in /srv/app: the files')
})

test('a run on a host with no folder names the host alone', async ($, on) => {
  remote(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box\ngo' })
  expect((await runTurn($)).result.answer).toContain(
    '\n\nopencode works on box: the files it read or changed are there, not on this machine.\n\n— answered by',
  )
})

test('a run on a host that fails after its session opened still says where its files are', async ($, on) => {
  remote(on, { events: [{ relay: 'session', sessionId: SID }, { relay: 'steered' }, { relay: 'error', message: 'the model call failed' }] })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box:/srv/app\ngo' })
  const answer = (await runTurn($)).result.answer
  expect(answer).toContain('the model call failed')
  expect(answer).toContain('opencode works on box in /srv/app: the files it read or changed are there, not on this machine.')
})

test('a later turn on a host that never reaches it, or finds its session lost, does not say its files are there', async ($, on) => {
  remote(on, {
    placed: true,
    seeded: { session: SID, choice: { host: 'box' } },
    events: [{ relay: 'session_lost', message: 'no such session' }],
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const answer = (await runTurn($)).result.answer
  expect(answer).toContain('could not find this agent')
  expect(answer).not.toContain('works on box')
})

test('when ssh cannot reach the host, the run fails with what ssh said', async ($, on) => {
  pluginData(on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('fs.read', (_, e) => ({ value: `contents of ${e.path}` }))
  on('process.run', (_, e) => ({
    value:
      e.argv[0] === 'node'
        ? NODE
        : {
            exitCode: 255,
            stdout: '',
            stderr: 'ssh: Could not resolve hostname box\n',
            isStdoutTruncated: false,
            isStderrTruncated: false,
          },
  }))
  agentStore(on, { a1: { harness: 'opencode', mode: 'default' } })
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'r', type: 'via:opencode' })] }))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box\ngo' })
  const failed = (await runTurn($)).result.answer
  expect(failed).toContain('could not put the relay on box: ssh: Could not resolve hostname box')
  expect(failed).not.toContain('works on box')
})

test('a host line is refused for a value ssh could read as an option', () => {
  expect(promptOf('host: box\ngo', opencode)).toEqual({ prompt: 'go', host: 'box' })
  expect(promptOf('opencode-host: me@box.tail:~/app\ngo', opencode)).toEqual({ prompt: 'go', host: 'me@box.tail:~/app' })
  expect(promptOf('host: -oProxyCommand=x\ngo', opencode).error).toContain('expected <host> or <host>:<folder>')
})

test('once an agent has a session, a host line that moves it is refused: the session lives where it ran', async ($, on) => {
  remote(on, { placed: true, seeded: { session: SID, choice: { host: 'box' } } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: other\ngo' })
  expect((await runTurn($)).result.answer).toBe(
    'This opencode agent runs on box, where its session is: a host line cannot move it. Start a new agent to run on other.',
  )
})

test('a host line for an agent whose session is on this machine is refused', async ($, on) => {
  remote(on, { placed: true, seeded: { session: SID } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box\ngo' })
  expect((await runTurn($)).result.answer).toBe(
    'This opencode agent runs on this machine, where its session is: a host line cannot move it. Start a new agent to run on box.',
  )
})

test('open gives the ssh command that opens a remote agent in its folder; forget has the relay on that host delete it', async ($, on) => {
  mock.env(on, ENV)
  const { ran } = remote(on, {
    placed: true,
    seeded: { session: SID, cwd: '/w', description: 'r', choice: { host: 'me@box:/srv/app' } },
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const questions = e.questions as { question: string }[]
    return { result: { questions, answers: { [questions[0]?.question ?? '']: 'Forget it' } } }
  })
  const call = async (input: Record<string, unknown>) =>
    String((await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u1', ...input } as never)).result)
  expect(await call({ action: 'open', agent: 'a1' })).toStartWith(
    `ssh -t me@box ${quote(inLoginPath('cd /srv/app && opencode -s ses_remote'))}`,
  )
  expect(ran.at(-1)?.argv).toEqual(ssh('me@box', 'opencode service status'))
  ran.length = 0
  const forgot = await call({ action: 'forget', agent: 'a1' })
  const [, , word] = RELAY_AT.exec(ran.at(-1)?.argv.at(-1) ?? '') ?? []
  expect(decoded(word ?? '')).toEqual({ env: { RELAY_DELETE: SID }, cwd: '/srv/app', argv: ['opencode', 'acp'] })
  expect(forgot).toContain('Not forgotten')
})

test('help names the host line', () => {
  expect(helpOf(opencode, [])).toContain(
    'host: <host>[:<folder>]  optional. Runs opencode on that machine over ssh (BatchMode, so a key or agent login), in that folder; opencode and node must be on its PATH. Set it in the first message: the session stays on that machine.',
  )
})

test("open cds into a ~/ folder in the host's home, the rest of the path quoted", async ($, on) => {
  mock.env(on, ENV)
  remote(on, { placed: true, seeded: { session: SID, choice: { host: "box:~/it's" } } })
  const opened = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u1', action: 'open', agent: 'a1' } as never)
  expect(String(opened.result).split('\n')[0]).toBe(`ssh -t box ${quote(inLoginPath(`cd ~/${quote("it's")} && opencode -s ses_remote`))}`)
})

test('the relay counts as placed on a host only when every one of its files is there', () => {
  expect(placedTest('abc').split(' && ')).toEqual(RELAY_FILES.map((name) => `test -f "$HOME"/.cache/via-relay/abc/${name}`))
})

const wrapped = (env: Record<string, string>) =>
  onHost({ argv: ['node', `${ROOT}/relay/relay.mjs`, '--', 'node', '/far/pi-acp'], env }, { dest: 'box' }, '0123456789abcdef')
const specOf = (value: ReturnType<typeof onHost>) =>
  decoded(RELAY_AT.exec(typeof value === 'string' ? '' : (value.argv.at(-1) ?? ''))?.[2] ?? '')

test("a setting that names a file of via's relay folder goes to the host as that file's name, for the relay there to find beside it", () => {
  expect(specOf(wrapped({ PI_ACP_PI_COMMAND: `${ROOT}/relay/pi-tools.sh`, VIA_PI_TOOLS: 'read' }))).toEqual({
    env: { VIA_PI_TOOLS: 'read' },
    files: { PI_ACP_PI_COMMAND: 'pi-tools.sh' },
    argv: ['node', '/far/pi-acp'],
  })
  expect(specOf(wrapped({ VIA_PI_TOOLS: 'read' })).files).toBeUndefined()
})

test("a setting that names a file of via's relay folder which is not put on the host is refused", () => {
  expect(wrapped({ X: `${ROOT}/relay/other.sh` })).toBe('X names other.sh, which via does not put there')
})
