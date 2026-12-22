import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { outline, relayEvent, runRelay, sandbox, startRelay } from './support/relay-run.mts'

const v2Agent = ['node', fileURLToPath(new URL('./fake-agent-v2.mts', import.meta.url))]
const logged = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [])
const NOT_SIGNED_IN = "the agent is not signed in (Authentication required): sign in with the harness's own CLI, then try again."

const askedIn = async (run: ReturnType<typeof startRelay>) => {
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  const asked = relayEvent(run.events, 'question')
  assert.ok(asked)
  return asked
}

const signingIn = (env: Record<string, string>) => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', RELAY_STEER: 'steering', RELAY_SIGN_IN: 'device', FAKE_LOG: log, ...env },
    backstopMs: 10_000,
  })
  return { run, log }
}

test('a harness that is not signed in asks the person to sign in with the method via names, then opens the session', async () => {
  const { run, log } = signingIn({ FAKE_SIGN_IN: 'ask' })
  const asked = await askedIn(run)
  assert.deepEqual(asked, {
    relay: 'question',
    id: asked.id,
    mode: 'url',
    message: 'Sign in and enter this code: AB12-CD34',
    url: 'https://example.com/device',
    elicitationId: 'sign-in',
  })
  run.send({ question: asked.id, answer: { action: 'accept', content: {} } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events).slice(0, 3), ['question', 'session', 'steered'])
  assert.deepEqual(logged(log).slice(1, 5), ['new', 'login device', 'new', 'prompt hi'])
})

test('a resumed session whose sign-in expired is signed in again and resumed', async () => {
  const { run, log } = signingIn({ FAKE_SIGN_IN: 'ask', RELAY_SESSION: 's1' })
  const asked = await askedIn(run)
  run.send({ question: asked.id, answer: { action: 'accept', content: {} } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(logged(log).slice(1, 3), ['login device', 'resume s1 replayFrom=null'])
})

test('a declined sign-in fails the run with the harness reason, and nothing is retried', async () => {
  const { run, log } = signingIn({ FAKE_SIGN_IN: 'ask' })
  const asked = await askedIn(run)
  run.send({ question: asked.id, answer: { action: 'decline' } })
  assert.equal(await run.exited, 1)
  assert.deepEqual(relayEvent(run.events, 'error'), {
    relay: 'error',
    message:
      "the agent is not signed in (Authentication required: Sign-in did not complete): sign in with the harness's own CLI, then try again.",
  })
  assert.deepEqual(logged(log).slice(1), ['new', 'login device'])
})

const LOGIN = 'codex login --device-auth'
const LOGIN_TEXT = (reason: string) => `the agent is not signed in (${reason}): run \`${LOGIN}\` where it runs, then try again.`

test('a declined sign-in names the harness login command when via knows it', async () => {
  const { run } = signingIn({ FAKE_SIGN_IN: 'ask', RELAY_LOGIN: LOGIN })
  const asked = await askedIn(run)
  run.send({ question: asked.id, answer: { action: 'decline' } })
  assert.equal(await run.exited, 1)
  assert.equal(relayEvent(run.events, 'error')?.message, LOGIN_TEXT('Authentication required: Sign-in did not complete'))
})

test('a harness with no sign-in method names its login command when via knows it', async () => {
  const b = sandbox()
  const run = await runRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: {
      RELAY_ACP: '2',
      RELAY_STEER: 'steering',
      RELAY_SIGN_IN: '',
      RELAY_LOGIN: LOGIN,
      FAKE_SIGN_IN: 'ask',
      FAKE_LOG: join(b.root, 'log'),
    },
    backstopMs: 10_000,
  })
  assert.equal(run.status, 1)
  assert.equal(relayEvent(run.events, 'error')?.message, LOGIN_TEXT('Authentication required'))
})

test('a harness that dies while signing in still leaves the person told how to sign in', async () => {
  const { run } = signingIn({ FAKE_SIGN_IN: 'dies', RELAY_LOGIN: LOGIN })
  assert.equal(await run.exited, 1, run.stderr)
  const said = String(relayEvent(run.events, 'error')?.message)
  assert.match(said, /^the agent is not signed in \(/)
  assert.ok(said.includes(`run \`${LOGIN}\``), said)
})

test('a sign-in finished elsewhere closes the open question, and the run goes on', async () => {
  const { run, log } = signingIn({ FAKE_SIGN_IN: 'elsewhere' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events).slice(0, 3), ['question', 'question_closed', 'session'])
  assert.deepEqual(logged(log).slice(1, 4), ['new', 'login device', 'answered accept'])
})

for (const [why, env] of [
  ['no one can be asked', { RELAY_STEER: '' }],
  ['via names no sign-in method', { RELAY_SIGN_IN: '' }],
  ['the harness does not offer the method via names', { RELAY_SIGN_IN: 'browser' }],
] as const)
  test(`no sign-in is tried when ${why}: the run fails as not signed in`, async () => {
    const b = sandbox()
    const log = join(b.root, 'log')
    const run = await runRelay({
      agent: v2Agent,
      prompt: 'hi',
      cwd: b.work,
      env: { RELAY_ACP: '2', RELAY_STEER: 'steering', RELAY_SIGN_IN: 'device', FAKE_SIGN_IN: 'ask', FAKE_LOG: log, ...env },
      backstopMs: 10_000,
    })
    assert.equal(run.status, 1)
    assert.equal(relayEvent(run.events, 'error')?.message, NOT_SIGNED_IN)
    assert.deepEqual(logged(log).slice(1), ['new'])
  })

test('a lost session starts no sign-in, though the harness offers the method via names: the run says the session is lost', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = await runRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: {
      RELAY_ACP: '2',
      RELAY_STEER: 'steering',
      RELAY_SIGN_IN: 'device',
      RELAY_SESSION: 's-old',
      FAKE_SIGN_IN: 'ask',
      FAKE_LOST: 'code',
      FAKE_LOG: log,
    },
    backstopMs: 10_000,
  })
  assert.equal(relayEvent(run.events, 'question'), undefined)
  assert.ok(relayEvent(run.events, 'session_lost'))
  assert.equal(run.status, 1)
  assert.deepEqual(logged(log).slice(1), [])
})

test('an interrupt during sign-in waits for the sign-in, then interrupts the first step with its text', async () => {
  const { run, log } = signingIn({ FAKE_SIGN_IN: 'ask' })
  const asked = await askedIn(run)
  run.send({ interrupt: 'also check the README' })
  run.send({ question: asked.id, answer: { action: 'accept', content: {} } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), [
    'question',
    'session',
    'steered',
    'running',
    'idle',
    'interrupted',
    'steered',
    'running',
    'idle',
    'done',
  ])
  assert.deepEqual(logged(log).slice(1), ['new', 'login device', 'new', 'prompt hi', 'cancel', 'prompt also check the README', 'close'])
})
