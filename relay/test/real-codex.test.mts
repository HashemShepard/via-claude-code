import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { SessionUpdate } from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { codexAcp, codexBox, otherModel, skip } from './support/codex-box.mts'
import {
  execCommandResponse,
  type FakeModel,
  functionCallResponse,
  hang,
  type ModelRequest,
  startFakeModel,
  textResponse,
} from './support/fake-model.mts'
import { readByClaude } from './support/read-events.mts'
import {
  alive,
  answer,
  created,
  get,
  notifications,
  outline,
  type Printed,
  relayEvent,
  runRelay,
  send,
  sessionOf,
  sleeping,
  spoken,
  startRelay,
  stopReasons,
  toolCalls,
  updates,
} from './support/relay-run.mts'

let fake: FakeModel
beforeEach(async () => {
  fake = await startFakeModel()
})
afterEach(async () => {
  await fake.close()
})

const box = (features: string[] = []) => codexBox(fake.baseUrl, features)
type Box = ReturnType<typeof box>

const codex = (b: Box, prompt: string, env: Record<string, string> = {}) =>
  runRelay({ agent: ['node', codexAcp], prompt, cwd: b.work, env: { ...b.env, ...env } })

const said = (n: number, role: string) =>
  (fake.requests[n]?.input ?? []).filter((i) => i.type === 'message' && i.role === role).map((i) => JSON.stringify(i.content))

test('a scripted answer arrives as the answer, and the run ends done', { skip }, async () => {
  const b = box()
  fake.enqueue(textResponse('PO', 'NG'))
  const run = await codex(b, 'Reply with only the word PONG.')
  assert.equal(run.status, 0, run.stderr)
  assert.equal(answer(run.events), 'PONG')
  assert.equal(relayEvent(run.events, 'model')?.name, 'gpt-5.5')
  assert.equal(relayEvent(run.events, 'done')?.stopReason, 'end_turn')
  assert.deepEqual(fake.unexpected, [])
})

test('a scripted shell command arrives as a tool call with its output, and Codex hands the output back', { skip }, async () => {
  const b = box()
  fake.enqueue(execCommandResponse('call_shell', { cmd: 'echo shell-ok' }), textResponse('ran it'))
  const run = await codex(b, 'Run echo shell-ok.', { RELAY_AGENT_MODE: 'agent-full-access', RELAY_POLICY: 'allow' })
  assert.equal(run.status, 0, run.stderr)
  const [call] = toolCalls(run.events)
  assert.equal(call?.toolCallId, 'call_shell')
  assert.equal(call?.kind, 'execute')
  assert.equal(get(call, 'rawInput', 'command'), 'echo shell-ok')
  assert.deepEqual(
    readByClaude(run.events).filter((norm) => norm.k === 'called'),
    [{ k: 'called', id: 'call_shell', output: 'shell-ok', failed: false }],
  )
  assert.equal(answer(run.events), 'ran it')
  const output = fake.requests[1]?.input?.find((i) => i.type === 'function_call_output' && i.call_id === 'call_shell')
  assert.match(JSON.stringify(output), /shell-ok/)
  assert.deepEqual(fake.unexpected, [])
})

test('a follow-up resumes the session, and Codex sends the model the earlier turn', { skip }, async () => {
  const b = box()
  fake.enqueue(textResponse('PONG'))
  const first = await codex(b, 'Reply with only the word PONG.')
  assert.equal(first.status, 0, first.stderr)
  const sessionId = sessionOf(first.events)
  fake.enqueue(textResponse('You said PONG.'))
  const second = await codex(b, 'What did you reply?', { RELAY_SESSION: sessionId })
  assert.equal(second.status, 0, second.stderr)
  assert.equal(sessionOf(second.events), sessionId)
  assert.deepEqual(spoken(second.events), { replayed: '', answered: 'You said PONG.' })
  assert.match(said(1, 'user').join(), /Reply with only the word PONG\./)
  assert.match(said(1, 'assistant').join(), /PONG/)
  assert.match(said(1, 'user').join(), /What did you reply\?/)
})

test('a session resumed with its model in CODEX_CONFIG reopens on that model, so Codex warns of no switch', { skip }, async () => {
  const b = box()
  const chosen = otherModel(b.env)
  const model = { RELAY_MODEL: chosen }
  const switched = (events: Printed[]) =>
    updates(events).flatMap((u) => (u.sessionUpdate === 'notice' && /recorded with model/.test(String(u.title)) ? [u.title] : []))
  fake.enqueue(textResponse('PONG'), textResponse('AGAIN'), textResponse('ONCE MORE'))
  const first = await codex(b, 'Reply with only the word PONG.', model)
  assert.equal(first.status, 0, first.stderr)
  const resumed = { ...model, RELAY_SESSION: sessionOf(first.events) }
  const bare = await codex(b, 'Again.', resumed)
  assert.equal(bare.status, 0, bare.stderr)
  assert.equal(switched(bare.events).length, 1)
  const named = await codex(b, 'Once more.', { ...resumed, CODEX_CONFIG: JSON.stringify({ model: chosen }) })
  assert.equal(named.status, 0, named.stderr)
  assert.deepEqual(switched(named.events), [])
  assert.equal(relayEvent(named.events, 'model')?.name, chosen)
  assert.equal(answer(named.events), 'ONCE MORE')
})

test('an interrupt cancels the turn and runs its text next, in the same session', { skip }, async () => {
  const b = box()
  fake.enqueue(hang(), textResponse('REDIRECTED'))
  const run = startRelay({
    agent: ['node', codexAcp],
    prompt: 'Think for a long time.',
    cwd: b.work,
    env: { ...b.env, RELAY_INBOX: b.inbox },
  })
  await fake.requested(1, run.exited)
  send(b.inbox, { interrupt: 'Stop. Reply with only the word REDIRECTED.' })
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(outline(run.events), [
    'session',
    'model',
    'steered',
    'running',
    'idle',
    'interrupted',
    'steered',
    'running',
    'idle',
    'done',
  ])
  assert.deepEqual(stopReasons(run.events), ['cancelled', 'end_turn'])
  assert.equal(answer(run.events), 'REDIRECTED')
  assert.match(JSON.stringify(fake.requests.at(-1)?.input), /Stop\. Reply with only the word REDIRECTED\./)
})

test("Codex's own question reaches the relay as a form, and the person's choice reaches the model", { skip }, async () => {
  const b = box(['default_mode_request_user_input = true'])
  const question = {
    id: 'target',
    header: 'Target',
    question: 'Which target?',
    options: [
      { label: 'staging', description: 'safe' },
      { label: 'production', description: 'live' },
    ],
  }
  fake.enqueue(functionCallResponse('call_q', 'request_user_input', { questions: [question] }))
  fake.enqueue(textResponse('DONE'))
  const run = startRelay({ agent: ['node', codexAcp], prompt: 'go', cwd: b.work, env: { ...b.env, RELAY_INBOX: b.inbox } })
  await run.until((line) => relayEvent([line], 'question') !== undefined)
  const asked = relayEvent(run.events, 'question')
  assert.equal(asked?.mode, 'form')
  const choices = get(asked, 'requestedSchema', 'properties', 'target', 'oneOf')
  assert.ok(Array.isArray(choices))
  assert.deepEqual(
    choices.slice(0, 2).map((c) => get(c, 'const')),
    ['staging', 'production'],
  )
  send(b.inbox, { question: asked?.id, answer: { action: 'accept', content: { target: 'production' } } })
  assert.equal(await run.exited, 0, run.stderr)
  const output = (fake.requests[1]?.input ?? []).find((i) => i.type === 'function_call_output' && i.call_id === 'call_q')
  assert.deepEqual(JSON.parse(String(get(output, 'output'))), { answers: { target: { answers: ['production'] } } })
  assert.deepEqual(fake.unexpected, [])
})

const SPAWN = 'Reply with only the word KESTREL.'
const FOLLOWUP = 'Now reply with only the word OSPREY.'

test("a subagent's task and a follow-up sent while it works reach the relay as messages to it, each from both sides", {
  skip,
}, async () => {
  const b = box(['multi_agent = true'])
  let release = () => {}
  const followedUp = new Promise<void>((resolve) => {
    release = resolve
  })
  const users = (body: ModelRequest) => JSON.stringify((body.input ?? []).filter((i) => i.type === 'message' && i.role === 'user'))
  const agent = (body: ModelRequest) => {
    const spawned = (body.input ?? []).find((i) => i.type === 'function_call_output' && i.call_id === 'spawn')
    return spawned ? String((JSON.parse(String((spawned as { output?: unknown }).output)) as { agent_id?: unknown }).agent_id) : ''
  }
  for (let i = 0; i < 20; i++)
    fake.enqueue(async (body) => {
      if (users(body).includes(SPAWN)) {
        if (users(body).includes(FOLLOWUP)) return textResponse('OSPREY')
        await followedUp
        return textResponse('KESTREL')
      }
      const outputs = (body.input ?? []).filter((item) => item.type === 'function_call_output').length
      const target = agent(body)
      if (outputs === 0) return functionCallResponse('spawn', 'spawn_agent', { message: SPAWN }, 'multi_agent_v1')
      if (outputs === 1) return functionCallResponse('followup', 'send_input', { target, message: FOLLOWUP }, 'multi_agent_v1')
      if (outputs === 2) {
        release()
        return functionCallResponse('wait', 'wait_agent', { targets: [target] }, 'multi_agent_v1')
      }
      return textResponse('DONE')
    })
  const run = await codex(b, 'Delegate this.')
  assert.equal(run.status, 0, run.stderr)
  const root = sessionOf(run.events)
  const child = updates(run.events).find(SessionUpdate.isSubagentUpdate)?.sessionId
  assert.equal(typeof child, 'string')
  const views = notifications(run.events).flatMap(({ sessionId, update: u }) =>
    u.sessionUpdate === 'session_message' && u.content
      ? [{ session: sessionId, id: u.messageId, to: u.recipientSessionId, from: u.senderMessageId, text: get(u, 'content', '0', 'text') }]
      : [],
  )
  const inSession = (session: string | undefined) => views.filter((view) => view.session === session).map(({ id: _, ...view }) => view)
  const [spawn, followup] = views.filter((view) => view.session === root)
  assert.deepEqual(inSession(root), [
    { session: root, to: child, from: undefined, text: SPAWN },
    { session: root, to: child, from: undefined, text: FOLLOWUP },
  ])
  assert.deepEqual(inSession(child), [
    { session: child, to: child, from: spawn?.id, text: SPAWN },
    { session: child, to: child, from: followup?.id, text: FOLLOWUP },
  ])
  assert.equal(views.length, 4)
  assert.equal(answer(run.events.filter((e) => !('sessionId' in e) || e.sessionId === root)), 'DONE')
})

async function sleepingRun(b: Box, seconds: number, env: Record<string, string>) {
  const pidFile = join(b.work, 'sleep.pid')
  fake.enqueue(execCommandResponse('call_sleep', { cmd: sleeping(seconds, pidFile) }), textResponse('REDIRECTED'))
  const run = startRelay({
    agent: ['node', codexAcp],
    prompt: 'Sleep.',
    cwd: b.work,
    env: { ...b.env, RELAY_AGENT_MODE: 'agent-full-access', RELAY_POLICY: 'allow', ...env },
  })
  await created(pidFile, run.exited)
  const pid = Number(readFileSync(pidFile, 'utf8'))
  assert.equal(alive(pid), true)
  return { run, pid }
}

test('a shell command an interrupt leaves running ends with the run, leaving no process behind', { skip }, async () => {
  const b = box()
  const { run, pid } = await sleepingRun(b, 41.7, { RELAY_INBOX: b.inbox })
  send(b.inbox, { interrupt: 'Stop. Reply with only the word REDIRECTED.' })
  await run.until((line) => get(line, 'relay') === 'interrupted')
  assert.equal(alive(pid), false)
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(
    stopReasons(run.events).filter((stop) => stop !== undefined),
    ['cancelled', 'end_turn'],
  )
  assert.equal(relayEvent(run.events, 'done')?.stopReason, 'end_turn')
  assert.match(JSON.stringify(fake.requests.at(-1)?.input), /Stop\. Reply with only the word REDIRECTED\./)
  assert.equal(answer(run.events), 'REDIRECTED')
})

test('RELAY_DELETE has Codex delete the session, so resuming it afterwards finds it lost', { skip }, async () => {
  const b = box()
  fake.enqueue(textResponse('PONG'))
  const first = await codex(b, 'Reply with only the word PONG.')
  assert.equal(first.status, 0, first.stderr)
  const sessionId = sessionOf(first.events)
  const deleted = await codex(b, '', { RELAY_DELETE: sessionId })
  assert.equal(deleted.status, 0, deleted.stderr)
  assert.deepEqual(relayEvent(deleted.events, 'forgotten'), { relay: 'forgotten', sessionId, how: 'deleted' })
  const again = await codex(b, 'What did you reply?', { RELAY_SESSION: sessionId })
  assert.equal(again.status, 1)
  assert.deepEqual(relayEvent(again.events, 'session_lost'), { relay: 'session_lost', message: `Session not found: ${sessionId}` })
})
