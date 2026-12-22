import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { outline, relayEvent, sandbox, startRelay } from './support/relay-run.mts'

const here = (name: string) => fileURLToPath(new URL(name, import.meta.url))
const LOGIN = `node ${here('./fake-login.mts')}`

const signedOutRun = (env: Record<string, string> = {}) => {
  const b = sandbox()
  return startRelay({
    agent: ['node', here('./fake-agent-v2.mts')],
    prompt: 'hi',
    cwd: b.work,
    env: {
      RELAY_ACP: '2',
      RELAY_STEER: 'steering',
      RELAY_LOGIN: LOGIN,
      RELAY_LOGIN_UNLESS: 'FAKE_KEY OTHER_KEY',
      FAKE_CREDENTIALS: join(b.root, 'credentials'),
      ...env,
    },
    backstopMs: 10_000,
  })
}

const askedFor = async (run: ReturnType<typeof startRelay>) => {
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  const asked = relayEvent(run.events, 'question')
  assert.ok(asked)
  return asked
}

const codeAsked = async (run: ReturnType<typeof startRelay>) => {
  const link = await askedFor(run)
  run.send({ question: link.id, answer: { action: 'accept', content: {} } })
  const isForm = (line: (typeof run.events)[number]) => relayEvent([line], 'question')?.mode === 'form'
  await run.until(isForm)
  const asked = relayEvent(run.events.filter(isForm), 'question')
  assert.ok(asked)
  return asked
}

const failures = (run: ReturnType<typeof startRelay>) => JSON.stringify(run.events).match(/Authentication required/g) ?? []

test("a turn refused for want of a sign-in asks for the login command's code, then runs the prompt again", async () => {
  const run = signedOutRun()
  const link = await askedFor(run)
  assert.equal(link.mode === 'url' && link.url, 'https://example.com/oauth?state=x')
  const asked = await codeAsked(run)
  assert.equal(asked.mode === 'form' && asked.person, true)
  run.send({ question: asked.id, answer: { action: 'accept', content: { code: ' good ' } } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(relayEvent(run.events, 'done')?.stopReason, 'end_turn')
  assert.deepEqual(failures(run), [])
})

test('a login that finishes in the browser closes the question, and the run goes on', async () => {
  const run = signedOutRun({ FAKE_LOGIN: 'browser' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(relayEvent(run.events, 'done')?.stopReason, 'end_turn')
  const seen = outline(run.events)
  assert.equal(seen.includes('question'), seen.includes('question_closed'))
})

for (const [name, answer, reason] of [
  ['a code the login refuses', { action: 'accept', content: { code: 'bad' } }, "Couldn't log in: That code wasn't accepted."],
  ['a declined question', { action: 'decline' }, 'Sign-in did not complete'],
] as const)
  test(`${name} ends the run with the reason and the command to run`, async () => {
    const run = signedOutRun()
    const asked = await codeAsked(run)
    run.send({ question: asked.id, answer })
    assert.equal(await run.exited, 1)
    assert.equal(
      relayEvent(run.events, 'error')?.message,
      `the agent is not signed in (Authentication required: ${reason}): run \`${LOGIN}\` where it runs, then try again.`,
    )
  })

test('a message sent during the sign-in waits for it, and is delivered after', async () => {
  const run = signedOutRun()
  const asked = await codeAsked(run)
  run.send('and this')
  run.send({ question: asked.id, answer: { action: 'accept', content: { code: 'good' } } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.match(JSON.stringify(run.events), /and this/)
  assert.deepEqual(failures(run), [])
})

test('declining the link itself ends the run too', async () => {
  const run = signedOutRun()
  run.send({ question: (await askedFor(run)).id, answer: { action: 'decline' } })
  assert.equal(await run.exited, 1)
  assert.match(relayEvent(run.events, 'error')?.message ?? '', /Sign-in did not complete/)
})

test('an interrupt during the sign-in ends it, and its message is still delivered', async () => {
  const run = signedOutRun()
  await askedFor(run)
  run.send({ interrupt: 'do this instead' })
  await run.exited
  assert.match(JSON.stringify(run.events), /do this instead/)
  assert.ok(relayEvent(run.events, 'interrupted'))
})

test('every message refused for want of a sign-in runs after it, in order', async () => {
  const run = signedOutRun()
  run.send('and this')
  const asked = await codeAsked(run)
  run.send({ question: asked.id, answer: { action: 'accept', content: { code: 'good' } } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.match(JSON.stringify(run.events.slice(-8)), /hi[\s\S]*and this/)
})

for (const [name, env] of [
  ['with no one to ask', { RELAY_STEER: '' }],
  ['with a key in the environment, which a login would not replace', { OTHER_KEY: 'k' }],
] as const)
  test(`${name}, a signed-out turn fails as before and no login starts`, async () => {
    const run = signedOutRun(env)
    assert.equal(await run.exited, 1)
    assert.equal(failures(run).length, 1)
    assert.equal(relayEvent(run.events, 'question'), undefined)
  })
