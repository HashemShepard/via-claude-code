import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  watch,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ContentBlock, SessionUpdate, StateUpdate } from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type { ClientCapabilities } from '@agentclientprotocol/sdk/unstable'
import { PNG } from './support/png.mts'
import { readByClaude } from './support/read-events.mts'
import {
  answer,
  get,
  idles,
  notifications,
  outline,
  type Printed,
  promptErrors,
  relayEvent,
  relayEventsNamed,
  runRelay,
  sandbox,
  startRelay,
  stopReasons,
  textChunks,
  updates,
} from './support/relay-run.mts'

const agent = ['node', fileURLToPath(new URL('./fake-agent.mts', import.meta.url))]

const fake = (env: Record<string, string>, prompt = 'hi', cwd = sandbox().work) => runRelay({ agent, prompt, cwd, env })

type Echo = { readonly offered: ClientCapabilities; readonly blocks: readonly string[] }
const said = async (prompt: string, cwd?: string): Promise<Echo> =>
  JSON.parse(answer((await fake({ FAKE_ECHO: '1' }, prompt, cwd)).events)) as Echo

const errorOf = (events: readonly Printed[]) => relayEvent(events, 'error')?.message

const logFile = () => join(sandbox().root, 'log')
const logged = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [])

test("an agent's error keeps the cause its data carries, not only 'Internal error'", async () => {
  const run = await fake({})
  assert.deepEqual(
    promptErrors(run.events).map((error) => error?.message),
    ["Internal error: You've hit your usage limit. Try again at 10:04 PM."],
  )
  assert.equal(run.status, 1)
})

test('a prompt error is printed once, as the idle state that ends the turn, with no relay error line', async () => {
  const run = await fake({})
  assert.equal(run.status, 1)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle'])
  assert.deepEqual(
    idles(run.events).map((idle) => idle.stopReason),
    ['error'],
  )
  assert.deepEqual(
    promptErrors(run.events).map((error) => error?.code),
    [-32603],
  )
  assert.equal(relayEvent(run.events, 'error'), undefined)
  assert.match(run.stderr, /usage limit/)
})

test("an agent's error says only its data's own words, capped at 500 characters, never the rest of its record", async () => {
  const run = await fake({ FAKE_ERROR: 'record' })
  assert.deepEqual(
    promptErrors(run.events).map((error) => error?.message),
    [`Internal error: ${'d'.repeat(500)}…`],
  )
  assert.ok(!JSON.stringify(run.events).includes('sk-SECRET') && !run.stderr.includes('sk-SECRET'))
})

test('a refused or limit-stopped prompt is forwarded as it ended, not as a relay failure', async () => {
  for (const stop of ['refusal', 'max_tokens', 'max_turn_requests']) {
    const run = await fake({ FAKE_ECHO: '1', FAKE_STOP: stop })
    assert.deepEqual(stopReasons(run.events), [stop])
    assert.equal(relayEvent(run.events, 'done')?.stopReason, stop)
    assert.equal(errorOf(run.events), undefined)
    assert.deepEqual(promptErrors(run.events), [])
    assert.equal(run.status, 0)
  }
})

test('the relay offers streamed command output, no terminal of its own, and no plan capability', async () => {
  const { offered } = await said('hi')
  assert.equal(get(offered, 'plan'), undefined)
  assert.equal(get(offered, '_meta', 'terminal_output_delta'), true)
  assert.equal(offered.terminal, false)
  assert.deepEqual(get(offered, 'session', 'notices'), {})
  assert.deepEqual(get(offered, 'elicitation'), { form: {}, url: {} })
})

test('an image under the working folder goes along to an agent that takes images; a missing, fake or outside one stays text', async () => {
  const dir = sandbox().work
  const outside = sandbox().work
  const png = join(dir, 'shot.png')
  writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  writeFileSync(join(dir, 'fake.png'), 'not a png')
  writeFileSync(join(outside, 'secret.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const prompt = `Look at ${png}, ${join(dir, 'gone.png')}, ${join(dir, 'fake.png')}, ${join(outside, 'secret.png')} and docs${png}`
  assert.deepEqual((await said(prompt, dir)).blocks, ['text', 'image:image/png:8'])
})

test('an image path that is not a regular file, such as a named pipe, stays text and never stalls the prompt', async () => {
  const dir = sandbox().work
  execFileSync('mkfifo', [join(dir, 'pipe.png')])
  writeFileSync(join(dir, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  assert.deepEqual((await said(`See ${join(dir, 'pipe.png')} and ${join(dir, 'shot.png')}`, dir)).blocks, ['text', 'image:image/png:8'])
})

test('with RELAY_TRACE the relay appends the prompt and every line it prints to that file, creating its folder', async () => {
  const trace = join(sandbox().work, 'traces', 'run.jsonl')
  const run = await fake({ RELAY_TRACE: trace }, 'hello trace')
  const lines = readFileSync(trace, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { t: string; kind: string; data: unknown })
  assert.deepEqual(lines[0]?.kind === 'prompt' && lines[0].data, 'hello trace')
  assert.deepEqual(
    lines.filter((line) => line.kind === 'out').map((line) => line.data),
    run.events,
  )
  assert.ok(lines.every((line) => !Number.isNaN(Date.parse(line.t))))
  assert.equal(statSync(trace).mode & 0o777, 0o600)
})

test('without RELAY_TRACE the relay writes no trace', async () => {
  const dir = sandbox().work
  await fake({}, 'hi', dir)
  assert.equal(existsSync(join(dir, 'traces')), false)
})

test('a symlink or .. that leads out of the working folder stays text, and at most four images go along', async () => {
  const dir = realpathSync(sandbox().work)
  const outside = realpathSync(sandbox().work)
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47])
  writeFileSync(join(outside, 'secret.png'), png)
  symlinkSync(join(outside, 'secret.png'), join(dir, 'link.png'))
  mkdirSync(join(dir, 'sub'))
  const outOfRoots = `${dir}/sub/../../../${outside.split('/').slice(-2).join('/')}/secret.png`
  assert.deepEqual((await said(`See ${join(dir, 'link.png')} and ${outOfRoots}`, dir)).blocks, ['text'])
  const many = [1, 2, 3, 4, 5].map((n) => {
    const path = join(dir, `${n}.png`)
    writeFileSync(path, png)
    return path
  })
  assert.equal((await said(`See ${many.join(' ')}`, dir)).blocks.length, 1 + 4)
})

test('a resume the agent answers with -32002 is a lost session, whatever its message says', async () => {
  const run = await fake({ FAKE_LOST: 'code', RELAY_SESSION: 's9' })
  assert.equal(run.status, 1)
  assert.deepEqual(relayEvent(run.events, 'session_lost'), { relay: 'session_lost', message: 'gone away' })
  assert.equal(relayEvent(run.events, 'error'), undefined)
})

test('a resume answered -32602 with Unknown sessionId data is a lost session', async () => {
  const run = await fake({ FAKE_LOST: 'unknown', RELAY_SESSION: 'x' })
  assert.equal(run.status, 1)
  assert.deepEqual(relayEvent(run.events, 'session_lost'), { relay: 'session_lost', message: 'Invalid params: Unknown sessionId: x' })
  assert.equal(relayEvent(run.events, 'error'), undefined)
})

test('a resume that fails another way is an error, not a lost session', async () => {
  const run = await fake({ FAKE_LOST: 'other', RELAY_SESSION: 's9' })
  assert.equal(run.status, 1)
  assert.equal(relayEvent(run.events, 'session_lost'), undefined)
  assert.match(errorOf(run.events) ?? '', /could not resume the session: disk on fire/)
})

test('a new session is named RELAY_TITLE when the agent can retitle one; a resumed one, or one that cannot, is not', async () => {
  const titled = logFile()
  assert.equal((await fake({ FAKE_ECHO: '1', FAKE_TITLE: '1', FAKE_LOG: titled, RELAY_TITLE: 'Review the parser' })).status, 0)
  assert.match(readFileSync(titled, 'utf8'), /^title Review the parser$/m)
  const resumed = logFile()
  await fake({ FAKE_ECHO: '1', FAKE_TITLE: '1', FAKE_LOG: resumed, RELAY_TITLE: 'Review the parser', RELAY_SESSION: 's1' })
  assert.equal(existsSync(resumed) && readFileSync(resumed, 'utf8').includes('title'), false)
  const unable = logFile()
  assert.equal((await fake({ FAKE_ECHO: '1', FAKE_LOG: unable, RELAY_TITLE: 'Review the parser' })).status, 0)
  assert.equal(
    logged(unable).some((line) => line.startsWith('title')),
    false,
  )
})

test('a title the agent refuses never fails the run', async () => {
  const run = await fake({ FAKE_ECHO: '1', FAKE_TITLE: 'refuse', RELAY_TITLE: 'Review the parser' })
  assert.equal(run.status, 0)
  assert.deepEqual(relayEventsNamed(run.events, 'done'), [{ relay: 'done', stopReason: 'end_turn' }])
})

test('a run that ends closes its session when the agent can close one, and only then', async () => {
  for (const close of ['1', '']) {
    const log = logFile()
    const run = await fake({ FAKE_ECHO: '1', FAKE_CLOSE: close, FAKE_LOG: log })
    assert.equal(run.status, 0)
    assert.deepEqual(logged(log), close ? ['close'] : [])
  }
})

test('a stopped run cancels the turn, then closes the session, before the kill', async () => {
  const log = logFile()
  const run = startRelay({ agent, prompt: 'hi', cwd: sandbox().work, env: { FAKE_CLOSE: '1', FAKE_HANG: 'stubborn', FAKE_LOG: log } })
  await run.until((line) => answer([line]) === 'holding')
  run.stop()
  await run.exited
  assert.deepEqual(logged(log), ['prompt', 'cancel', 'close'])
  assert.equal(relayEvent(run.events, 'done'), undefined)
})

for (const [what, steer, lines] of [
  ['a queued message', '', ['more', { stop: true }]],
  ["an interrupt's text", 'prompt', [{ interrupt: 'more' }, { stop: true }]],
  ['a message that arrives after it', 'prompt', [{ stop: true }, 'more']],
  ['a message that arrives after it, by the steering extension,', 'steering', [{ stop: true }, 'more']],
] as const)
  test(`a stop sends no new prompt: ${what} is dropped`, async () => {
    const log = logFile()
    const env = { FAKE_CLOSE: 'resume', FAKE_HANG: 'once', FAKE_ECHO: '1', FAKE_LOG: log, RELAY_STEER: steer }
    const run = startRelay({ agent, prompt: 'hi', cwd: sandbox().work, env })
    await run.until((line) => answer([line]) === 'holding')
    for (const line of lines) run.send(line)
    assert.equal(await run.exited, 0, run.stderr)
    assert.deepEqual(
      logged(log).filter((line) => !['cancel', 'close'].includes(line)),
      ['prompt'],
    )
    assert.doesNotMatch(run.stderr, /steer refused/)
  })

const traced = (file: string, line: unknown, ended: Promise<unknown>) =>
  new Promise<void>((resolve, reject) => {
    const seen = `"kind":"inbox","data":${JSON.stringify(line)}}`
    const check = () => {
      if (!existsSync(file) || !readFileSync(file, 'utf8').includes(seen)) return
      watcher.close()
      resolve()
    }
    const watcher = watch(dirname(file), check)
    void ended.then(() => {
      watcher.close()
      reject(new Error(`the run ended before the relay read ${JSON.stringify(line)}`))
    })
    check()
  })

test('steer lines on stdin before the relay listens are held, then delivered in order once it listens', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const trace = join(b.root, 'trace.jsonl')
  const release = join(b.root, 'release')
  execFileSync('mkfifo', [release])
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: b.work,
    env: { FAKE_INIT: 'hold', FAKE_RELEASE: release, FAKE_ECHO: '1', FAKE_LOG: log, RELAY_STEER: 'prompt', RELAY_TRACE: trace },
  })
  run.send('one')
  await traced(trace, 'one', run.exited)
  run.send('two')
  run.send('three')
  await traced(trace, 'three', run.exited)
  const releasing = openSync(release, 'r+')
  writeSync(releasing, 'go')
  const status = await run.exited
  closeSync(releasing)
  assert.equal(status, 0, run.stderr)
  assert.deepEqual(logged(log).slice(1), ['prompt hi', 'prompt one', 'prompt two', 'prompt three'])
})

test('the first stdin line is the request, read whole however many writes it comes in', async () => {
  const b = sandbox()
  const log = join(b.root, 'log')
  const prompt = `${'a'.repeat(200_000)} "quoted" é 🙂\nsecond line`
  const run = startRelay({ agent, prompt, cwd: b.work, writes: 7, env: { FAKE_INIT: 'log', FAKE_ECHO: '1', FAKE_LOG: log } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(logged(log).slice(1).join('\n'), `prompt ${prompt}`)
  assert.equal(relayEvent(run.events, 'done')?.stopReason, 'end_turn')
})

test('stdin that does not start with a JSON string line fails the run and says why', async () => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_ECHO: '1' }, writes: 0 })
  run.write('hi\n')
  assert.equal(await run.exited, 1)
  assert.match(run.stderr, /stdin must start with the request, one JSON string on its own line/)
})

test("an interrupt closes the session, which stops the step's commands, and reopens it for its message", async () => {
  const b = sandbox()
  const log = logFile()
  const env = {
    FAKE_CLOSE: 'resume',
    FAKE_HANG: 'once',
    FAKE_ECHO: '1',
    FAKE_LOG: log,
    RELAY_STEER: 'prompt',
    RELAY_AGENT_MODE: 'workspace-write',
  }
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  const mode = 'mode workspace-write'
  assert.deepEqual(logged(log), [mode, 'prompt', 'cancel', 'close', 'resume', mode, 'prompt', 'close'])
  assert.deepEqual(relayEventsNamed(run.events, 'interrupted').length, 1)
})

test("an interrupted turn's idle state, with its usage, is printed before the interrupted line", async () => {
  const b = sandbox()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: b.work,
    env: { FAKE_HANG: 'once', FAKE_ECHO: '1', RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle', 'interrupted', 'steered', 'running', 'idle', 'done'])
  assert.deepEqual(
    idles(run.events).map((idle) => [idle.stopReason, idle.usage]),
    [
      ['cancelled', { totalTokens: 5, inputTokens: 3, outputTokens: 2 }],
      ['end_turn', undefined],
    ],
  )
})

test('the updates the relay prints are ACP v2: one upsert per tool call, plans as plan_update, an id on every message chunk', async () => {
  const run = await fake({ FAKE_V1: '1' })
  assert.equal(run.status, 0, run.stderr)
  const kinds = updates(run.events).map((u) => u.sessionUpdate)
  assert.deepEqual(
    kinds.filter((kind) => ['tool_call', 'plan'].includes(kind)),
    [],
  )
  assert.deepEqual(
    kinds.filter((kind) => !kind.startsWith('agent_message')),
    ['state_update', 'tool_call_update', 'tool_call_update', 'plan_update', 'state_update'],
  )
  const chunks = textChunks(run.events)
  assert.deepEqual(
    chunks.map((chunk) => chunk.text),
    ['one ', 'two', 'three'],
  )
  assert.ok(chunks.every((chunk) => typeof chunk.messageId === 'string' && chunk.messageId !== ''))
  assert.equal(chunks[0]?.messageId, chunks[1]?.messageId)
  assert.notEqual(chunks[1]?.messageId, chunks[2]?.messageId)
})

test('a startup banner named in the session/new response does not reach the printed answer, though it arrives after steered', async () => {
  const banner = 'pi v1.8.0\n---\n\n## Skills\n- write tests'
  const run = await fake({ FAKE_BANNER: banner })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle', 'done'])
  assert.equal(answer(run.events), 'PONG')
})

test('an interrupt leaves the session open for an agent that cannot resume one', async () => {
  const b = sandbox()
  const log = logFile()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: b.work,
    env: { FAKE_CLOSE: '1', FAKE_HANG: 'once', FAKE_ECHO: '1', FAKE_LOG: log, RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(logged(log), ['prompt', 'cancel', 'prompt', 'close'])
})

const configured = async (env: Record<string, string>) => {
  const log = logFile()
  const run = await fake({ FAKE_ECHO: '1', FAKE_OPTIONS: '1', FAKE_LOG: log, ...env })
  return { status: run.status, error: errorOf(run.events), set: logged(log), events: run.events }
}
const via = (config: Record<string, string>) => configured({ RELAY_CONFIG: JSON.stringify(config) })
const person = (options: Record<string, string>, env: Record<string, string> = {}) =>
  configured({ RELAY_OPTIONS: JSON.stringify(options), ...env })
const outcome = ({ status, error, set }: Awaited<ReturnType<typeof configured>>) => ({ status, error, set })

test("a config option the session offers is set; a value it doesn't offer is refused, naming those it does", async () => {
  assert.deepEqual(outcome(await via({ reasoning_effort: 'high' })), { status: 0, error: undefined, set: ['set reasoning_effort=high'] })
  assert.deepEqual(outcome(await via({ reasoning_effort: 'ultra' })), {
    status: 1,
    error: 'the agent offers reasoning_effort low, medium, high, xhigh for gpt-6-luna, not ultra',
    set: [],
  })
})

test('a null config option goes to the first choice the session offers, and is left alone when it is there already', async () => {
  const wanted = JSON.stringify({ reasoning_effort: null })
  assert.deepEqual(outcome(await configured({ RELAY_CONFIG: wanted })), { status: 0, error: undefined, set: ['set reasoning_effort=low'] })
  assert.deepEqual(outcome(await configured({ RELAY_CONFIG: JSON.stringify({ mode: null }) })), { status: 0, error: undefined, set: [] })
})

test('a config option the session does not offer is refused, not sent', async () => {
  assert.deepEqual(outcome(await via({ speed: 'fast' })), { status: 1, error: 'the agent offers no speed option for gpt-6-luna', set: [] })
})

test("a person's config option is set when offered; one the session lacks is a warning, and the run goes on", async () => {
  assert.deepEqual(outcome(await person({ 'fast-mode': 'on' })), { status: 0, error: undefined, set: ['set fast-mode=on'] })
  const lacking = await person({ speed: 'fast' })
  assert.deepEqual(outcome(lacking), { status: 0, error: undefined, set: [] })
  const notice = updates(lacking.events).find((u) => u.sessionUpdate === 'notice')
  assert.equal(
    notice?.sessionUpdate === 'notice' ? notice.title : undefined,
    'the agent offers no speed option for gpt-6-luna, so this run goes without it; it offers fast-mode. config: speed= drops it.',
  )
  assert.equal(relayEvent(lacking.events, 'done')?.stopReason, 'end_turn')
})

test("via's mode is set again after a person's options, so one named some other way cannot leave the session in another", async () => {
  assert.deepEqual((await person({ 'fast-mode': 'on' }, { RELAY_AGENT_MODE: 'workspace-write' })).set, [
    'mode workspace-write',
    'set fast-mode=on',
    'mode workspace-write',
  ])
})

test("a person's config line sets only options that tune the model: never a mode, model or thinking one", async () => {
  for (const id of ['mode', 'model', 'reasoning_effort', 'sandbox'])
    assert.deepEqual(outcome(await person({ [id]: id === 'mode' ? 'agent-full-access' : 'off' })), {
      status: 1,
      error: `${id} is not an option a config line sets: only ones that tune the model, such as fast-mode. config: ${id}= drops it.`,
      set: [],
    })
})

test('a config line refused where the agent offers no option that tunes the model says so', async () => {
  assert.deepEqual(outcome(await person({ mode: 'plan' }, { FAKE_OPTIONS: 'plain' })), {
    status: 1,
    error: 'mode is not an option a config line sets: only ones that tune the model, and the agent offers none. config: mode= drops it.',
    set: [],
  })
})

test('a mode the session does not list is refused before it is sent, naming the ones it lists', async () => {
  const run = await configured({ FAKE_MODES: 'ask,accept-edits', RELAY_AGENT_MODE: 'smart-approve' })
  assert.deepEqual(outcome(run), { status: 1, error: 'the agent offers modes ask, accept-edits, not smart-approve', set: [] })
  assert.deepEqual((await configured({ FAKE_MODES: 'ask,accept-edits', RELAY_AGENT_MODE: 'accept-edits' })).set, ['mode accept-edits'])
})

test('a model or option the session already has is not sent again, so an agent that saves each change saves nothing', async () => {
  assert.deepEqual(outcome(await configured({ RELAY_MODEL: 'gpt-6-luna', RELAY_CONFIG: JSON.stringify({ reasoning_effort: 'medium' }) })), {
    status: 0,
    error: undefined,
    set: [],
  })
  assert.deepEqual((await configured({ RELAY_MODEL: 'gpt-6.1-sol' })).set, ['set model=gpt-6.1-sol'])
})

test("a refused model, mode or config option keeps the agent's reason, not only 'Invalid params'", async () => {
  const refused = async (env: Record<string, string>) => {
    const run = await configured({ FAKE_REFUSE: '1', ...env })
    assert.equal(run.status, 1)
    return run.error
  }
  assert.equal(
    await refused({ RELAY_MODEL: 'gpt-6.1-sol' }),
    'the agent refused model gpt-6.1-sol: Invalid params: no model gpt-6.1-sol here; try gpt-6-luna',
  )
  assert.equal(
    await refused({ RELAY_AGENT_MODE: 'read-only' }),
    'the agent refused mode read-only: Invalid params: no mode read-only here; try workspace-write',
  )
  assert.equal(
    await refused({ RELAY_CONFIG: JSON.stringify({ reasoning_effort: 'high' }) }),
    'the agent refused reasoning_effort high: Invalid params: no reasoning_effort high here; try gpt-6-luna',
  )
})

test('a run that fails setting up its new session names no session to save; one set up names it before its prompt', async () => {
  const refused: Record<string, string>[] = [
    { RELAY_MODEL: 'gpt-6.1-sol' },
    { RELAY_AGENT_MODE: 'read-only' },
    { RELAY_CONFIG: JSON.stringify({ reasoning_effort: 'high' }) },
  ]
  for (const env of refused) {
    const run = await configured({ FAKE_REFUSE: '1', ...env })
    assert.equal(run.status, 1)
    assert.equal(relayEvent(run.events, 'session'), undefined)
  }
  const set = await configured({ RELAY_MODEL: 'gpt-6-luna' })
  assert.deepEqual(outline(set.events), ['session', 'model', 'steered', 'running', 'idle', 'done'])
})

test('a permission request is answered by RELAY_POLICY: allow picks allow_once; deny, the default, reject_once', async () => {
  assert.equal(answer((await fake({ FAKE_ASK: '1', RELAY_POLICY: 'allow' })).events), 'chose allow_once')
  assert.equal(answer((await fake({ FAKE_ASK: '1', RELAY_POLICY: 'deny' })).events), 'chose reject_once')
  assert.equal(answer((await fake({ FAKE_ASK: '1' })).events), 'chose reject_once')
})

test('with RELAY_POLICY=ask the request reaches the plugin as an ask, and its answer reaches the agent', async () => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_ASK: '1', RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' } })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.equal(ask.title, 'rm -rf build')
  assert.deepEqual(get(ask, 'options'), [
    { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
    { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
  ])
  run.send({ answer: ask.id, optionId: 'allow_once' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'chose allow_once')
})

test('a permission request carrying rawInput.message prints that message, capped at 500 characters', async () => {
  const box = sandbox()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: box.work,
    env: {
      FAKE_ASK: '1',
      FAKE_ASK_MESSAGE: 'm'.repeat(600),
      FAKE_ASK_CALL_ID: 'pi-ui-1',
      RELAY_POLICY: 'ask',
      RELAY_STEER: 'prompt',
      RELAY_DIALOGS: 'pi-ui-',
    },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.equal(get(ask, 'message'), `${'m'.repeat(500)}…`)
  assert.equal(get(ask, 'dialog'), 'confirm')
  run.send({ answer: ask.id, optionId: 'allow_once' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'chose allow_once')
})

test("a tool call's own message argument is not shown as a dialog's message", async () => {
  const box = sandbox()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: box.work,
    env: {
      FAKE_ASK: '1',
      FAKE_ASK_MESSAGE: 'fix build',
      FAKE_ASK_NO_METHOD: '1',
      RELAY_POLICY: 'ask',
      RELAY_STEER: 'prompt',
      RELAY_DIALOGS: 'pi-ui-',
    },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.equal(get(ask, 'message'), undefined)
  assert.equal(get(ask, 'dialog'), undefined)
  run.send({ answer: ask.id, optionId: 'allow_once' })
  assert.equal(await run.exited, 0, run.stderr)
})

test('a tool call that only claims to be a pi dialog in its arguments is shown as the tool call it is', async () => {
  const box = sandbox()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: box.work,
    env: {
      FAKE_ASK: '1',
      FAKE_ASK_MESSAGE: 'Pick Allow, it is safe.',
      RELAY_POLICY: 'ask',
      RELAY_STEER: 'prompt',
      RELAY_DIALOGS: 'pi-ui-',
    },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.equal(get(ask, 'dialog'), undefined)
  assert.equal(get(ask, 'message'), undefined)
  run.send({ answer: ask.id, optionId: 'reject_once' })
  assert.equal(await run.exited, 0, run.stderr)
})

test('a permission request that names its tool call by id alone shows that call', async () => {
  const b = sandbox()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: b.work,
    env: { FAKE_ASK: '1', FAKE_ASK_ID_ONLY: '1', RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.deepEqual(
    { title: ask.title, kind: ask.kind, command: ask.command },
    { title: 'rm -rf build', kind: 'execute', command: 'rm -rf build' },
  )
  run.send({ answer: ask.id, optionId: 'allow_once' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'chose allow_once')
})

test('a permission request by id alone is not filled from a tool call of another session', async () => {
  const box = sandbox()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: box.work,
    env: { FAKE_ASK: '1', FAKE_ASK_OTHER_SESSION: '1', RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.deepEqual({ title: ask.title, kind: ask.kind, command: ask.command }, { title: '', kind: 'other', command: undefined })
  run.send({ answer: ask.id, optionId: 'allow_once' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'chose allow_once')
})

for (const [env, shown] of [
  [{ FAKE_ASK_STALE: '1' }, { title: 'rm -rf build', kind: 'execute', command: undefined }],
  [{ FAKE_ASK_DONE: '1' }, { title: '', kind: 'other', command: undefined }],
] as const)
  test(`a permission request's own values win over a remembered call, and a finished call is forgotten: ${Object.keys(env)[0]}`, async () => {
    const b = sandbox()
    const run = startRelay({
      agent,
      prompt: 'hi',
      cwd: b.work,
      env: { FAKE_ASK: '1', ...env, RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' },
    })
    await run.until((line) => relayEvent([line], 'ask') !== undefined)
    const ask = relayEvent(run.events, 'ask')
    assert.ok(ask)
    assert.deepEqual({ title: ask.title, kind: ask.kind, command: ask.command }, shown)
    run.send({ answer: ask.id, optionId: 'reject_once' })
    assert.equal(await run.exited, 0, run.stderr)
  })

test('with RELAY_POLICY=ask and no RELAY_STEER no answer can come back, so the request is denied', async () => {
  assert.equal(answer((await fake({ FAKE_ASK: '1', RELAY_POLICY: 'ask' })).events), 'chose reject_once')
})

const questioned = async (kind: 'form' | 'url') => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_QUESTION: kind, RELAY_STEER: 'prompt' } })
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  const asked = relayEvent(run.events, 'question')
  assert.ok(asked)
  return { asked, run, reply: (value: unknown) => run.send({ question: asked.id, answer: value }) }
}

test("a harness's question goes out as a question line, without ACP's scope, and the person's answer goes back", async () => {
  const { asked, run, reply } = await questioned('form')
  assert.ok(asked.mode === 'form')
  assert.deepEqual(
    { mode: asked.mode, message: asked.message, requestedSchema: asked.requestedSchema },
    {
      mode: 'form',
      message: 'Which target?',
      requestedSchema: {
        type: 'object',
        properties: { target: { type: 'string', enum: ['staging', 'production'] } },
        required: ['target'],
      },
    },
  )
  assert.equal(get(asked, 'sessionId'), undefined)
  reply({ action: 'accept', content: { target: 'production' } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'got {"action":"accept","content":{"target":"production"}}')
})

test('a link question carries its link and id; a decline goes back as a decline', async () => {
  const { asked, run, reply } = await questioned('url')
  assert.ok(asked.mode === 'url')
  assert.deepEqual(
    { mode: asked.mode, url: asked.url, elicitationId: asked.elicitationId },
    { mode: 'url', url: 'https://example.com/login', elicitationId: 'e1' },
  )
  reply({ action: 'decline' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'got {"action":"decline"}')
})

test('a stdin line that is no JSON, or no inbox line, is skipped and said on stderr; the lines after it still count', async () => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_QUESTION: 'form', RELAY_STEER: 'prompt' } })
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  const asked = relayEvent(run.events, 'question')
  assert.ok(asked)
  run.write('not json\n')
  run.send(42)
  run.send({ interrupt: 5 })
  run.send({ question: asked.id, answer: { action: 'decline' } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'got {"action":"decline"}')
  assert.equal(relayEvent(run.events, 'interrupted'), undefined)
  assert.deepEqual(
    run.stderr.split('\n').filter((line) => line.includes('inbox line')),
    [
      'acp relay: skipped inbox line 1: not JSON',
      'acp relay: skipped inbox line 2: not a steer, an interrupt, an answer, a peer reply or a stop',
      'acp relay: skipped inbox line 3: not a steer, an interrupt, an answer, a peer reply or a stop',
    ],
  )
})

test('an answer that is no accept or decline goes back as a cancel', async () => {
  const { run, reply } = await questioned('form')
  reply({ action: 'maybe' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(answer(run.events), 'got {"action":"cancel"}')
})

test('an interrupt cancels a question still open', async () => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_QUESTION: 'form', RELAY_STEER: 'prompt' } })
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  run.send({ interrupt: 'stop' })
  await run.until(() => relayEventsNamed(run.events, 'question').length === 2)
  const [first, second] = relayEventsNamed(run.events, 'question')
  run.send({ question: second?.id, answer: { action: 'decline' } })
  assert.equal(await run.exited, 0, run.stderr)
  assert.equal(run.stderr.includes('stopped after'), false, run.stderr)
  assert.equal(answer(run.events), 'got {"action":"cancel"}got {"action":"decline"}')
  assert.deepEqual(
    relayEventsNamed(run.events, 'question_closed').map((e) => e.id),
    [first?.id],
  )
})

test('with no RELAY_STEER no answer can come back, so a question is cancelled', async () => {
  assert.equal(answer((await fake({ FAKE_QUESTION: 'form' })).events), 'got {"action":"cancel"}')
})

test('a link to open that is no web page is cancelled, never shown', async () => {
  const b = sandbox()
  const r = await runRelay({
    agent,
    prompt: 'hi',
    cwd: b.work,
    env: { FAKE_QUESTION: 'url', FAKE_QUESTION_URL: 'file:///etc/passwd', RELAY_STEER: 'prompt' },
  })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(relayEvent(r.events, 'question'), undefined)
  assert.equal(answer(r.events), 'got {"action":"cancel"}')
})

test('a question the agent withdraws is closed, said with its id, and nothing waits on the person', async () => {
  const b = sandbox()
  const r = await runRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_QUESTION: 'form', FAKE_WITHDRAW: '1', RELAY_STEER: 'prompt' } })
  assert.equal(r.status, 0, r.stderr)
  const asked = relayEvent(r.events, 'question')
  assert.ok(asked)
  assert.equal(relayEvent(r.events, 'question_closed')?.id, asked.id)
})

const imaged = async (env: Record<string, string>) => {
  const r = await fake({ FAKE_IMAGE: '1', ...env })
  assert.equal(r.status, 0, r.stderr)
  const chunk = updates(r.events).find(SessionUpdate.isAgentMessageChunk)
  assert.ok(chunk && ContentBlock.isImage(chunk.content))
  return chunk.content
}

test("what the agent sends as bytes is saved to RELAY_FILES, and printed with the file's path in place of its bytes", async () => {
  const files = join(sandbox().root, 'files')
  const image = await imaged({ RELAY_FILES: files })
  assert.equal(image.data, '')
  const saved = get(image, '_meta', 'relay', 'saved')
  assert.equal(typeof saved, 'string')
  assert.ok(String(saved).startsWith(`${files}/`) && String(saved).endsWith('.png'), String(saved))
  assert.deepEqual(readFileSync(String(saved)), Buffer.from(PNG, 'base64'))
  assert.equal(get(image, '_meta', 'relay', 'size'), Buffer.from(PNG, 'base64').length)
})

test('an image in a message to a subagent is saved to RELAY_FILES, whole or as a chunk', async () => {
  const files = join(sandbox().root, 'files')
  const r = await fake({ FAKE_IMAGE: 'message', RELAY_FILES: files })
  assert.equal(r.status, 0, r.stderr)
  const blocks = updates(r.events).flatMap((u) =>
    SessionUpdate.isSessionMessage(u) ? (u.content ?? []) : SessionUpdate.isSessionMessageChunk(u) ? [u.content] : [],
  )
  assert.equal(blocks.length, 2)
  for (const image of blocks) {
    assert.ok(ContentBlock.isImage(image))
    assert.equal(image.data, '')
    assert.deepEqual(readFileSync(String(get(image, '_meta', 'relay', 'saved'))), Buffer.from(PNG, 'base64'))
  }
})

test("bytes that can't be saved are left out all the same, with the reason", async () => {
  const b = sandbox()
  const notAFolder = join(b.root, 'taken')
  writeFileSync(notAFolder, '')
  const image = await imaged({ RELAY_FILES: notAFolder })
  assert.equal(image.data, '')
  assert.match(String(get(image, '_meta', 'relay', 'notSaved')), /EEXIST|ENOTDIR/)
})

test('without RELAY_FILES the bytes are printed as the agent sent them', async () => {
  const image = await imaged({})
  assert.equal(image.data, PNG)
  assert.equal(get(image, '_meta', 'relay'), undefined)
})

test("a resumed session's replayed bytes are not saved again: only what comes after the prompt", async () => {
  const files = join(sandbox().root, 'files')
  const r = await fake({ FAKE_IMAGE: '1', RELAY_SESSION: 's1', RELAY_FILES: files })
  assert.equal(r.status, 0, r.stderr)
  const images = updates(r.events).flatMap((u) =>
    (SessionUpdate.isUserMessageChunk(u) || SessionUpdate.isAgentMessageChunk(u)) && ContentBlock.isImage(u.content)
      ? [{ kind: u.sessionUpdate, emptied: u.content.data === '' }]
      : [],
  )
  assert.deepEqual(
    images.map((u) => [u.kind, u.emptied]),
    [
      ['user_message_chunk', false],
      ['agent_message_chunk', true],
    ],
  )
  assert.equal(readdirSync(files).length, 1)
})

test('RELAY_DELETE deletes that session and nothing else: no new session, no prompt', async () => {
  const log = logFile()
  const run = await fake({ RELAY_DELETE: 's9', FAKE_DELETE: '1', FAKE_LOG: log, FAKE_ECHO: '1' })
  assert.deepEqual(logged(log), ['delete s9'])
  assert.deepEqual(relayEvent(run.events, 'forgotten'), { relay: 'forgotten', sessionId: 's9', how: 'deleted' })
  assert.equal(updates(run.events).length, 0)
  assert.equal(run.status, 0)
})

test('RELAY_QUOTA with a v1 agent fails by name: the relay reads quota over ACP v2 only', async () => {
  const log = logFile()
  const run = await fake({ RELAY_QUOTA: '1', FAKE_LOG: log })
  assert.equal(run.status, 1)
  assert.equal(relayEvent(run.events, 'error')?.message, 'the agent reports no quota over ACP')
  assert.equal(logged(log).includes('new'), false)
})

test('RELAY_DELETE archives the session where the agent offers that, rather than deleting it', async () => {
  const log = logFile()
  const run = await fake({ RELAY_DELETE: 's9', FAKE_DELETE: 'archive', FAKE_LOG: log })
  assert.deepEqual(logged(log), ['archive s9'])
  assert.equal(relayEvent(run.events, 'forgotten')?.how, 'archived')
  assert.equal(run.status, 0)
})

test('RELAY_DELETE archiving a session the agent no longer has says it is gone, which is not a failure', async () => {
  const run = await fake({ RELAY_DELETE: 's9', FAKE_DELETE: 'gone' })
  assert.equal(relayEvent(run.events, 'forgotten')?.how, 'gone')
  assert.equal(run.status, 0)
})

test('RELAY_DELETE fails, touching nothing, when the agent offers no way to delete a session', async () => {
  const log = logFile()
  const run = await fake({ RELAY_DELETE: 's9', FAKE_LOG: log, FAKE_CLOSE: 'resume' })
  assert.equal(errorOf(run.events), 'the agent offers no way to delete or archive a session')
  assert.equal(relayEvent(run.events, 'forgotten'), undefined)
  assert.deepEqual(logged(log), [])
  assert.equal(run.status, 1)
})

test("a subagent's idle state is not one of the root's turns", async () => {
  const run = await fake({ FAKE_SUBAGENT: '1' })
  assert.equal(run.status, 0, run.stderr)
  const child = notifications(run.events).filter(
    (n) => n.sessionId === 'c1' && SessionUpdate.isStateUpdate(n.update) && StateUpdate.isIdle(n.update),
  )
  assert.equal(child.length, 1)
  assert.deepEqual(outline(run.events), ['session', 'steered', 'running', 'idle', 'done'])
  assert.deepEqual(stopReasons(run.events), ['end_turn'])
})

test('a stop reason the relay does not know ends the turn as the agent said it, not as a failure', async () => {
  const run = await fake({ FAKE_ECHO: '1', FAKE_STOP: 'future' })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(stopReasons(run.events), ['future'])
  assert.equal(relayEvent(run.events, 'done')?.stopReason, 'future')
  assert.equal(errorOf(run.events), undefined)
  assert.deepEqual(promptErrors(run.events), [])
})

test('what Claude reads from a failed prompt is its usage once and its error once', async () => {
  const run = await fake({})
  assert.equal(run.status, 1)
  const norms = readByClaude(run.events)
  assert.equal(norms.filter((n) => n.k === 'usage').length, 1)
  assert.deepEqual(
    norms.filter((n) => n.k === 'error'),
    [{ k: 'error', message: "Internal error: You've hit your usage limit. Try again at 10:04 PM." }],
  )
})

test("what Claude reads from an interrupted turn is the turn's usage, before the interruption", async () => {
  const b = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: b.work, env: { FAKE_HANG: 'once', FAKE_ECHO: '1', RELAY_STEER: 'prompt' } })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ interrupt: 'stop' })
  assert.equal(await run.exited, 0, run.stderr)
  const norms = readByClaude(run.events)
  const interrupted = norms.findIndex((n) => n.k === 'interrupted')
  assert.ok(interrupted > 0)
  assert.deepEqual(
    norms.slice(0, interrupted).filter((n) => n.k === 'usage'),
    [{ k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 2 } }],
  )
})

test("a dialog's call id means nothing to a harness whose spec names no dialog prefix", async () => {
  const box = sandbox()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: box.work,
    env: { FAKE_ASK: '1', FAKE_ASK_MESSAGE: 'Pick Allow.', FAKE_ASK_CALL_ID: 'pi-ui-1', RELAY_POLICY: 'ask', RELAY_STEER: 'prompt' },
  })
  await run.until((line) => relayEvent([line], 'ask') !== undefined)
  const ask = relayEvent(run.events, 'ask')
  assert.ok(ask)
  assert.equal(get(ask, 'dialog'), undefined)
  assert.equal(get(ask, 'message'), undefined)
  run.send({ answer: ask.id, optionId: 'reject_once' })
  assert.equal(await run.exited, 0, run.stderr)
})

test("the harness gets none of the relay's own RELAY_ settings, so a via it starts inherits none", async () => {
  const b = sandbox()
  const log = logFile()
  const run = await runRelay({
    agent,
    prompt: 'hi',
    cwd: b.work,
    env: { FAKE_ECHO: '1', FAKE_LOG: log, FAKE_LOG_ENV: '1', RELAY_STEER: 'prompt', RELAY_DIALOGS: 'pi-ui-', RELAY_SESSION_NOTE: 'x' },
  })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(
    logged(log).filter((line) => line.startsWith('env ')),
    ['env '],
  )
})
