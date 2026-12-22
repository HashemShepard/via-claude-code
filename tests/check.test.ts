import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { agentInfo, pluginData, runTurn } from './helpers'

type Answer = { exitCode: number; stdout?: string; stderr?: string }

function host(on: Parameters<TestBody>[1], answer: Answer, here = ['codex', 'pi', 'opencode']) {
  mock.env(on, { PATH: '/bin' })
  on('fs.stat', (_, e) => {
    if (!here.some((bin) => e.path === `/bin/${bin}`)) throw new Error('ENOENT')
    return { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }
  })
  const ran: string[][] = []
  pluginData(on)
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    return { value: { stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...answer } }
  })
  return ran
}

const check = ($: Parameters<TestBody>[0], input: Record<string, unknown>) =>
  $.tool.call({ tool: 'mcp__via__agents', tool_use_id: 'u1', action: 'check', ...input } as never)

const said = (...found: [string, string][]) =>
  ['Welcome to box', ...found.map(([what, value]) => `via-check ${what} ${value}`), 'via-check done yes', ''].join('\n')

test('check says what a host has for a run: node, npm, the folder and the harnesses on its PATH, in one ssh call', async ($, on) => {
  const ran = host(on, {
    exitCode: 0,
    stdout: said(['node', 'v26.1.0'], ['npm', '/usr/bin/npm'], ['folder', '/srv/my app'], ['codex', '/usr/bin/codex'], ['pi', '/opt/pi']),
  })
  const { result, isError } = await check($, { host: 'me@box:/srv/app' })
  expect(isError).toBeFalsy()
  expect(JSON.parse(String(result))).toEqual({
    host: 'me@box',
    ssh: 'connected',
    node: 'v26.1.0',
    npm: '/usr/bin/npm',
    folder: '/srv/my app',
    harnesses: { codex: '/usr/bin/codex', pi: '/opt/pi' },
    problems: [],
    unchecked: "whether each harness is signed in there: a run's first turn says so if it isn't.",
  })
  expect(ran).toHaveLength(1)
  expect(ran[0]?.slice(0, 10)).toEqual([
    'ssh',
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '--',
    'me@box',
  ])
})

test('check on a host ssh cannot use fails with what ssh said', async ($, on) => {
  host(on, { exitCode: 255, stderr: 'me@box: Permission denied (publickey).\n' })
  const { result, isError } = await check($, { host: 'me@box' })
  expect(isError).toBe(true)
  expect(result).toBe(
    'ssh could not connect to me@box. Runs use key or agent sign-in only, so `ssh me@box` has to work without a question first. ssh said: me@box: Permission denied (publickey).',
  )
})

test('check names each thing a run on the host would miss', async ($, on) => {
  host(on, { exitCode: 0, stdout: said() })
  const { result } = await check($, { host: 'box:/srv/gone' })
  expect(JSON.parse(String(result)).problems).toEqual([
    'node is not on the PATH a login gets there: no run can start.',
    'npm is not on that PATH: pi, codex and claude runs install their ACP server with it.',
    '/srv/gone is not a folder that login can open.',
    'No harness via drives is on that PATH.',
  ])
})

test("the check starts on a line of its own, so a startup file's unfinished line cannot hide what follows", async ($, on) => {
  const ran = host(on, { exitCode: 0, stdout: said() })
  await check($, { host: 'box' })
  expect(ran[0]?.at(-1)).toMatch(/export PATH; echo\n/)
})

test('check says when the node there is too old for a run', async ($, on) => {
  host(on, { exitCode: 0, stdout: said(['node', 'v20.11.0'], ['npm', '/n'], ['folder', '/home/me'], ['opencode', '/o']) })
  const { result } = await check($, { host: 'box' })
  expect(JSON.parse(String(result)).problems).toEqual(['node there is v20.11.0: a run needs 22 or later.'])
})

const READY: [string, string][] = [
  ['node', 'v26.1.0'],
  ['npm', '/n'],
  ['folder', '/home/me'],
  ['codex', '/c'],
]
const VIBE: [string, string] = ['vibe', '/v']

function sessions(on: Parameters<TestBody>[1]) {
  const kept = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: kept.get(e.key) as never }))
  on('store.keys', () => ({ value: [...kept.keys()] }))
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    kept.delete(e.key)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  let agents = new Map<string, string>()
  on('agent.register', (_, e) => {
    agents.set(e.name, e.description)
    return { value: { agent: `via:${e.name}` } }
  })
  return async ($: Parameters<TestBody>[0]) => {
    agents = new Map()
    await $.session.start({ cwd: '/', surface: null, isInteractive: false })
    return agents
  }
}

test('a harness only a checked host has gets its agent from the next session on, until a check no longer finds it there', async ($, on) => {
  const next = sessions(on)
  const answer: Answer = { exitCode: 0, stdout: said(...READY, VIBE) }
  host(on, answer, ['codex'])
  const { result } = await check($, { host: 'box' })
  expect(JSON.parse(String(result)).problems).toEqual([
    'vibe is on box but not on this machine: via offers a via:vibe agent for it from your next Claude Code session on.',
  ])
  const agents = await next($)
  expect([...agents.keys()]).toEqual(['codex', 'vibe'])
  expect(agents.get('codex')).not.toContain('Not on this machine')
  expect(agents.get('vibe')).toContain('Not on this machine: start the prompt with a `host: box` line.')
  answer.stdout = said(...READY)
  await check($, { host: 'box' })
  expect([...(await next($)).keys()]).toEqual(['codex'])
})

test('two hosts checked at once are both remembered, and an agent for a harness not here does not offer its usage', async ($, on) => {
  const next = sessions(on)
  host(on, { exitCode: 0, stdout: said(...READY) }, [])
  await Promise.all([check($, { host: 'box1' }), check($, { host: 'box2' })])
  const codex = (await next($)).get('codex')
  expect(codex).toContain('`host: box1` or `host: box2`')
  expect(codex).not.toContain('action usage')
})

test('a check its host cut short fails, and forgets nothing about that host', async ($, on) => {
  const next = sessions(on)
  const answer: Answer = { exitCode: 0, stdout: said(...READY, VIBE) }
  host(on, answer, ['codex'])
  await check($, { host: 'box' })
  answer.stdout = 'This account runs backups only.\n'
  const { result, isError } = await check($, { host: 'box' })
  expect(isError).toBe(true)
  expect(result).toBe(
    'The check did not run to its end on box: its login ends or replaces the command. It printed: This account runs backups only.',
  )
  expect([...(await next($)).keys()]).toContain('vibe')
})

test('a host whose node cannot run via gets no agent until a later check finds one that can', async ($, on) => {
  const next = sessions(on)
  host(on, { exitCode: 0, stdout: said(...READY.slice(1), VIBE) }, ['codex'])
  const { result } = await check($, { host: 'box' })
  expect(JSON.parse(String(result)).problems).toContain(
    'vibe is on box but not on this machine: fix node there and check again to get a via:vibe agent for it.',
  )
  expect([...(await next($)).keys()]).toEqual(['codex'])
})

test('an agent for a harness only a host has refuses a prompt with no host line at once, and names the line', async ($, on) => {
  sessions(on)
  const answer: Answer = { exitCode: 0, stdout: said(...READY) }
  const ran = host(on, answer, [])
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'x', type: 'via:codex' })] }))
  on('session.messages', () => ({ value: [] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  await check($, { host: 'box' })
  ran.length = 0
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'look around' })
  const { result } = await runTurn($)
  expect(result.answer).toContain('codex is not on this machine. Start the prompt with `host: box` to run it there.')
  expect(ran).toEqual([])
})

for (const bad of [undefined, '', '-oProxyCommand=x', 'a b'])
  test(`check refuses ${JSON.stringify(bad)} as a host, with no ssh call`, async ($, on) => {
    const ran = host(on, { exitCode: 0 })
    const { result, isError } = await check($, bad === undefined ? {} : { host: bad })
    expect(isError).toBe(true)
    expect(result).toContain('machine[:folder]')
    expect(ran).toEqual([])
  })
