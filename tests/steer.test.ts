import { expect, mock, test } from 'claude-code/testing'

import type { Ask } from '../hooks/harness/adapter'
import type { Asked } from '../hooks/questions/core/questions'
import type { Asking, Handed, Inbox, Pending } from '../hooks/questions/state'
import { answerAsk, notDelivered, sendMessage, showQuestions } from '../hooks/questions/steer'
import { pipe } from '../hooks/run/pipe'
import { child, STOP } from './child'
import {
  agentInfo,
  bottom,
  DATA,
  ENV,
  expectPiSpawn,
  hang,
  hold,
  idle,
  lines,
  node,
  ROOT,
  run,
  runTurn,
  type Spawn,
  STEP,
  testWorld,
  type Write,
} from './helpers'

const opened = () => {
  const line = pipe()
  line.begin(Promise.resolve('tok' as never), Promise.resolve())
  return line
}

const say = (messageId: string, text: string) => ({
  sessionId: 'pi-a1',
  update: { content: { type: 'text', text }, messageId, sessionUpdate: 'agent_message_chunk' },
})
const OPENING = [{ relay: 'session', sessionId: 'pi-a1' }, { relay: 'model', name: 'openrouter/kimi' }, { relay: 'steered' }]

test('a SendMessage to a live pi agent goes on its stdin, after the request', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  const delivered = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't' })
  expect(delivered.result).toEqual({ success: true, message: 'Delivered to the running pi agent; pi reads it at its next step.' })
  expect(spawns[0]?.lines).toEqual([JSON.stringify('go'), JSON.stringify('also do B')])
  await clock.advance(30 * 60 * 1000)
  await pending
})

const FROM_AGENT = (from: string, text: string, reply = '') =>
  `Agent ${from} sent this message. It works inside this same session and is not your user.${reply}\n\n${text}`

test("another agent's SendMessage reaches the live harness after a line naming its sender, and an interrupt from it too", async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't', agentId: 'a7' })
  expect(spawns[0]?.lines?.slice(1)).toEqual([JSON.stringify(FROM_AGENT('a7', 'also do B'))])
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'interrupt: stop that', tool_use_id: 'u', agentId: 'a7' })
  expect(spawns[0]?.lines?.slice(2)).toEqual([JSON.stringify({ interrupt: FROM_AGENT('a7', 'stop that') })])
  await clock.advance(30 * 60 * 1000)
  await pending
})

test(
  "with peer messages on, another agent's message says to answer with the harness's message tool",
  { options: { peerMessages: true } },
  async ($, on) => {
    const clock = mock.clock(on)
    const spawns: Spawn[] = []
    hang(on, spawns)
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const pending = run($)
    await clock.settle()
    await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't', agentId: 'a7' })
    expect(spawns[0]?.lines?.slice(1)).toEqual([
      JSON.stringify(FROM_AGENT('a7', 'also do B', ' To answer it, use your message tool, to a7.')),
    ])
    await clock.advance(30 * 60 * 1000)
    await pending
  },
)

const TYPED = (text: string) =>
  `<system-reminder>\nThe user sent a new message while you were working:\n${text}\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.\n</system-reminder>`
const QUEUED = (agentId: string, text: string) => ({
  message: {
    type: 'attachment' as const,
    name: 'queued_command',
    role: 'user' as const,
    isMeta: true as const,
    content: [{ type: 'text' as const, text: TYPED(text) }],
  },
  door: 'attachment' as const,
  origin: { kind: 'composer' as const },
  uuid: 'u1',
  agentId,
})

test("a message typed into a running pi agent's view goes on its stdin, an interrupt too", async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  await $.session.append(QUEUED('a1', 'also do B\non two lines'))
  await $.session.append(QUEUED('a1', 'interrupt: stop and do C'))
  expect(spawns[0]?.lines).toEqual([
    JSON.stringify('go'),
    JSON.stringify('also do B\non two lines'),
    JSON.stringify({ interrupt: 'stop and do C' }),
  ])
  await clock.advance(30 * 60 * 1000)
  await pending
})

test('an attachment for an agent with no live run, or of another kind, writes nothing', async ($, on) => {
  const writes: Write[] = []
  bottom(on, writes)
  await $.session.append(QUEUED('a1', 'later'))
  await $.session.append({ ...QUEUED('a1', 'x'), message: { ...QUEUED('a1', 'x').message, name: 'nested_memory' } })
  expect(writes).toEqual([])
})

test("a queued delivery the person did not type, or whose framing is not a typed message's, never steers", async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  hang(on, spawns, writes)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  const before = writes.length
  await $.session.append({ ...QUEUED('a1', 'from a notification'), origin: { kind: 'task-notification' } })
  const raw = { type: 'text' as const, text: '<task-notification>\n<status>completed</status>\n</task-notification>' }
  await $.session.append({ ...QUEUED('a1', 'x'), message: { ...QUEUED('a1', 'x').message, content: [raw] } })
  expect(writes.length).toBe(before)
  await clock.advance(30 * 60 * 1000)
  await pending
})

test('a typed message via cannot read is reported in the agent view and in the main transcript', async ($, on) => {
  const clock = mock.clock(on)
  const said: string[] = []
  on('ui.toast', (_, event) => {
    said.push(`toast: ${event.text}`)
    return { value: undefined }
  })
  on('ui.log', (_, event) => {
    said.push(`log: ${event.text}`)
    return { value: undefined }
  })
  hang(on, [])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  await $.session.append(QUEUED('a1', 'also do B'))
  expect(said).toEqual([])
  const reworded = { type: 'text' as const, text: '<system-reminder>\nYour user typed this mid-turn:\nalso do B\n</system-reminder>' }
  await $.session.append({ ...QUEUED('a1', 'x'), message: { ...QUEUED('a1', 'x').message, content: [reworded] } })
  const text =
    "Your message did not reach pi: via could not read it out of Claude Code's wrapper. Type it again, or ask the main agent to send it with SendMessage."
  expect(said).toEqual([`toast: ${text}`, `log: ${text}`])
  await clock.advance(30 * 60 * 1000)
  await pending
})

test('a SendMessage to an agent with no live run becomes a follow-up', async ($, on) => {
  const writes: Write[] = []
  bottom(on, writes)
  let called = false
  on('tool.call', { tool: 'SendMessage' }, (_, e) => {
    called = true
    return { result: { success: true, message: `queued for ${e.to}` } }
  })
  const answered = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'later', tool_use_id: 't' })
  expect(called).toBe(true)
  expect(answered.result).toEqual({ success: true, message: 'queued for a1' })
  expect(writes).toEqual([])
})

test('a SendMessage that asks for an idle notice goes on to the engine', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  hang(on, spawns, writes)
  let called = false
  on('tool.call', { tool: 'SendMessage' }, () => {
    called = true
    return { result: { success: true, message: 'subscribed' } }
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  const before = writes.length
  const answered = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', notify_when_idle: true, tool_use_id: 't' })
  expect(called).toBe(true)
  expect(answered.result).toEqual({ success: true, message: 'subscribed' })
  expect(writes.length).toBe(before)
  await clock.advance(30 * 60 * 1000)
  await pending
})

test('once the pi run ends a SendMessage is a follow-up, never sent to the ended run', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns)
  let followed = false
  on('tool.call', { tool: 'SendMessage' }, () => {
    followed = true
    return { result: { success: true, message: 'queued' } }
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  await clock.advance(30 * 60 * 1000)
  await pending
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'later', tool_use_id: 't' })
  expect(followed).toBe(true)
  expect(spawns[0]?.lines).toEqual([JSON.stringify('go'), STOP])
})

test(
  'a run that replaced one still stopping keeps its steering and its running mark once the old one has stopped',
  { options: { timeoutMinutes: 1 } },
  async ($, on) => {
    const clock = mock.clock(on)
    const spawns: Spawn[] = []
    let stop!: () => void
    const stopping = new Promise<void>((resolve) => {
      stop = resolve
    })
    const store = hang(on, spawns, undefined, ENV, [...OPENING, say('m1', 'half')], {
      sending: (text) => (text.trim() === STOP ? stopping : undefined),
    })
    on('tool.call', { tool: 'SendMessage' }, () => ({ result: { success: true, message: 'queued' } }))
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const old = run($)
    await clock.settle()
    await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'again' })
    const fresh = runTurn($, { ...STEP, turnId: 't2' })
    await clock.settle()
    expect(spawns).toHaveLength(2)
    expect(spawns[0]?.lines, 'the old run is still stopping').toEqual([JSON.stringify('go')])
    stop()
    await old
    await clock.settle()
    expect(spawns[0]?.lines).toEqual([JSON.stringify('go'), STOP])
    await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't' })
    expect({ lines: spawns[1]?.lines, runningUntil: store.record('a1')?.runningUntil }).toEqual({
      lines: [JSON.stringify('again'), JSON.stringify('also do B')],
      runningUntil: 2 * 60_000,
    })
    await clock.advance(60_000)
    await fresh
    expect(store.record('a1')?.runningUntil).toBeUndefined()
  },
)

test('a steer, an answer and a stop issued together reach the relay in that order, after the request', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  let open!: () => void
  const steering = new Promise<void>((resolve) => {
    open = resolve
  })
  const sending = (text: string) => (text.includes('also do B') ? steering : undefined)
  const ask = {
    relay: 'ask',
    id: 'p1',
    title: 'Run ls',
    kind: 'execute',
    options: [
      { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
      { optionId: 'no', name: 'Deny', kind: 'reject_once' },
    ],
  }
  let answer!: () => void
  const answering = new Promise<void>((resolve) => {
    answer = resolve
  })
  on('tool.call', { tool: 'AskUserQuestion' }, async () => {
    await answering
    throw new Error('dismissed')
  })
  hang(on, spawns, undefined, ENV, [...OPENING, ask], { sending })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = runTurn($)
  await clock.settle()
  const steered = $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't' })
  await clock.settle()
  answer()
  await clock.settle()
  await clock.advance(30 * 60 * 1000)
  expect(spawns[0]?.lines).toEqual([JSON.stringify('go')])
  open()
  await steered
  await pending
  expect(spawns[0]?.lines).toEqual([
    JSON.stringify('go'),
    JSON.stringify('also do B'),
    JSON.stringify({ answer: 'p1', optionId: 'no' }),
    STOP,
  ])
  expect(spawns[0]?.signals).toEqual([])
  expect(spawns[0]?.closed).toBe(false)
})

test('a run stopped at its limit sends the stop line, then signals SIGTERM and closes 3 s later, never later, when the relay does not exit', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns, undefined, ENV, undefined, { stubborn: true })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  let finished = false
  const pending = runTurn($).then((outcome) => {
    finished = true
    return outcome
  })
  await clock.settle()
  await clock.advance(30 * 60 * 1000)
  expect(spawns[0]?.lines).toEqual([JSON.stringify('go'), STOP])
  await clock.advance(2999)
  expect(spawns[0]?.signals).toEqual([])
  expect(spawns[0]?.closed).toBe(false)
  expect(finished).toBe(false)
  await clock.advance(1)
  const { result } = await pending
  expect(spawns[0]?.signals).toEqual(['SIGTERM'])
  expect(spawns[0]?.closed).toBe(true)
  expect(result.answer).toContain('pi ran past 30 minutes and was stopped.')
})

test('a steer sent after the relay exited is reported undelivered, not lost, and a later steer is still sent', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  let exited!: () => void
  const ended = new Promise<void>((resolve) => {
    exited = resolve
  })
  let unhold!: () => void
  const held = new Promise<void>((resolve) => {
    unhold = resolve
  })
  const ending = () => {
    exited()
    return held
  }
  const finished = [say('msg_1', 'all done'), idle('pi-a1', 'end_turn', { outputTokens: 4 })]
  const { release } = hold(on, spawns, [], OPENING, finished, ENV, { ending })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  release()
  await ended
  const late = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'too late', tool_use_id: 't' })
  expect(late.result).toEqual({ success: false, message: notDelivered('pi') })
  const later = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'later still', tool_use_id: 'u' })
  expect(later.result).toEqual({ success: false, message: notDelivered('pi') })
  unhold()
  const { result } = await pending
  expect(result.answer).toContain('Not delivered before pi finished (send again as a follow-up):\ntoo late\nlater still')
})

test('a steer pi consumed is not reported as undelivered', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  const prompt = OPENING
  const steered = [{ relay: 'steered' }, say('msg_1', 'all done'), idle('pi-a1', 'end_turn', { outputTokens: 4 })]
  const runControl = hold(on, spawns, writes, prompt, steered)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  for (let i = 0; i < 20 && spawns.length === 0; i += 1) await clock.settle()
  expect(spawns).toHaveLength(1)
  const delivered = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't' })
  expect(delivered.result).toEqual({ success: true, message: 'Delivered to the running pi agent; pi reads it at its next step.' })
  expect(spawns[0]?.lines).toContain(JSON.stringify('also do B'))
  runControl.release()
  const { result } = await pending
  expect(result.answer).toContain('all done')
  expect(result.answer).not.toContain('Not delivered before pi finished')
})

test('a steer pi never took is named as undelivered', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  const prompt = OPENING
  const finished = [say('msg_1', 'all done'), idle('pi-a1', 'end_turn', { outputTokens: 4 })]
  const runControl = hold(on, spawns, writes, prompt, finished)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  for (let i = 0; i < 20 && spawns.length === 0; i += 1) await clock.settle()
  expect(spawns).toHaveLength(1)
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't' })
  expect(spawns[0]?.lines).toContain(JSON.stringify('also do B'))
  runControl.release()
  const { result } = await pending
  expect(result.answer).toContain('Not delivered before pi finished (send again as a follow-up):')
  expect(result.answer).toContain('also do B')
  expect(result.answer.indexOf('Not delivered before pi finished')).toBeLessThan(result.answer.indexOf('— answered by pi'))
})

test('with no home folder, so no plugin data folder, pi-acp cannot be installed, never the shared /tmp, and a SendMessage becomes a follow-up', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  hang(on, spawns, writes, { TMPDIR: '/tmp' })
  let called = false
  on('tool.call', { tool: 'SendMessage' }, () => {
    called = true
    return { result: { success: true, message: 'queued' } }
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't' })
  expect(called).toBe(true)
  expect(writes).toEqual([])
  expect(spawns).toEqual([])
  await clock.advance(30 * 60 * 1000)
  const { result } = await pending
  expect(result.answer).toContain("could not get via's plugin data folder from Claude Code to install pi-acp into")
})

test("the harness's files folder is in via's plugin data folder, whatever the home folder is", async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns, [], { USERPROFILE: 'C:/Users/u' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  expectPiSpawn(spawns[0], ROOT)
  await clock.advance(30 * 60 * 1000)
  await pending
})

test('an interrupt: message aborts the running pi step, then runs on the same session after the steers it cut off', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  mock.env(on, ENV)
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'x', type: 'via:pi' })] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  node(on)
  let interrupted!: () => void
  const asked = new Promise<void>((resolve) => {
    interrupted = resolve
  })
  const onLine = (line: string) => line.includes('"interrupt"') && interrupted()
  child(
    on,
    async function* (_, e) {
      spawns.push(e)
      if (spawns.length === 1) {
        yield { stream: 'stdout' as const, text: `${OPENING.map((event) => JSON.stringify(event)).join('\n')}\n` }
        await asked
        return { value: { code: 0, signal: null } }
      }
      yield { stream: 'stdout' as const, text: lines }
      return { value: { code: 0, signal: null } }
    },
    { onLine },
  )
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 's' })
  const sent = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'interrupt: stop and do C', tool_use_id: 'i' })
  expect(sent.result).toEqual({
    success: true,
    message: 'Interrupting the running pi agent: it stops its current step, then takes this message.',
  })
  expect(spawns[0]?.lines).toContain(JSON.stringify({ interrupt: 'stop and do C' }))
  const { chunks, result } = await pending
  expect(spawns).toHaveLength(2)
  expect(spawns[1]?.argv).toEqual(spawns[0]?.argv)
  expect(spawns[1]?.env?.RELAY_SESSION).toBe('pi-a1')
  expect(spawns[1]?.input).toBe('also do B\n\nstop and do C')
  expect(result.answer).toBe('all done\n\n— answered by pi, openrouter/kimi')
  expect(result.answer).not.toContain('aborted')
  const blocks = chunks.filter((c) => c.kind === 'text' || c.kind === 'thinking').map((c) => (c as { index: number }).index)
  expect(blocks).toEqual([...blocks].sort((a, b) => a - b))
  expect(chunks.some((c) => c.kind === 'text' && c.text.includes('▸ interrupted'))).toBe(true)
})

test('a plain steer is still a steer, and only steers are named as undelivered', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  hang(on, spawns, writes)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = runTurn($)
  await clock.settle()
  const sent = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'interruption is fine, carry on', tool_use_id: 's' })
  expect(sent.result).toEqual({ success: true, message: 'Delivered to the running pi agent; pi reads it at its next step.' })
  await clock.advance(30 * 60 * 1000)
  const { result } = await pending
  expect(result.answer).toContain('Not delivered before pi finished')
  expect(result.answer).toContain('interruption is fine, carry on')
})

test('an interrupt that lands after pi finished keeps the answer and names the interrupt as undelivered', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  const writes: Write[] = []
  const done = [...OPENING, say('msg_1', 'all done'), idle('pi-a1', 'end_turn', { outputTokens: 1 })]
  const { release } = hold(on, spawns, writes, done, [])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'interrupt: too late', tool_use_id: 'i' })
  release()
  const { result } = await pending
  expect(spawns).toHaveLength(1)
  expect(result.answer).toContain('all done')
  expect(result.answer).toContain('Not delivered before pi finished')
  expect(result.answer).toContain('too late')
})

async function answeredAsk(ask: Ask, harness: string, answer: string) {
  const inbox: Inbox = { name: harness, files: `${DATA}/files/${harness}-a1`, lines: [], pipe: opened() }
  const inboxes = new Map([['a1', inbox]])
  const shown: { question: string; labels: string[] }[] = []
  const writes: Write[] = []
  const dollar = {
    ui: {
      notify: async () => undefined,
      ask: async (question: string, labels: readonly string[]) => {
        shown.push({ question, labels: [...labels] })
        return answer
      },
    },
    process: {
      send: async ({ text }: { text: string }) => {
        writes.push({ path: 'stdin', text })
      },
    },
  } as never
  await answerAsk(dollar, { inboxes, agentId: 'a1', inbox, ask, harness })
  return { shown, writes }
}

test('a pi confirm with a message asks with that message under its title', async () => {
  const asked = await answeredAsk(
    {
      id: 'pi-1',
      title: 'Delete the staging database',
      kind: 'other',
      dialog: 'confirm',
      message: 'It removes every staging table.\nThis cannot be undone.',
      options: [
        { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
        { optionId: 'no', name: 'No', kind: 'reject_once' },
      ],
    },
    'pi',
    'Yes',
  )
  expect(asked.shown).toEqual([
    {
      question: 'pi asks: Delete the staging database?\n\nIt removes every staging table. ⏎ This cannot be undone.',
      labels: ['Yes', 'No'],
    },
  ])
  expect(asked.writes.at(-1)?.text).toContain(JSON.stringify({ answer: 'pi-1', optionId: 'yes' }))
})

test('a pi select shows every choice by name and the second choice picked goes back', async () => {
  const asked = await answeredAsk(
    {
      id: 'pi-2',
      title: 'Choose an environment',
      kind: 'other',
      dialog: 'select',
      options: [
        { optionId: 'choice-0', name: 'staging', kind: 'allow_once' },
        { optionId: 'choice-1', name: 'prod', kind: 'allow_once' },
        { optionId: 'choice-2', name: 'dev', kind: 'allow_once' },
      ],
    },
    'pi',
    'prod',
  )
  expect(asked.shown[0]?.labels).toEqual(['staging', 'prod', 'dev'])
  expect(asked.shown[0]?.question).toBe('pi asks: Choose an environment?')
  expect(asked.writes.at(-1)?.text).toContain(JSON.stringify({ answer: 'pi-2', optionId: 'choice-1' }))
})

test('a pi select whose choices read as refusals still shows every choice, each sending its own id', async () => {
  const asked = await answeredAsk(
    {
      id: 'pi-4',
      title: 'Next step:',
      kind: 'other',
      dialog: 'select',
      options: [
        { optionId: 'choice-0', name: 'Continue', kind: 'allow_once' },
        { optionId: 'choice-1', name: 'Cancel', kind: 'reject_once' },
        { optionId: 'choice-2', name: 'Abort', kind: 'reject_once' },
      ],
    },
    'pi',
    'Abort',
  )
  expect(asked.shown[0]?.labels).toEqual(['Continue', 'Cancel', 'Abort'])
  expect(asked.shown[0]?.question).toBe('pi asks: Next step?')
  expect(asked.writes.at(-1)?.text).toContain(JSON.stringify({ answer: 'pi-4', optionId: 'choice-2' }))
})

test('a pi confirm with no message still reads as its question, and a one-choice select too', async () => {
  const confirm = await answeredAsk(
    {
      id: 'pi-5',
      title: 'Overwrite config.json?',
      kind: 'other',
      dialog: 'confirm',
      options: [
        { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
        { optionId: 'no', name: 'No', kind: 'reject_once' },
      ],
    },
    'pi',
    'No',
  )
  expect(confirm.shown).toEqual([{ question: 'pi asks: Overwrite config.json?', labels: ['Yes', 'No'] }])
  expect(confirm.writes.at(-1)?.text).toContain(JSON.stringify({ answer: 'pi-5', optionId: 'no' }))
  const single = await answeredAsk(
    {
      id: 'pi-6',
      title: 'Pick a target',
      kind: 'other',
      dialog: 'select',
      options: [{ optionId: 'choice-0', name: 'staging', kind: 'allow_once' }],
    },
    'pi',
    'staging',
  )
  expect(single.shown[0]?.question).toBe('pi asks: Pick a target?')
  expect(single.writes.at(-1)?.text).toContain(JSON.stringify({ answer: 'pi-6', optionId: 'choice-0' }))
})

test('a pi select of six shows three choices and Deny, and a typed fifth name picks that choice', async () => {
  const asked = await answeredAsk(
    {
      id: 'pi-3',
      title: 'Choose an environment',
      kind: 'other',
      dialog: 'select',
      options: [
        { optionId: 'choice-0', name: 'alpha', kind: 'allow_once' },
        { optionId: 'choice-1', name: 'beta', kind: 'allow_once' },
        { optionId: 'choice-2', name: 'gamma', kind: 'allow_once' },
        { optionId: 'choice-3', name: 'delta', kind: 'allow_once' },
        { optionId: 'choice-4', name: 'epsilon', kind: 'allow_once' },
        { optionId: 'choice-5', name: 'zeta', kind: 'allow_once' },
      ],
    },
    'pi',
    '  EPSILON  ',
  )
  expect(asked.shown[0]?.labels).toEqual(['alpha', 'beta', 'gamma', 'Deny'])
  expect(asked.writes.at(-1)?.text).toContain(JSON.stringify({ answer: 'pi-3', optionId: 'choice-4' }))
})

test('a codex-style ask shows its first allow, its always-allow and its deny', async () => {
  const asked = await answeredAsk(
    {
      id: '7-k1-1',
      title: 'Run command',
      kind: 'execute',
      command: 'rm -rf build',
      options: [
        { optionId: 'approved', name: 'Yes', kind: 'allow_once' },
        { optionId: 'approved-for-session', name: 'Always', kind: 'allow_always' },
        { optionId: 'abort', name: 'No', kind: 'reject_once' },
      ],
    },
    'codex',
    'Yes',
  )
  expect(asked.shown).toEqual([{ question: 'codex wants to run `rm -rf build`. Allow it?', labels: ['Yes', 'Always', 'No'] }])
  expect(asked.writes.at(-1)?.text).toContain(JSON.stringify({ answer: '7-k1-1', optionId: 'approved' }))
})

test("a harness's always-allow options are offered between its allow and its deny, and the pick goes back by its option id", async () => {
  const asked = await answeredAsk(
    {
      id: '7-k1-4',
      title: 'Run command',
      kind: 'execute',
      command: 'git status',
      options: [
        { optionId: 'approved', name: 'Yes', kind: 'allow_once' },
        { optionId: 'approved-for-session', name: 'Always', kind: 'allow_always' },
        { optionId: 'approved-cmd', name: 'Always for git', kind: 'allow_always' },
        { optionId: 'abort', name: 'No', kind: 'reject_once' },
      ],
    },
    'codex',
    'Always for git',
  )
  expect(asked.shown[0]?.labels).toEqual(['Yes', 'Always', 'Always for git', 'No'])
  expect(asked.writes.at(-1)?.text).toContain(JSON.stringify({ answer: '7-k1-4', optionId: 'approved-cmd' }))
})

test('a codex-style ask with three always-allow options shows only the first two of them', async () => {
  const asked = await answeredAsk(
    {
      id: '7-k1-5',
      title: 'Run command',
      kind: 'execute',
      command: 'git status',
      options: [
        { optionId: 'approved', name: 'Yes', kind: 'allow_once' },
        { optionId: 'approved-for-session', name: 'Always', kind: 'allow_always' },
        { optionId: 'approved-cmd', name: 'Always for git', kind: 'allow_always' },
        { optionId: 'approved-forever', name: 'Always for everything', kind: 'allow_always' },
        { optionId: 'abort', name: 'No', kind: 'reject_once' },
      ],
    },
    'codex',
    'Always for git',
  )
  expect(asked.shown[0]?.labels).toEqual(['Yes', 'Always', 'Always for git', 'No'])
  expect(asked.writes.at(-1)?.text).toContain(JSON.stringify({ answer: '7-k1-5', optionId: 'approved-cmd' }))
})

test('an ask with an always-allow but no deny option still offers Deny, and picking it allows nothing', async () => {
  const asked = await answeredAsk(
    {
      id: '7-k1-6',
      title: 'Run command',
      kind: 'execute',
      command: 'make',
      options: [
        { optionId: 'once', name: 'Allow', kind: 'allow_once' },
        { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
      ],
    },
    'opencode',
    'Deny',
  )
  expect(asked.shown[0]?.labels).toEqual(['Allow', 'Always allow', 'Deny'])
  expect(asked.writes.at(-1)?.text).not.toContain('"optionId":"once"')
  expect(asked.writes.at(-1)?.text).not.toContain('"optionId":"always"')
})

test("another harness's ask keeps today's words, even with several allows", async () => {
  const options = [
    { optionId: 'approved', name: 'Yes', kind: 'allow_once' },
    { optionId: 'approved-cmd', name: 'Yes for this command', kind: 'allow_once' },
    { optionId: 'abort', name: 'No', kind: 'reject_once' },
  ]
  const several = await answeredAsk({ id: '7-k1-2', title: 'Run command', kind: 'execute', command: 'make', options }, 'codex', 'No')
  expect(several.shown).toEqual([{ question: 'codex wants to run `make`. Allow it?', labels: ['Yes', 'No'] }])
})

test('a dialog whose question the harness closed is answered at once with no answers, though the person never answered', async () => {
  const stop = new AbortController()
  const question = { question: 'Ship it?', header: 'Ship', multiSelect: false, options: [{ label: 'Yes' }, { label: 'No' }] }
  const pending: Pending = { id: 1, questions: [question] as never, stop: stop.signal, done: new Promise(() => {}) }
  const w: Asking = { asking: new Map([[1, pending]]), asked: 1, interactive: true, background: new Set() }
  const $ = { settings: { read: async () => undefined }, viaQuestions: { away: async () => false } } as never
  const person = (() => new Promise<never>(() => {})) as never
  const shown = showQuestions(w, $, { questions: [question] } as never, person)
  stop.abort()
  expect(await shown).toEqual({ result: { questions: [question], answers: {} } })
})

test('an issued tag whose handed entry was under another inbox is refused, not steered', async () => {
  const previous: Inbox = { name: 'codex', files: `${DATA}/files/codex-a1`, lines: [], pipe: opened() }
  const inbox: Inbox = { ...previous, pipe: opened() }
  const asked: Asked = {
    name: 'target',
    kind: 'choice',
    title: 'Which target?',
    header: 'codex',
    choices: [
      { value: 'staging', label: 'staging' },
      { value: 'production', label: 'production' },
    ],
    required: true,
  }
  const handed: Handed = {
    id: '7-k1-q1',
    tag: 'q1',
    inbox: previous,
    harness: 'codex',
    handed: [asked],
    content: {},
    send: { kind: 'send', to: 'main', summary: 'codex asks you a question', message: 'hand-off', question: '7-k1-q1' },
    sent: 'toolu_via_send_t1_1',
  }
  const world = testWorld({
    inboxes: new Map([['a1', inbox]]),
    handed: new Map([['a1', [handed]]]),
    tagCounts: new Map([['a1', 1]]),
  })
  const writes: Write[] = []
  const $ = {
    process: {
      send: async ({ text }: { text: string }) => {
        writes.push({ path: 'stdin', text })
      },
    },
    agent: { list: async () => [] },
  } as never
  const next = async () => ({ result: { success: true, message: 'next' } })
  const reply = await sendMessage(world, $, { to: 'a1', message: 'q1: Yes', tool_use_id: 't' } as never, next as never)
  expect(reply).toEqual({ result: { success: false, message: 'Not passed on: q1 is no longer open.' } })
  expect(world.handed.has('a1')).toBe(false)
  expect(writes).toEqual([])
})
