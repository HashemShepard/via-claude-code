import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { SessionUpdate } from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { PNG } from './support/png.mts'
import { readByClaude } from './support/read-events.mts'
import {
  answer,
  created,
  get,
  idles,
  outline,
  relayEvent,
  relayEventsNamed,
  runRelay,
  sandbox,
  startRelay,
  stopReasons,
  updates,
} from './support/relay-run.mts'

const v2Agent = ['node', fileURLToPath(new URL('./fake-agent-v2.mts', import.meta.url))]
const v1Agent = ['node', fileURLToPath(new URL('./fake-agent.mts', import.meta.url))]
const plugin = JSON.parse(readFileSync(new URL('../../.claude-plugin/plugin.json', import.meta.url), 'utf8')) as { version: string }

const logFile = () => join(sandbox().root, 'log')
const logged = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [])
const v2 = (env: Record<string, string>, prompt = 'hi') =>
  runRelay({ agent: v2Agent, prompt, cwd: sandbox().work, env: { RELAY_ACP: '2', ...env } })
const USAGE = { totalTokens: 5, inputTokens: 3, outputTokens: 2 }

test('with RELAY_ACP=2 the relay opens with a v2 initialize: its name, the plugin version, and the questions it can show', async () => {
  const log = logFile()
  const run = await v2({ FAKE_LOG: log })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(
    logged(log)[0],
    `init ${JSON.stringify({ info: { name: 'via', version: plugin.version }, capabilities: { elicitation: { form: {}, url: {} } } })}`,
  )
})

test('with RELAY_ACP=2 a harness that answers ACP v1 is an error that says so', async () => {
  const run = await runRelay({ agent: v1Agent, prompt: 'hi', cwd: sandbox().work, env: { RELAY_ACP: '2', FAKE_ECHO: '1' } })
  assert.equal(run.status, 1)
  assert.deepEqual(run.events, [{ relay: 'error', message: 'this harness answered ACP v1, but via expected v2' }])
})

for (const late of [false, true])
  test(`the agent's idle ends the turn and the run is done, its reply ${late ? 'after' : 'before'} the idle`, async () => {
    const log = logFile()
    const run = await v2({ FAKE_LOG: log, ...(late ? { FAKE_LATE: '1' } : {}) })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle', 'done'])
    assert.equal(answer(run.events), 'echo hi')
    assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'end_turn' })
    assert.deepEqual(idles(run.events), [{ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE }])
    assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'close'])
  })

test('a message the agent reports again after its idle, already inserted before it, does not hold the run open', async () => {
  const run = await v2({ FAKE_LATE: '1', FAKE_RESEND: '1' })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle', 'done'])
})

test('a message sent while the agent works goes to it at once, into the running turn, not after it', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'first',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'insert', FAKE_LOG: log, RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send('second')
  assert.equal(await run.exited, 0, run.stderr)
  assert.ok(logged(log).includes('prompt second while running'), logged(log).join('\n'))
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'steered', 'idle', 'done'])
  assert.equal(answer(run.events), 'holding then second')
})

test("a message the agent holds past the turn's idle and inserts after it gets its own turn, and the run waits for that turn", async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const release = join(b.root, 'release')
  execFileSync('mkfifo', [release])
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'defer', FAKE_LOG: log, FAKE_RELEASE: release, RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'first')
  run.send('later')
  await run.until((line) => get(line, 'update', 'messageId') === 'm2')
  await run.until(() => outline(run.events).filter((step) => step === 'running').length === 2)
  const releasing = openSync(release, 'r+')
  writeSync(releasing, 'go')
  const status = await run.exited
  closeSync(releasing)
  assert.equal(status, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'steered', 'idle', 'running', 'idle', 'done'])
  assert.equal(answer(run.events), 'firstecho later')
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'prompt later while running', 'close'])
})

test('a message that arrives while the finished run closes its session is dropped, and the run still ends done', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const trace = join(b.root, 'trace.jsonl')
  const closing = join(b.root, 'closing')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: {
      RELAY_ACP: '2',
      FAKE_CLOSE: 'inbox',
      FAKE_CLOSING: closing,
      FAKE_LOG: log,
      FAKE_TRACE: trace,
      RELAY_TRACE: trace,
      RELAY_STEER: 'prompt',
    },
  })
  await created(closing, run.exited)
  run.send('a message sent just as it finished')
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle', 'done'])
  assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'end_turn' })
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'close'])
})

const askedAsync = async (mode = 'async') => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const release = join(b.root, 'release')
  execFileSync('mkfifo', [release])
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_ASK: mode, FAKE_LOG: log, FAKE_RELEASE: release, RELAY_STEER: 'prompt', RELAY_ASYNC_ASKS: 'codex' },
    backstopMs: 10_000,
  })
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  await run.until((line) => get(line, 'update', 'state') === 'idle')
  const asked = relayEvent(run.events, 'question')
  assert.ok(asked)
  return { run, log, release, id: asked.id }
}

test('a question the agent leaves open past its idle keeps the run going until it is answered, and the turn the answer starts ends it', async () => {
  const { run, log, release, id } = await askedAsync()
  run.send({ question: id, answer: { action: 'accept', content: { target: 'staging' } } })
  await run.until(() => outline(run.events).filter((step) => step === 'running').length === 2)
  const releasing = openSync(release, 'r+')
  writeSync(releasing, 'go')
  const status = await run.exited
  closeSync(releasing)
  assert.equal(status, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'question', 'idle', 'running', 'idle', 'done'])
  assert.deepEqual(relayEventsNamed(run.events, 'question_closed'), [])
  assert.equal(answer(run.events), 'askedgot staging')
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'replied accept', 'answered', 'close'])
})

test('an answer that reaches the agent while its turn still runs joins that turn, and the run ends at its idle', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_ASK: 'early', FAKE_LOG: log, RELAY_STEER: 'prompt', RELAY_ASYNC_ASKS: 'codex' },
    backstopMs: 10_000,
  })
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  const asked = relayEvent(run.events, 'question')
  assert.ok(asked)
  run.send({ question: asked.id, answer: { action: 'accept', content: { target: 'staging' } } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'question', 'idle', 'done'])
  assert.equal(answer(run.events), 'asked got staging')
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'answered', 'close'])
})

test('a question the agent withdraws after its idle is closed, and the run settles on that idle', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = await runRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_ASK: 'withdraw', FAKE_LOG: log, RELAY_STEER: 'prompt', RELAY_ASYNC_ASKS: 'codex' },
    backstopMs: 10_000,
  })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'question', 'idle', 'question_closed', 'done'])
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'replied cancel', 'close'])
})

test('a decline of a question the agent left open starts no turn, so the run settles on the idle before it, after the decline reaches the agent', async () => {
  const { run, log, id } = await askedAsync()
  run.send({ question: id, answer: { action: 'decline' } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'question', 'idle', 'done'])
  assert.equal(answer(run.events), 'asked')
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'replied decline', 'close'])
})

for (const mode of ['child', 'url', 'form'])
  test(`${mode === 'child' ? "an async question from a nested agent's session" : mode === 'url' ? 'a link question' : 'a form question not delivered async'} left open does not hold the run past its idle`, async () => {
    const b = sandbox()
    const log = join(b.root, 'log')
    const run = await runRelay({
      agent: v2Agent,
      prompt: 'hi',
      cwd: b.work,
      env: { RELAY_ACP: '2', FAKE_ASK: mode, FAKE_LOG: log, RELAY_STEER: 'prompt', RELAY_ASYNC_ASKS: 'codex' },
      backstopMs: 10_000,
    })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'question', 'idle', 'question_closed', 'done'])
    assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'close', 'replied cancel'])
  })

test('an interrupt closes a question the agent left open, and the run goes on as after any interrupt', async () => {
  const { run, log, id } = await askedAsync()
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), [
    'session',
    'steered',
    'running',
    'question',
    'idle',
    'question_closed',
    'interrupted',
    'steered',
    'running',
    'idle',
    'done',
  ])
  assert.deepEqual(relayEventsNamed(run.events, 'question_closed'), [{ relay: 'question_closed', id }])
  assert.equal(answer(run.events), 'askedecho stop')
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'cancel', 'replied cancel', 'prompt stop', 'close'])
})

test('a prompt the agent refuses is one error Claude reads, from one idle line, with no relay error line', async () => {
  const run = await v2({ FAKE_TURN: 'refuse' })
  assert.equal(run.status, 1)
  assert.equal(relayEvent(run.events, 'error'), undefined)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'idle'])
  assert.deepEqual(
    idles(run.events).map((idle) => get(idle, 'error')),
    [{ code: -32603, message: "Internal error: You've hit your usage limit. Try again at 10:04 PM." }],
  )
  assert.deepEqual(
    readByClaude(run.events).filter((norm) => norm.k === 'error'),
    [{ k: 'error', message: "Internal error: You've hit your usage limit. Try again at 10:04 PM." }],
  )
})

test("an agent's idle that ends in error is one error Claude reads, then done, and the run fails", async () => {
  const run = await v2({ FAKE_TURN: 'error' })
  assert.equal(run.status, 1)
  assert.equal(relayEvent(run.events, 'error'), undefined)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle', 'done'])
  assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'error' })
  assert.deepEqual(
    readByClaude(run.events).filter((norm) => norm.k === 'error'),
    [{ k: 'error', message: 'the model is overloaded' }],
  )
})

const interrupted = async (env: Record<string, string>) => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'hang', FAKE_LOG: log, RELAY_STEER: 'prompt', ...env },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'cancel', 'prompt stop', 'close'])
  assert.equal(answer(run.events), 'holdingecho stop')
  return run.events
}

test("an interrupt cancels the turn; after its idle, with its usage, the relay says interrupted and sends the interrupt's text", async () => {
  const events = await interrupted({})
  assert.deepEqual(outline(events), ['session', 'steered', 'running', 'idle', 'interrupted', 'steered', 'running', 'idle', 'done'])
  assert.deepEqual(idles(events)[0], { sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled', usage: USAGE })
  assert.deepEqual(
    readByClaude(events)
      .filter((norm) => norm.k === 'usage' || norm.k === 'interrupted')
      .map((norm) => (norm.k === 'usage' ? norm.usage.output : norm.k)),
    [2, 'interrupted', 2],
  )
})

test('an interrupt cancels the terminals and tool calls the cancelled idle lists as cancellable, before it says interrupted', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'background', FAKE_LOG: log, RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(logged(log).slice(1), [
    'new',
    'prompt hi',
    'cancel',
    'terminal/cancel t-cancel',
    'tool_call/cancel c-cancel',
    'prompt stop',
    'close',
  ])
  const lines = run.events.map((event) => String(get(event, 'update', 'title') ?? get(event, 'relay')))
  assert.deepEqual(
    lines.slice(lines.indexOf('stopping t-cancel')).filter((line) => /^(stopping |interrupted|steered|done)/.test(line)),
    ['stopping t-cancel', 'stopping c-cancel', 'interrupted', 'steered', 'done'],
  )
})

test('an interrupt whose cancels the agent never answers still says interrupted and sends its text', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'background', FAKE_CANCEL: 'hang', FAKE_LOG: log, RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ interrupt: 'stop' })
  await run.until((line) => get(line, 'relay') === 'interrupted')
  await run.until((line) => get(line, 'relay') === 'done')
  assert.equal(await run.exited, 0, run.stderr)
  assert.ok(logged(log).includes('terminal/cancel t-cancel'))
  assert.ok(logged(log).includes('prompt stop'))
})

const stoppedAfter = async (env: Record<string, string>, act: (run: ReturnType<typeof startRelay>) => unknown) => {
  const log = logFile()
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: sandbox().work,
    env: { RELAY_ACP: '2', FAKE_LOG: log, RELAY_STEER: 'prompt', ...env },
  })
  await run.until((line) => answer([line]) === 'holding')
  await act(run)
  assert.equal(await run.exited, 0, run.stderr)
  return logged(log).filter((line) => line.startsWith('prompt '))
}

test("a stop while an interrupt waits for its cancels ends the run: the interrupt's text is never sent", async () => {
  const prompts = await stoppedAfter({ FAKE_TURN: 'background', FAKE_CANCEL: 'again' }, async (run) => {
    run.send({ interrupt: 'more' })
    await run.until((line) => get(line, 'update', 'title') === 'stopping c-cancel')
    run.send({ stop: true })
  })
  assert.deepEqual(prompts, ['prompt hi'])
})

test('a message that arrives after a stop is never sent', async () => {
  const prompts = await stoppedAfter({ FAKE_TURN: 'hang' }, (run) => {
    run.send({ stop: true })
    run.send('more')
  })
  assert.deepEqual(prompts, ['prompt hi'])
})

const withHelper = async (env: Record<string, string> = {}) => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const release = join(b.root, 'release')
  execFileSync('mkfifo', [release])
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'helper', FAKE_LOG: log, FAKE_RELEASE: release, RELAY_STEER: 'prompt', ...env },
    backstopMs: 10_000,
  })
  await run.until(() => idles(run.events).length === 2)
  await run.until((line) => get(line, 'update', 'sessionUpdate') === 'subagent_update')
  return { run, log, release }
}

const freed = async ({ run, release }: Pick<Awaited<ReturnType<typeof withHelper>>, 'run' | 'release'>) => {
  const releasing = openSync(release, 'r+')
  writeSync(releasing, 'go')
  const status = await run.exited
  closeSync(releasing)
  return status
}

for (const [what, env, exit, stop, said] of [
  ['ends its turn', {}, 0, 'end_turn', 'started'],
  ['fails its turn', { FAKE_HELPER_STOP: 'error' }, 1, 'error', 'started'],
  ['ends its turn, and takes another to report,', { FAKE_HELPER: 'reports' }, 0, 'end_turn', 'started reported'],
  ['ends its turn, and leaves a server of the helper running,', { FAKE_HELPER: 'server' }, 0, 'end_turn', 'started'],
] as const)
  test(`a run whose agent ${what} while a helper works waits for the helper, and for no terminal`, async () => {
    const helped = await withHelper(env)
    assert.equal(await freed(helped), exit, helped.run.stderr)
    assert.deepEqual(logged(helped.log).slice(1), ['new', 'prompt hi', 'helper finished', 'close'])
    assert.deepEqual(relayEvent(helped.run.events, 'done'), { relay: 'done', stopReason: stop })
    assert.equal(answer(helped.run.events), said)
  })

test('a message sent while the run waits for a helper runs at once, and the helper goes on', async () => {
  const helped = await withHelper()
  helped.run.send('more')
  await helped.run.until(() => answer(helped.run.events) === 'startedecho more')
  assert.equal(await freed(helped), 0, helped.run.stderr)
  assert.deepEqual(logged(helped.log).slice(1), ['new', 'prompt hi', 'prompt more', 'helper finished', 'close'])
})

test('an interrupt sent while the run waits for a helper stops the helper and runs at once', async () => {
  const { run, log } = await withHelper()
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'startedecho stop')
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'cancel s2', 'helper cancelled', 'prompt stop', 'close'])
})

test("an interrupt stops a helper's own helper too", async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const env = { RELAY_ACP: '2', FAKE_TURN: 'nested', FAKE_LOG: log, RELAY_STEER: 'prompt' }
  const run = startRelay({ agent: v2Agent, prompt: 'hi', cwd: b.work, env, backstopMs: 12_000 })
  await run.until(() => idles(run.events).length === 1)
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'cancel s2', 'cancel s3', 'prompt stop', 'close'])
})

test("a run whose background helper ended in the agent's last turn still waits for the turn that reports it", async () => {
  const b = sandbox()
  const release = join(b.root, 'release')
  execFileSync('mkfifo', [release])
  const env = { RELAY_ACP: '2', FAKE_TURN: 'reports', FAKE_RELEASE: release }
  const run = startRelay({ agent: v2Agent, prompt: 'hi', cwd: b.work, env, backstopMs: 12_000 })
  await run.until(() => idles(run.events).length === 1)
  assert.equal(await freed({ run, release }), 0, run.stderr)
  assert.equal(answer(run.events), 'reported')
})

test('a helper the agent lost sight of does not hold the run', async () => {
  const run = await v2({ FAKE_TURN: 'lost' })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'end_turn' })
})

test('an interrupt that cancels a message before its turn starts, while a helper works, still runs', async () => {
  const { run, log } = await withHelper({ FAKE_HELPER: 'held', FAKE_HOLD: '1' })
  run.send('more')
  await run.until(() => logged(log).includes('held more'))
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'startedecho stop')
})

test('an idle repeated with nothing new since the last one ends nothing: the run waits for the turn it sent', async () => {
  const events = await interrupted({ FAKE_REPEAT: '1' })
  assert.deepEqual(outline(events), ['session', 'steered', 'running', 'idle', 'interrupted', 'steered', 'idle', 'running', 'idle', 'done'])
})

test('a message the agent still holds when an interrupt cancels it is dropped, not a failure, and the run goes on', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'hang', FAKE_HOLD: '1', FAKE_LOG: log, RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send('later')
  await run.until((line) => get(line, 'update', 'title') === 'held later')
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), [
    'session',
    'steered',
    'running',
    'steered',
    'idle',
    'interrupted',
    'steered',
    'running',
    'idle',
    'done',
  ])
  assert.deepEqual(logged(log).slice(1), ['new', 'prompt hi', 'prompt later', 'held later', 'cancel', 'prompt stop', 'close'])
  assert.equal(relayEvent(run.events, 'error'), undefined)
})

test('a resume asks for no replay; one the agent no longer has is a lost session, and another failure an error', async () => {
  const log = logFile()
  const resumed = await v2({ RELAY_SESSION: 's1', FAKE_LOG: log })
  assert.equal(resumed.status, 0, resumed.stderr)
  assert.deepEqual(logged(log).slice(1, 2), ['resume s1 replayFrom=null'])
  assert.deepEqual(outline(resumed.events), ['idle', 'session', 'steered', 'running', 'idle', 'done'])
  const lost = await v2({ RELAY_SESSION: 's1', FAKE_LOST: 'code' })
  assert.equal(lost.status, 1)
  assert.deepEqual(relayEvent(lost.events, 'session_lost'), { relay: 'session_lost', message: 'gone away' })
  const failed = await v2({ RELAY_SESSION: 's1', FAKE_LOST: 'other' })
  assert.equal(failed.status, 1)
  assert.equal(relayEvent(failed.events, 'session_lost'), undefined)
  assert.match(String(relayEvent(failed.events, 'error')?.message), /^could not resume the session: Internal error: disk on fire/)
})

for (const acp of ['1', '2'])
  test(`over ACP v${acp}, RELAY_FORK opens a copy of that session and runs in the copy`, async () => {
    const log = logFile()
    const env = { RELAY_FORK: 's-source', FAKE_FORK: '1', FAKE_ECHO: '1', FAKE_LOG: log }
    const run = acp === '2' ? await v2(env) : await runRelay({ agent: v1Agent, prompt: 'hi', cwd: sandbox().work, env })
    assert.equal(run.status, 0, run.stderr)
    assert.ok(logged(log).includes('fork s-source'))
    assert.ok(!logged(log).includes('new'))
    assert.equal(relayEvent(run.events, 'session')?.sessionId, 's1')
  })

test('a fork that would run in the folder of its source, not the one it was started in, is refused before it is made', async () => {
  const log = logFile()
  const run = await v2({ RELAY_FORK: 's-source', RELAY_FORK_FOLDER: '/repo-wt', FAKE_FORK: '1', FAKE_LOG: log })
  assert.equal(run.status, 1)
  assert.match(
    String(relayEvent(run.events, 'error')?.message),
    /^this harness runs a fork in the folder of the agent it copies, \/repo-wt, not \/.+: start a new agent here without the fork line$/,
  )
  assert.ok(!logged(log).some((line) => line.startsWith('fork')))
})

test('a fork the agent does not offer, or whose source is gone, is an error that says so', async () => {
  const log = logFile()
  const unoffered = await v2({ RELAY_FORK: 's-source', FAKE_LOG: log })
  assert.equal(unoffered.status, 1)
  assert.equal(relayEvent(unoffered.events, 'error')?.message, 'the agent offers no way to fork a session')
  assert.ok(!logged(log).includes('new'))
  const gone = await v2({ RELAY_FORK: 's-source', FAKE_FORK: 'gone' })
  assert.equal(gone.status, 1)
  assert.match(String(relayEvent(gone.events, 'error')?.message), /^could not fork the session: gone away/)
})

test('a new session the agent refuses is an error event, not a crash: not signed in when it needs a login', async () => {
  const unsigned = await v2({ FAKE_NEW: 'auth' })
  assert.equal(unsigned.status, 1)
  assert.doesNotMatch(unsigned.stderr, /RequestError|at Connection/)
  assert.deepEqual(relayEvent(unsigned.events, 'error'), {
    relay: 'error',
    message: "the agent is not signed in (Authentication required): sign in with the harness's own CLI, then try again.",
  })
  const failed = await v2({ FAKE_NEW: 'other' })
  assert.equal(failed.status, 1)
  assert.match(String(relayEvent(failed.events, 'error')?.message), /^could not start a session: Internal error: disk on fire/)
  const server = await v2({ FAKE_NEW: 'server' })
  assert.equal(relayEvent(server.events, 'error')?.message, 'could not start a session: workspace path does not exist')
  const expired = await v2({ RELAY_SESSION: 's1', FAKE_LOST: 'auth' })
  assert.equal(expired.status, 1)
  assert.equal(relayEvent(expired.events, 'session_lost'), undefined)
  assert.equal(
    relayEvent(expired.events, 'error')?.message,
    "the agent is not signed in (Authentication required): sign in with the harness's own CLI, then try again.",
  )
})

test("the mode is the option in the 'mode' category; model and options are set by id, a boolean as a boolean, and the mode again after", async () => {
  const log = logFile()
  const run = await v2({
    FAKE_OPTIONS: '1',
    FAKE_LOG: log,
    RELAY_AGENT_MODE: 'agent-full-access',
    RELAY_MODEL: 'gpt-6.1-sol',
    RELAY_OPTIONS: JSON.stringify({ 'fast-mode': 'true' }),
    RELAY_CONFIG: JSON.stringify({ reasoning_effort: 'high' }),
  })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(logged(log).slice(1, 7), [
    'new',
    'set approval=agent-full-access:id',
    'set model=gpt-6.1-sol:id',
    'set fast-mode=true:boolean',
    'set reasoning_effort=high:id',
    'set approval=agent-full-access:id',
  ])
  assert.deepEqual(relayEvent(run.events, 'model'), { relay: 'model', name: 'gpt-6-luna' })
})

test('a mode, model or option the agent refuses, or cannot take, fails the run before its prompt, saying why', async () => {
  const cases: [Record<string, string>, string][] = [
    [
      { FAKE_OPTIONS: '1', FAKE_REFUSE: '1', RELAY_AGENT_MODE: 'yolo' },
      'the agent refused mode yolo: Invalid params: no approval yolo here',
    ],
    [
      { FAKE_OPTIONS: 'nomode', RELAY_AGENT_MODE: 'agent-full-access' },
      'the agent refused mode agent-full-access: it offers no mode option',
    ],
    [{ FAKE_OPTIONS: '1', FAKE_REFUSE: '1', RELAY_MODEL: 'gpt-9' }, 'the agent refused model gpt-9: Invalid params: no model gpt-9 here'],
    [
      { FAKE_OPTIONS: '1', RELAY_OPTIONS: JSON.stringify({ 'fast-mode': 'on' }) },
      'the agent offers fast-mode true, false for gpt-6-luna, not on',
    ],
    [
      { FAKE_OPTIONS: '1', RELAY_CONFIG: JSON.stringify({ reasoning_effort: 'ultra' }) },
      'the agent offers reasoning_effort low, medium, high for gpt-6-luna, not ultra',
    ],
  ]
  for (const [env, message] of cases) {
    const run = await v2(env)
    assert.equal(run.status, 1)
    assert.deepEqual(relayEvent(run.events, 'error'), { relay: 'error', message })
    assert.equal(relayEvent(run.events, 'steered'), undefined)
  }
})

for (const [subject, title, command] of [
  ['tool_call', 'rm -rf build', 'rm -rf build'],
  ['tool_call_id', 'rm -rf build', 'rm -rf build'],
  ['tool_call_done', 'Run a command', undefined],
  ['command', 'Run a command', 'rm -rf build'],
  ['none', 'Run a command', undefined],
] as const)
  test(`a permission request with ${subject === 'none' ? 'no subject' : `a ${subject} subject`} reaches the plugin as an ask, and its answer the agent`, async () => {
    const b = sandbox()
    const run = startRelay({
      agent: v2Agent,
      prompt: 'hi',
      cwd: b.work,
      env: { RELAY_ACP: '2', FAKE_TURN: 'ask', FAKE_SUBJECT: subject, RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' },
    })
    await run.until((line) => relayEvent([line], 'ask') !== undefined)
    const ask = relayEvent(run.events, 'ask')
    assert.ok(ask)
    assert.deepEqual(
      { title: ask.title, kind: ask.kind, command: ask.command },
      { title, kind: subject === 'none' || subject === 'tool_call_done' ? 'other' : 'execute', command },
    )
    run.send({ answer: ask.id, optionId: 'allow_once' })
    assert.equal(await run.exited, 0, run.stderr)
    assert.equal(answer(run.events), 'chose allow_once')
  })

test('an interrupt answers a permission request the agent still waits on as cancelled, so its turn ends and the interrupt runs', async () => {
  const b = sandbox()
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'ask', FAKE_SUBJECT: 'none', RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const first = relayEvent(run.events, 'ask')
  run.send({ interrupt: 'stop' })
  const second = await run.until((line) => {
    const ask = relayEvent([line], 'ask')
    return ask !== undefined && ask.id !== first?.id
  })
  run.send({ answer: relayEvent([second], 'ask')?.id ?? '', optionId: 'allow_once' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'chose cancelledchose allow_once')
  assert.equal(relayEventsNamed(run.events, 'interrupted').length, 1)
})

test('a v2 permission request by id alone is not filled from another session: v2 remembers only its own session’s tool calls', async () => {
  const box = sandbox()
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: box.work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'ask', FAKE_SUBJECT: 'tool_call_other_session', RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.deepEqual(
    { title: ask.title, kind: ask.kind, command: ask.command },
    { title: 'Run a command', kind: 'other', command: undefined },
  )
  run.send({ answer: ask.id, optionId: 'allow_once' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'chose allow_once')
})

test('RELAY_POLICY applies to a v2 permission request as to a v1 one', async () => {
  for (const [policy, chose] of [
    ['allow', 'chose allow_once'],
    ['deny', 'chose reject_once'],
  ] as const) {
    const run = await v2({ FAKE_TURN: 'ask', FAKE_SUBJECT: 'command', RELAY_POLICY: policy })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(answer(run.events), chose)
  }
})

for (const [policy, steer] of [
  ['deny', 'steering'],
  ['ask', undefined],
] as const)
  test(`a request the relay refuses itself (${policy}${steer ? '' : ', no one to ask'}) that ends the turn sends the agent on: Claude sees one turn, and no steer`, async () => {
    const log = logFile()
    const run = await v2({ FAKE_LOG: log, FAKE_TURN: 'escalate', RELAY_POLICY: policy, ...(steer ? { RELAY_STEER: steer } : {}) })
    assert.equal(run.status, 0, run.stderr)
    const prompts = logged(log).filter((line) => line.startsWith('prompt '))
    assert.equal(prompts.length, 2)
    assert.equal(prompts[0], 'prompt hi')
    assert.match(prompts[1] ?? '', /refused: gh pr diff 7\. .*Do not ask for it again\. .*final answer/)
    assert.ok(logged(log).includes('picked cancel'))
    assert.deepEqual(stopReasons(run.events), ['end_turn'])
    assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'end_turn' })
    assert.equal(relayEventsNamed(run.events, 'steered').length, 1)
    assert.match(answer(run.events), /^I will check it\.echo Your request/)
  })

test('the relay sends an agent on after its own refusals at most three times, then the run ends as the agent left it', async () => {
  const log = logFile()
  const run = await v2({ FAKE_LOG: log, FAKE_TURN: 'escalate', FAKE_ESCALATIONS: '9', RELAY_POLICY: 'deny' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(logged(log).filter((line) => line.startsWith('prompt ')).length, 4)
  assert.deepEqual(stopReasons(run.events), ['cancelled'])
  assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'cancelled' })
})

test("a refusal that lands while the run is stopping doesn't send the agent on", async () => {
  const log = logFile()
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: sandbox().work,
    env: { RELAY_ACP: '2', FAKE_LOG: log, FAKE_TURN: 'escalate-on-cancel', RELAY_POLICY: 'deny' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ stop: true })
  await run.exited
  assert.ok(logged(log).includes('picked cancel'))
  assert.deepEqual(
    logged(log).filter((line) => line.startsWith('prompt ')),
    ['prompt hi'],
  )
})

test("a stop after the relay held back a refused turn's idle still prints that idle", async () => {
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: sandbox().work,
    env: { RELAY_ACP: '2', FAKE_TURN: 'escalate', FAKE_LATE: '1', FAKE_HOLD_RESPONSE: '1', RELAY_POLICY: 'deny' },
  })
  await run.until((line) => JSON.stringify(line).includes('holding the response'))
  run.send({ stop: true })
  await run.exited
  assert.deepEqual(stopReasons(run.events), ['cancelled'])
})

test("a refusal the person chose ends the turn as it did: the relay doesn't send the agent on", async () => {
  const log = logFile()
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: sandbox().work,
    env: { RELAY_ACP: '2', FAKE_LOG: log, FAKE_TURN: 'escalate', RELAY_POLICY: 'ask', RELAY_STEER: 'steering' },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  run.send({ answer: ask.id, optionId: 'cancel' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(
    logged(log).filter((line) => line.startsWith('prompt ')),
    ['prompt hi'],
  )
  assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'cancelled' })
})

test("an image in a v2 agent message is saved to RELAY_FILES, and printed with the file's path in place of its bytes", async () => {
  const files = join(sandbox().root, 'files')
  const run = await v2({ FAKE_TURN: 'image', RELAY_FILES: files })
  assert.equal(run.status, 0, run.stderr)
  const message = updates(run.events).find(SessionUpdate.isAgentMessage)
  const image = message?.content?.[0]
  assert.equal(get(image, 'data'), '')
  const saved = String(get(image, '_meta', 'relay', 'saved'))
  assert.ok(saved.startsWith(`${files}/`) && saved.endsWith('.png'), saved)
  assert.deepEqual(readFileSync(saved), Buffer.from(PNG, 'base64'))
})

const POOLS = [
  {
    poolId: 'plan',
    label: 'Plan usage',
    state: 'available',
    meters: [{ meterId: 'seven_day', label: 'Weekly limit', usedPercent: 51.6, window: 'P7D', resetsAt: '2026-12-17T01:00:01.000Z' }],
  },
]

test('a one-shot relay, whose stdin is empty, still finishes its work', async () => {
  const run = startRelay({
    agent: v2Agent,
    prompt: '',
    writes: 0,
    cwd: sandbox().work,
    env: { RELAY_ACP: '2', RELAY_QUOTA: '1', FAKE_QUOTA: 'ready' },
  })
  run.end()
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(relayEvent(run.events, 'quota'), { relay: 'quota', pools: POOLS })
})

test('RELAY_QUOTA prints the pools a v2 agent reports, and opens no session for them', async () => {
  const log = logFile()
  const run = await v2({ RELAY_QUOTA: '1', FAKE_QUOTA: 'ready', FAKE_LOG: log }, '')
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(relayEvent(run.events, 'quota'), { relay: 'quota', pools: POOLS })
  assert.deepEqual(logged(log).slice(1), ['quota'])
})

test('RELAY_QUOTA=session opens a session for an agent that has no pools before one, then asks again', async () => {
  const log = logFile()
  const run = await v2({ RELAY_QUOTA: 'session', FAKE_QUOTA: 'session', FAKE_LOG: log }, '')
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(relayEvent(run.events, 'quota'), { relay: 'quota', pools: POOLS })
  assert.deepEqual(logged(log).slice(1), ['quota', 'new', 'quota'])
})

test('RELAY_SESSION_META goes with every session the relay opens: a new one, a resumed one, and one for quota', async () => {
  const meta = JSON.stringify({ harness: { quiet: true } })
  for (const [how, opened] of [
    [{}, 'new'],
    [{ RELAY_SESSION: 's1' }, 'resume s1 replayFrom=null'],
    [{ RELAY_QUOTA: 'session', FAKE_QUOTA: 'session' }, 'new'],
  ] as const) {
    const log = logFile()
    const run = await v2({ ...how, RELAY_SESSION_META: meta, FAKE_LOG: log }, 'RELAY_QUOTA' in how ? '' : 'hi')
    assert.equal(run.status, 0, run.stderr)
    const said = logged(log)
    assert.equal(said[said.indexOf(opened) + 1], `meta ${meta}`)
  }
})

test('RELAY_QUOTA=1 reports an empty list as it is: only RELAY_QUOTA=session opens a session', async () => {
  const log = logFile()
  const run = await v2({ RELAY_QUOTA: '1', FAKE_QUOTA: 'session', FAKE_LOG: log }, '')
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(relayEvent(run.events, 'quota'), { relay: 'quota', pools: [] })
  assert.deepEqual(logged(log).slice(1), ['quota'])
})

test('RELAY_QUOTA fails by name when the agent offers no quota, or its read fails', async () => {
  const none = await v2({ RELAY_QUOTA: '1' }, '')
  assert.equal(none.status, 1)
  assert.equal(relayEvent(none.events, 'error')?.message, 'the agent reports no quota over ACP')
  const broken = await v2({ RELAY_QUOTA: '1', FAKE_QUOTA: 'broken' }, '')
  assert.equal(broken.status, 1)
  assert.match(String(relayEvent(broken.events, 'error')?.message), /^could not read the quota: .*usage service is down/)
  const odd = await v2({ RELAY_QUOTA: 'yes', FAKE_QUOTA: 'ready' }, '')
  assert.equal(odd.status, 1)
  assert.equal(relayEvent(odd.events, 'error')?.message, 'RELAY_QUOTA must be 1 or session, not yes')
})

test('RELAY_DELETE asks a v2 agent to archive or delete the session, as it offers', async () => {
  for (const [offer, how] of [
    ['archive', 'archived'],
    ['delete', 'deleted'],
  ] as const) {
    const log = logFile()
    const run = await v2({ RELAY_DELETE: 's9', FAKE_DELETE: offer, FAKE_LOG: log }, '')
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(relayEvent(run.events, 'forgotten'), { relay: 'forgotten', sessionId: 's9', how })
    assert.deepEqual(logged(log).slice(1), [`${offer} s9`])
  }
})

test("a question marked async under a key the harness's spec does not name does not hold the run past its idle", async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const run = await runRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: b.work,
    env: { RELAY_ACP: '2', FAKE_ASK: 'async', FAKE_LOG: log, RELAY_STEER: 'prompt' },
    backstopMs: 10_000,
  })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'question', 'idle', 'question_closed', 'done'])
})
