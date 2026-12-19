import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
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

test('with RELAY_STDIN_END=stop, stdin closing stops the run, as when ssh to a remote relay is gone', async () => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_HANG: '1', RELAY_STDIN_END: 'stop' }, backstopMs: 10_000 })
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
