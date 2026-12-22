import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { pluginData } from './helpers'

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
  ['Welcome to box', ...found.map(([what, value]) => `via-check ${what} ${value}`), ''].join('\n')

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
  expect(ran[0]?.slice(0, 6)).toEqual(['ssh', '-T', '-o', 'BatchMode=yes', '--', 'me@box'])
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
    'node is not on the PATH ssh commands get there: no run can start.',
    'npm is not on that PATH: pi, codex and claude runs install their ACP server with it.',
    '/srv/gone is not a folder that login can open.',
    'No harness via drives is on that PATH.',
  ])
})

test("the check starts on a line of its own, so a startup file's unfinished line cannot hide what follows", async ($, on) => {
  const ran = host(on, { exitCode: 0, stdout: said() })
  await check($, { host: 'box' })
  expect(ran[0]?.[6]).toMatch(/^sh -c 'echo\n/)
})

test('check says when the node there is too old for a run', async ($, on) => {
  host(on, { exitCode: 0, stdout: said(['node', 'v20.11.0'], ['npm', '/n'], ['folder', '/home/me'], ['opencode', '/o']) })
  const { result } = await check($, { host: 'box' })
  expect(JSON.parse(String(result)).problems).toEqual(['node there is v20.11.0: a run needs 22 or later.'])
})

test('a harness only a checked host has gets its agent from the next session on, until a check no longer finds it there', async ($, on) => {
  const base: [string, string][] = [
    ['node', 'v26.1.0'],
    ['npm', '/n'],
    ['folder', '/home/me'],
    ['codex', '/c'],
  ]
  const kept = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: kept.get(e.key) as never }))
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  let agents: { name: string; description: string }[] = []
  on('agent.register', (_, e) => {
    agents.push({ name: e.name, description: e.description })
    return { value: { agent: `via:${e.name}` } }
  })
  const answer: Answer = { exitCode: 0, stdout: said(...base, ['vibe', '/v']) }
  host(on, answer, ['codex'])
  const { result } = await check($, { host: 'box' })
  expect(JSON.parse(String(result)).problems).toEqual([
    'vibe is on box but not on this machine: via offers a via:vibe agent for it from your next Claude Code session on.',
  ])
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  expect(agents.map(({ name }) => name)).toEqual(['codex', 'vibe'])
  expect(agents[0]?.description).not.toContain('Not on this machine')
  expect(agents[1]?.description).toContain('Not on this machine: start the prompt with a `host: box` line.')
  answer.stdout = said(...base)
  await check($, { host: 'box' })
  agents = []
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  expect(agents.map(({ name }) => name)).toEqual(['codex'])
})

for (const bad of [undefined, '', '-oProxyCommand=x', 'a b'])
  test(`check refuses ${JSON.stringify(bad)} as a host, with no ssh call`, async ($, on) => {
    const ran = host(on, { exitCode: 0 })
    const { result, isError } = await check($, bad === undefined ? {} : { host: bad })
    expect(isError).toBe(true)
    expect(result).toContain('machine[:folder]')
    expect(ran).toEqual([])
  })
