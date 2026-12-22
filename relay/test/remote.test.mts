import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { answer, relayEvent, runRelay, sandbox, startRelay } from './support/relay-run.mts'

const agent = ['node', fileURLToPath(new URL('./fake-agent.mts', import.meta.url))]
const spec = (value: unknown) => ['--spec', Buffer.from(JSON.stringify(value)).toString('base64')]

test('a --spec argument carries the run: its settings, its folder and the harness command, as one shell-safe word', async () => {
  const b = sandbox()
  const run = await runRelay({
    agent: [],
    args: spec({ env: { FAKE_ECHO: '1', RELAY_STEER: 'prompt' }, cwd: b.work, argv: agent }),
    prompt: 'hi',
    cwd: b.home,
    env: {},
  })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(relayEvent(run.events, 'session')?.cwd, b.work)
  assert.match(answer(run.events), /"blocks":\["text"\]/)
  assert.match(spec({}).join(' '), /^--spec [A-Za-z0-9+/=]+$/)
})

test('a --spec that is not a run, or names a folder that is not there, fails and says why', async () => {
  const b = sandbox()
  const bad = await runRelay({ agent: [], args: ['--spec', 'not-base64-json'], prompt: 'hi', cwd: b.work, env: {} })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /--spec must be a base64 JSON run/)
  const missing = await runRelay({
    agent: [],
    args: spec({ env: {}, cwd: `${b.root}/gone`, argv: agent }),
    prompt: 'hi',
    cwd: b.work,
    env: {},
  })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /the folder .*gone is not on this machine/)
})

test('stdin closing stops the run, as when Claude Code, or ssh to a remote relay, is gone', async () => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_HANG: '1' }, backstopMs: 10_000 })
  await run.until((line) => relayEvent([line], 'steered') !== undefined || relayEvent([line], 'session') !== undefined)
  run.end()
  assert.equal(await run.exited, 0, run.stderr)
  assert.doesNotMatch(run.stderr, /stopped after/)
})

test("a --spec folder starting with ~/ is in the host's home; a --spec after the harness's -- is the harness's own", async () => {
  const b = sandbox()
  const home = await runRelay({
    agent: [],
    args: spec({ env: { HOME: b.root, FAKE_ECHO: '1' }, cwd: '~/work', argv: agent }),
    prompt: 'hi',
    cwd: b.home,
    env: { HOME: b.root },
  })
  assert.equal(home.status, 0, home.stderr)
  assert.equal(relayEvent(home.events, 'session')?.cwd, b.work)
  const own = await runRelay({ agent: [...agent, '--spec', 'x'], prompt: 'hi', cwd: b.work, env: { FAKE_ECHO: '1' } })
  assert.equal(own.status, 0, own.stderr)
})

type Remote = {
  readonly onHost: (
    request: { argv: readonly string[]; env: Readonly<Record<string, string>> },
    host: { dest: string },
    hash: string,
  ) => { argv: string[] } | string
  readonly checkCommand: (folder: string | undefined, bins: readonly string[]) => string
  readonly checked: (stdout: string) => Map<string, string>
  readonly ssh: (dest: string, command: string) => string[]
  readonly placeCommand: (hash: string) => string
  readonly placedTest: (hash: string) => string
  readonly RELAY_FILES: readonly string[]
}

const bundled = await build({
  entryPoints: [fileURLToPath(new URL('../../hooks/harness/core/remote.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  write: false,
})
const { checkCommand, checked, onHost, ssh, placeCommand, placedTest, RELAY_FILES } = (await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0]?.contents ?? '').toString('base64')}`
)) as Remote

const HASH = '0123456789abcdef'
const onPosix = process.platform === 'win32' ? () => {} : test

const farMachine = () => {
  const b = sandbox()
  const env = { HOME: b.home, SHELL: '/bin/sh', PATH: `${b.work}:${process.env.PATH ?? ''}` }
  const sh = (command: string, input = '') => spawnSync('sh', ['-c', command], { encoding: 'utf8', cwd: b.root, env, input })
  const held = async (command: string, line: string) => {
    const child = spawn('sh', ['-c', command], { cwd: b.root, env, stdio: ['pipe', 'ignore', 'ignore'] })
    child.stdin.write(line)
    await once(child, 'exit')
  }
  const place = () => {
    const files = RELAY_FILES.map((name) => [name, readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')])
    const placed = sh(placeCommand(HASH), JSON.stringify(Object.fromEntries(files)))
    assert.equal(placed.status, 0, placed.stderr)
  }
  return { b, sh, held, place, folder: join(b.home, '.cache/via-relay', HASH) }
}

for (const [name, broken] of [
  ['a login that sets it', ''],
  ['a login that prints, and then fails', 'echo Welcome\n. /no/such/file\n'],
] as const)
  onPosix(`a host check runs to its end, on the PATH a login gets: ${name}`, () => {
    const { b, sh } = farMachine()
    const bin = join(b.home, '.local/bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'far-harness'), '#!/bin/sh\n', { mode: 0o755 })
    writeFileSync(join(b.home, '.profile'), `PATH="$HOME/.local/bin:$PATH"\n${broken}`)
    const ran = sh(ssh('box', checkCommand(undefined, ['far-harness'])).at(-1) ?? '')
    assert.equal(ran.status, 0, ran.stderr)
    const found = checked(ran.stdout)
    assert.equal(found.get('done'), 'yes')
    if (!broken) assert.equal(found.get('far-harness'), join(bin, 'far-harness'))
    assert.doesNotMatch(ran.stdout, /Welcome/)
  })

onPosix('a login that leaves a program running does not hold up the command', async () => {
  const { b, sh } = farMachine()
  const pid = join(b.root, 'pid')
  writeFileSync(join(b.home, '.profile'), `sleep 300 &\necho $! > '${pid}'\n`)
  assert.equal(sh(ssh('box', 'echo ran').at(-1) ?? '').stdout, 'ran\n')
  process.kill(Number(readFileSync(pid, 'utf8')))
})

onPosix("the login PATH only adds: a program on ssh's own PATH stays the one that runs", () => {
  const { b, sh } = farMachine()
  for (const dir of [b.work, join(b.home, 'old')]) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'far-node'), `#!/bin/sh\necho ${dir === b.work ? 'mine' : 'old'}\n`, { mode: 0o755 })
  }
  writeFileSync(join(b.home, '.profile'), `export PATH="$HOME/old:$PATH" NOTE='a\nPATH=/bogus'\n`)
  assert.equal(sh(ssh('box', 'far-node').at(-1) ?? '').stdout, 'mine\n')
  assert.match(sh(ssh('box', 'echo "$PATH"').at(-1) ?? '').stdout, /\/home\/old:/)
})

onPosix('what via sends a host reaches the command on stdin, past its login', () => {
  const { b, sh } = farMachine()
  writeFileSync(join(b.home, '.profile'), 'cat >/dev/null\n')
  assert.equal(sh(ssh('box', 'cat').at(-1) ?? '', 'hello').stdout, 'hello')
})

onPosix('the relay counts as placed on a machine only while every one of its files is there', () => {
  const { sh, place, folder } = farMachine()
  assert.equal(sh(placedTest(HASH)).status, 1)
  for (const name of RELAY_FILES) {
    place()
    assert.equal(sh(placedTest(HASH)).status, 0)
    rmSync(join(folder, name))
    assert.equal(sh(placedTest(HASH)).status, 1, name)
  }
})

onPosix(
  "a relay placed on another machine gives the harness its own copy of via's pi wrapper, which runs pi with the tool list",
  async () => {
    const { b, held, place, folder } = farMachine()
    place()
    writeFileSync(join(b.work, 'pi'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$PI_ARGS"\n', { mode: 0o755 })
    const args = join(b.root, 'args')
    const seen = join(b.root, 'seen')
    const harness = 'printf %s "$PI_ACP_PI_COMMAND" > "$SEEN"; exec "$PI_ACP_PI_COMMAND" --mode rpc'
    const request = onHost(
      {
        argv: ['node', '/mac/via/relay/relay.mjs', '--', 'sh', '-c', harness],
        env: {
          PI_ACP_PI_COMMAND: '/mac/via/relay/pi-tools.sh',
          VIA_PI_TOOLS: 'read',
          VIA_PI_NA: '1',
          RELAY_PEER: '1',
          PI_ARGS: args,
          SEEN: seen,
        },
      },
      { dest: 'box' },
      HASH,
    )
    assert.ok(typeof request === 'object', String(request))
    await held(request.argv.at(-1) ?? '', '"hi"\n')
    assert.equal(readFileSync(seen, 'utf8'), join(folder, 'pi-tools.sh'))
    assert.deepEqual(readFileSync(args, 'utf8').trim().split('\n'), [
      '--tools',
      'read,mcp__via__message,mcp__via__agents',
      '-na',
      '-e',
      join(folder, 'pi-peer.ts'),
      '--mode',
      'rpc',
    ])
  },
)
