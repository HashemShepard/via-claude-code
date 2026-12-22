import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { claude } from '../hooks/harness/adapters/claude'
import { codex } from '../hooks/harness/adapters/codex'
import { pi } from '../hooks/harness/adapters/pi'
import { NPM_FLAGS } from '../hooks/harness/core/lock'
import { helpOf, promptOf } from '../hooks/harness/core/prompt'
import { installCommand } from '../hooks/harness/core/remote'
import { child } from './child'
import { agentInfo, agentStore, ENV, idle, NODE, pluginData, ROOT, runTurn, STEP } from './helpers'

type TestOn = Parameters<TestBody>[1]
type Ran = { argv: string[]; stdin?: string }
type Spec = { env: Record<string, string>; files?: Record<string, string>; cwd?: string; argv: string[] }
type Given = { seeded?: Record<string, unknown>; fails?: () => boolean; latest?: boolean; pi?: true }

const SID = 'ses_remote'
const PIN = 'codex-acp-9.4.2'
const PACKAGE = '@agentclientprotocol/codex-acp'
const PI_PIN = 'pi-acp-1.2.3'
const LOCK = JSON.stringify({
  packages: { [`node_modules/${PACKAGE}`]: { version: '9.4.2' }, 'node_modules/pi-acp': { version: '1.2.3' } },
})
const FLAGS = '--ignore-scripts --omit=optional --no-audit --no-fund'
const SSH = ['ssh', '-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--', 'box']
const THERE = `/home/far/.cache/via-relay/acp/${PIN}`
const LATEST_THERE = '/home/far/.cache/via-relay/acp/latest'
const ENTRY = `node_modules/${PACKAGE}/dist/index.js`
const DONE = [
  { relay: 'session', sessionId: SID },
  { relay: 'steered' },
  { sessionId: SID, update: { content: { text: 'DONE', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' } },
  idle(SID, 'end_turn', { inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  { relay: 'done', stopReason: 'end_turn' },
]
const RELAY_AT = /^node "\$HOME"\/\.cache\/via-relay\/[0-9a-f]{16}\/relay\.mjs --spec ([A-Za-z0-9+/=]+)$/
const decoded = (word: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(word), (c) => c.charCodeAt(0)))) as Spec
const specOf = (argv: readonly string[] | undefined) => decoded(RELAY_AT.exec(argv?.at(-1) ?? '')?.[1] ?? '')
const out = (exitCode: number, stdout = '', stderr = '') => ({
  exitCode,
  stdout,
  stderr,
  isStdoutTruncated: false,
  isStderrTruncated: false,
})

function remote(on: TestOn, given: Given = {}) {
  const ran: Ran[] = []
  const spawns: { argv: string[] }[] = []
  const harness = given.pi ? 'pi' : 'codex'
  const command = given.latest ? installCommand(PIN, PACKAGE) : installCommand(given.pi ? PI_PIN : PIN)
  pluginData(on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('fs.read', (_, e) => ({ value: e.path.endsWith('/package-lock.json') ? LOCK : `contents of ${e.path}` }))
  on('process.run', (_, e) => {
    ran.push({ argv: [...e.argv], ...(e.init?.stdin === undefined ? {} : { stdin: e.init.stdin }) })
    if (e.argv[0] === 'node') return { value: NODE }
    if (e.argv.at(-1) !== command) return { value: out(0) }
    if (given.fails?.()) return { value: out(1, '', 'npm error code E404\nnpm error 404 Not Found\n') }
    return { value: out(0, `${given.latest ? LATEST_THERE : THERE}\n`) }
  })
  const store = agentStore(on, { a1: { harness, mode: 'default', ...given.seeded } })
  on('agent.list', () => ({
    value: store.record('a1') ? [agentInfo({ id: 'a1', description: 'r', type: `via:${harness}`, taskStatus: 'completed' })] : [],
  }))
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv] })
    yield { stream: 'stdout' as const, text: `${DONE.map((event) => JSON.stringify(event)).join('\n')}\n` }
    return { value: { code: 0, signal: null } }
  })
  return { ran, spawns, installs: () => ran.filter((run) => run.argv.at(-1) === command) }
}

test('a codex run with `host: box:~/w` installs the pinned codex-acp on box in one ssh run and runs it from there, with nothing installed here', async ($, on) => {
  const { ran, spawns, installs } = remote(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box:~/w\nrun the tests' })
  expect((await runTurn($)).result.answer).toContain('DONE')
  expect(installs()).toHaveLength(1)
  expect(installs()[0]?.argv).toEqual([...SSH, installCommand(PIN)])
  expect(JSON.parse(installs()[0]?.stdin ?? '{}')).toEqual({
    'package.json': `contents of ${ROOT}/relay/codex-acp/package.json`,
    'package-lock.json': LOCK,
  })
  const spec = specOf(spawns[0]?.argv)
  expect(spec.argv).toEqual(['node', `${THERE}/${ENTRY}`])
  expect(spec.cwd).toBe('~/w')
  expect(ran.filter((run) => run.argv[0] !== 'ssh')).toEqual([])
})

test('a second run on the same host installs nothing again', async ($, on) => {
  const { spawns, installs } = remote(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box\nfirst' })
  await runTurn($)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'second' })
  await runTurn($, { ...STEP, turnId: 't2' })
  expect(spawns.map((spawn) => specOf(spawn.argv).argv)).toEqual([
    ['node', `${THERE}/${ENTRY}`],
    ['node', `${THERE}/${ENTRY}`],
  ])
  expect(installs()).toHaveLength(1)
})

test('an install that fails on the host fails the run with what npm said, and the next run installs again', async ($, on) => {
  let failing = true
  const { spawns, installs } = remote(on, { fails: () => failing })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box\ngo' })
  expect((await runTurn($)).result.answer).toBe('could not install codex-acp on box: code E404; 404 Not Found')
  expect(spawns).toEqual([])
  failing = false
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'again' })
  expect((await runTurn($, { ...STEP, turnId: 't2' })).result.answer).toContain('DONE')
  expect(installs()).toHaveLength(2)
})

test(
  'with the codexAcp setting at latest, a codex run on a host installs the newest codex-acp there',
  { options: { codexAcp: 'latest' } },
  async ($, on) => {
    const { spawns, installs } = remote(on, { latest: true })
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box\ngo' })
    await runTurn($)
    expect(installs().map((run) => run.argv)).toEqual([[...SSH, installCommand(PIN, PACKAGE)]])
    expect(installs()[0]?.stdin).toBeUndefined()
    expect(specOf(spawns[0]?.argv).argv).toEqual(['node', `${LATEST_THERE}/${ENTRY}`])
  },
)

test('forgetting a codex agent on a host has the codex-acp installed there delete its session', async ($, on) => {
  mock.env(on, ENV)
  const { ran, installs } = remote(on, { seeded: { session: SID, cwd: '/w', description: 'r', choice: { host: 'box:/srv/app' } } })
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const questions = e.questions as { question: string }[]
    return { result: { questions, answers: { [questions[0]?.question ?? '']: 'Forget it' } } }
  })
  const forgot = await $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u1', action: 'forget', agent: 'a1' } as never)
  expect(installs()).toHaveLength(1)
  const spec = specOf(ran.at(-1)?.argv)
  expect(spec.argv).toEqual(['node', `${THERE}/${ENTRY}`])
  expect(spec.env.RELAY_DELETE).toBe(SID)
  expect(ran.filter((run) => run.argv[0] !== 'ssh')).toEqual([])
  expect(String(forgot.result)).toContain('Not forgotten')
})

test('a host line is taken for the harnesses whose ACP adapter via installs, and their help names it', () => {
  for (const adapter of [codex, claude, pi]) {
    expect(promptOf('host: me@box:~/app\ngo', adapter)).toEqual({ prompt: 'go', host: 'me@box:~/app' })
    expect(helpOf(adapter, [])).toContain(`host: <host>[:<folder>]  optional. Runs ${adapter.name} on that machine over ssh`)
    expect(helpOf(adapter, [])).toContain(`${adapter.bin}, node and npm must be on its PATH`)
  }
})

test("the install command checks the pin's marker, stages under the host's cache and quotes what it is given", () => {
  expect(NPM_FLAGS.join(' ')).toBe(FLAGS)
  const pinnedCommand = installCommand(PIN)
  expect(pinnedCommand.startsWith("sh -c '")).toBe(true)
  expect(pinnedCommand).toContain(`p="$HOME"/.cache/via-relay/acp/${PIN}\n`)
  expect(pinnedCommand).toContain('if test -f "$p"/installed; then cat >/dev/null;')
  expect(pinnedCommand).toContain('s="$HOME"/.cache/via-relay/acp/.staging-$$\n')
  expect(pinnedCommand).toContain(`npm ci ${FLAGS} `)
  expect(pinnedCommand).toContain(': > "$s"/installed\n')
  expect(pinnedCommand).not.toContain('@latest')
  expect(installCommand('a b; rm -rf ~')).toContain(`p="$HOME"/.cache/via-relay/acp/'\\''a b; rm -rf ~'\\''\n`)
  const latestCommand = installCommand(PIN, PACKAGE)
  expect(latestCommand).toContain('d="$HOME"/.cache/via-relay/acp/latest\n')
  expect(latestCommand).toContain(`npm install ${FLAGS} ${PACKAGE}@latest `)
  expect(latestCommand).not.toContain('npm ci')
  expect(installCommand(PIN, "p'kg")).toContain(`'\\''p'\\''\\'\\'''\\''kg@latest'\\''`)
})

test('a read-only codex run on a host is refused before anything runs: its read-only checks look at this machine, not that one', async ($, on) => {
  const { ran, spawns } = remote(on)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'host: box:~/w\ntools: read\nrun the tests' })
  const { answer } = (await runTurn($)).result
  expect(answer).toContain(
    'codex cannot run read-only on box: via checks what keeps it read-only on this machine, not on that one. To run it anyway, start a new agent without `tools: read`',
  )
  expect(ran.filter((run) => run.argv[0] === 'ssh')).toEqual([])
  expect(spawns).toEqual([])
})

const wrapperOf = async ($: Parameters<TestBody>[0], on: TestOn, given: { text: string; mode?: string }) => {
  const { spawns } = remote(on, { pi: true, ...(given.mode ? { seeded: { mode: given.mode } } : {}) })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: given.text })
  expect((await runTurn($)).result.answer).toContain('DONE')
  const { env, files } = specOf(spawns[0]?.argv)
  expect(JSON.stringify(env)).not.toContain(ROOT)
  return { files, tools: env.VIA_PI_TOOLS, noExtensions: env.VIA_PI_NA, policy: env.RELAY_POLICY, peer: env.RELAY_PEER }
}
const WRAPPER = { PI_ACP_PI_COMMAND: 'pi-tools.sh' }

test("a read-only pi run on a host is taken: its tool list goes with the run, through the wrapper in the host's relay folder", async ($, on) => {
  expect(await wrapperOf($, on, { text: 'host: box\ntools: read\ngo' })).toEqual({
    files: WRAPPER,
    tools: 'read',
    noExtensions: '1',
    policy: 'deny',
    peer: undefined,
  })
})

test("a pi run on a host in plan mode gets only the tools that read, through the wrapper in the host's relay folder", async ($, on) => {
  expect(await wrapperOf($, on, { text: 'host: box\ngo', mode: 'plan' })).toEqual({
    files: WRAPPER,
    tools: 'read,grep,find,ls',
    noExtensions: '1',
    policy: 'deny',
    peer: undefined,
  })
})

test(
  "with peer messages on, a pi run on a host goes through the wrapper in the host's relay folder",
  { options: { peerMessages: true } },
  async ($, on) => {
    expect(await wrapperOf($, on, { text: 'host: box\ngo' })).toEqual({
      files: WRAPPER,
      tools: undefined,
      noExtensions: undefined,
      policy: 'ask',
      peer: '1',
    })
  },
)
