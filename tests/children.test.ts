import type { TurnStepChunk, TurnStepResult } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Norm } from '../hooks/harness/core/norm'
import { relayEvents } from '../hooks/harness/core/relay-events'
import { childRun } from '../hooks/nested/children'
import { type Children, closeChildren, nestedFor, route, woken } from '../hooks/nested/core/children'
import { answerCall } from '../hooks/run/core/answer-call'
import type { Mark } from '../hooks/run/core/jobs'
import { CHILD_CALL, pump, startJob } from '../hooks/run/core/steps'
import { child, STOP } from './child'
import { agentInfo, agentStore, NODE, pinned, pluginData, run, runTurn, STEP } from './helpers'

const ROOT = '01a18155-81d4-7ba0-8246-5cba1d8adb3b'
const CHILD = `${ROOT}:subagent:01a18155-8b4f-7403-bb8f-f472976c48cd`
const MODEL = {
  configOptions: [{ currentValue: 'gpt-6-luna', type: 'select', id: 'model', name: 'Model', category: 'model', options: [] }],
}
const CAPTURED = [
  { relay: 'session', sessionId: ROOT, cwd: '/repo' },
  { relay: 'steered' },
  { sessionId: ROOT, update: { sessionId: CHILD, title: 'List acp', capabilities: {}, sessionUpdate: 'subagent_update' } },
  { sessionId: CHILD, update: { ...MODEL, sessionUpdate: 'config_option_update' } },
  { sessionId: ROOT, update: { sessionId: CHILD, state: { state: 'running' }, sessionUpdate: 'subagent_update' } },
  { sessionId: ROOT, update: { used: 21285, size: 258400, sessionUpdate: 'usage_update' } },
  { sessionId: ROOT, update: { toolCallId: 'w', title: 'wait', kind: 'other', status: 'in_progress', sessionUpdate: 'tool_call_update' } },
  {
    sessionId: CHILD,
    update: { toolCallId: 'x', title: "List files in 'acp'", kind: 'read', status: 'in_progress', sessionUpdate: 'tool_call_update' },
  },
  {
    sessionId: CHILD,
    update: { toolCallId: 'x', status: 'completed', rawOutput: { exit_code: 0 }, sessionUpdate: 'tool_call_update' },
    _meta: { terminal_output_delta: { data: 'steps.ts\n' } },
  },
  { sessionId: CHILD, update: { used: 23763, size: 258400, sessionUpdate: 'usage_update' } },
  { sessionId: CHILD, update: { content: { text: 'steps.ts', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' } },
  { sessionId: ROOT, update: { sessionId: CHILD, state: { stopReason: 'end_turn', state: 'idle' }, sessionUpdate: 'subagent_update' } },
  { sessionId: ROOT, update: { toolCallId: 'w', status: 'completed', sessionUpdate: 'tool_call_update' } },
  {
    sessionId: ROOT,
    update: { content: { text: 'It found steps.ts.', type: 'text' }, messageId: 'm2', sessionUpdate: 'agent_message_chunk' },
  },
]

test("a subagent's session is parsed apart: its rows, model and message, never the run's answer or context", () => {
  const parse = relayEvents()
  const norms = CAPTURED.flatMap((line) => parse(JSON.stringify(line)))
  expect(norms.filter((n) => n.k === 'child')).toEqual([
    { k: 'child', id: CHILD, parent: ROOT, title: 'List acp' },
    { k: 'child', id: CHILD, parent: ROOT, state: 'running' },
    { k: 'child', id: CHILD, parent: ROOT, state: 'idle' },
  ])
  expect(norms.filter((n) => n.k === 'of').map((n) => (n.k === 'of' ? n.norm : n))).toEqual([
    { k: 'model', name: 'gpt-6-luna' },
    { k: 'call', id: 'x', kind: 'read', title: "List files in 'acp'" },
    { k: 'called', id: 'x', output: 'steps.ts', failed: false },
    { k: 'message' },
    { k: 'text', t: 'steps.ts' },
  ])
  expect(norms.filter((n) => n.k === 'usage')).toEqual([{ k: 'usage', usage: { input: 21285, cacheRead: 0, cacheWrite: 0, output: 0 } }])
  expect(norms.filter((n) => n.k === 'text')).toEqual([{ k: 'text', t: 'It found steps.ts.' }])
})

test('a failed subagent says why', () => {
  const parse = relayEvents()
  parse(JSON.stringify(CAPTURED[0]))
  parse(JSON.stringify(CAPTURED[1]))
  const failed = { stopReason: 'error', state: 'idle', error: { code: -32000, message: 'Authentication required' } }
  expect(parse(JSON.stringify({ sessionId: ROOT, update: { sessionId: CHILD, state: failed, sessionUpdate: 'subagent_update' } }))).toEqual(
    [{ k: 'child', id: CHILD, parent: ROOT, state: 'idle', failure: 'Authentication required' }],
  )
})

test('a refused or limit-stopped subagent says why, by the same mapping as the run; a cancelled one says so', () => {
  const parse = relayEvents()
  parse(JSON.stringify(CAPTURED[0]))
  parse(JSON.stringify(CAPTURED[1]))
  const idle = (stopReason: string) =>
    parse(
      JSON.stringify({
        sessionId: ROOT,
        update: { sessionId: CHILD, state: { state: 'idle', stopReason }, sessionUpdate: 'subagent_update' },
      }),
    )
  const child = { k: 'child', id: CHILD, parent: ROOT, state: 'idle' }
  expect(idle('refusal')).toEqual([{ ...child, failure: "it refused this request, and its next turn won't include this message" }])
  expect(idle('max_tokens')).toEqual([{ ...child, failure: 'its reply reached the output token limit' }])
  expect(idle('max_turn_requests')).toEqual([{ ...child, failure: 'it reached its limit of model requests for this turn' }])
  expect(idle('cancelled')).toEqual([{ ...child, cancelled: true }])
  expect(idle('end_turn')).toEqual([child])
})

function messages() {
  const parse = relayEvents()
  parse(JSON.stringify(CAPTURED[0]))
  parse(JSON.stringify(CAPTURED[1]))
  const send = (sessionUpdate: string, sessionId: string, update: Record<string, unknown>) =>
    parse(JSON.stringify({ sessionId, update: { sessionUpdate, ...update } }))
  return {
    message: (sessionId: string, update: Record<string, unknown>) => send('session_message', sessionId, update),
    chunk: (sessionId: string, messageId: string, t: string) =>
      send('session_message_chunk', sessionId, { messageId, content: { type: 'text', text: t } }),
    moved: Object.assign(
      (sessionId = ROOT) =>
        send('usage_update', sessionId, { used: 1, size: 10 }).filter((n) => n.k === 'told' || (n.k === 'of' && n.norm.k === 'told')),
      { parse: (line: unknown) => parse(JSON.stringify(line)) },
    ),
  }
}
const text = (t: string) => [{ type: 'text', text: t }]
const toldChild = (t: string) => ({ k: 'of', child: CHILD, norm: { k: 'told', t } })

test('a message to a subagent is said once the run moves on; with both its views waiting, as the child received it', () => {
  const { message, moved } = messages()
  expect(message(ROOT, { messageId: 'out1', senderSessionId: ROOT, recipientSessionId: CHILD, content: text('Before delivery') })).toEqual(
    [],
  )
  expect(
    message(CHILD, {
      messageId: 'in1',
      senderSessionId: ROOT,
      senderMessageId: 'out1',
      recipientSessionId: CHILD,
      content: text('As received'),
    }),
  ).toEqual([])
  expect(moved()).toEqual([])
  expect(moved(CHILD)).toEqual([toldChild('As received')])
  expect([...moved(), ...moved(CHILD)]).toEqual([])
})

test("a message's other view is never said again, however the two are linked and whichever came first", () => {
  const { message, moved } = messages()
  message(ROOT, { messageId: 'out1', senderSessionId: ROOT, recipientSessionId: CHILD, content: text('Search acp.') })
  expect(moved()).toEqual([toldChild('Search acp.')])
  message(CHILD, { messageId: 'in1', recipientSessionId: CHILD, content: text('Search acp.') })
  message(ROOT, { messageId: 'out1', recipientMessageId: 'in1' })
  expect([...moved(), ...moved(CHILD)]).toEqual([])
  message(CHILD, { messageId: 'in2', senderSessionId: ROOT, senderMessageId: 'out2', recipientSessionId: CHILD, content: text('Go on.') })
  expect(moved(CHILD)).toEqual([toldChild('Go on.')])
  message(ROOT, { messageId: 'out2', senderSessionId: ROOT, recipientSessionId: CHILD, content: text('Go on.') })
  expect(moved()).toEqual([])
})

test("a message's later upserts and chunks are kept, as the RFD's patch rules say", () => {
  const { message, chunk, moved } = messages()
  message(ROOT, { messageId: 'out1', senderSessionId: ROOT, recipientSessionId: CHILD, content: [] })
  message(ROOT, { messageId: 'out1', content: text('Reply with the word KESTREL.') })
  expect(moved()).toEqual([toldChild('Reply with the word KESTREL.')])
  message(ROOT, { messageId: 'out2', senderSessionId: ROOT, recipientSessionId: CHILD })
  message(ROOT, { messageId: 'out2', content: text('Then OSPREY.') })
  expect(moved()).toEqual([toldChild('Then OSPREY.')])
  chunk(CHILD, 'in3', 'Start by ')
  chunk(CHILD, 'in3', 'reproducing it.')
  message(CHILD, { messageId: 'in3', senderSessionId: ROOT, recipientSessionId: CHILD })
  expect(moved(CHILD)).toEqual([toldChild('Start by reproducing it.')])
})

test("a message is said once its own session moves on, so another session's update between its chunks cuts nothing", () => {
  const { message, chunk, moved } = messages()
  message(CHILD, { messageId: 'in1', senderSessionId: ROOT, recipientSessionId: CHILD })
  chunk(CHILD, 'in1', 'Start by ')
  expect(moved(`${ROOT}:subagent:other`)).toEqual([])
  chunk(CHILD, 'in1', 'reproducing it.')
  expect(moved()).toEqual([])
  expect(moved(CHILD)).toEqual([toldChild('Start by reproducing it.')])
})

test("a task reported only from its sender's side is said before the child's first work", () => {
  const { message, moved } = messages()
  message(ROOT, { messageId: 'out1', senderSessionId: ROOT, recipientSessionId: CHILD, content: text('Investigate X.') })
  expect(moved(CHILD)).toEqual([toldChild('Investigate X.')])
})

test("a permission request or a steer between a message's chunks cuts nothing; only the prompt's end says what waits", () => {
  const { message, chunk, moved } = messages()
  const parse = (line: unknown) => moved.parse(line).filter((n) => n.k === 'told' || (n.k === 'of' && n.norm.k === 'told'))
  message(CHILD, { messageId: 'in1', senderSessionId: ROOT, recipientSessionId: CHILD })
  chunk(CHILD, 'in1', 'Start by ')
  const ask = { relay: 'ask', id: 'p1', title: 'Run ls', kind: 'execute', options: [] }
  expect(parse(ask)).toEqual([])
  expect(parse({ relay: 'steered' })).toEqual([])
  chunk(CHILD, 'in1', 'reproducing it.')
  expect(parse({ sessionId: ROOT, update: { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' } })).toEqual([
    toldChild('Start by reproducing it.'),
  ])
})

test('a message its sender has not yet addressed waits for its recipient, never said as one it received', () => {
  const { message, moved } = messages()
  message(ROOT, { messageId: 'out1', senderSessionId: ROOT, content: text('Investigate X.') })
  expect(moved()).toEqual([])
  message(ROOT, { messageId: 'out1', recipientSessionId: CHILD })
  expect(moved()).toEqual([toldChild('Investigate X.')])
})

test("a message to the run's own session, from its subagent or another session, is said in the run's view", () => {
  const { message, moved } = messages()
  message(ROOT, { messageId: 'in1', senderSessionId: CHILD, recipientSessionId: ROOT, content: text('Found it.') })
  expect(moved()).toEqual([{ k: 'told', t: 'Found it.' }])
})

const world = (): Children => ({ channels: new Map(), nested: new Map(), parents: new Map() })
const of = (child: string, norm: Norm): Extract<Norm, { k: 'of' }> => ({ k: 'of', child, norm })

test("a child's thinking and plan reach its view, but its context stays apart", () => {
  const parse = relayEvents()
  parse(JSON.stringify(CAPTURED[0]))
  parse(JSON.stringify(CAPTURED[1]))
  const updates = [
    { sessionUpdate: 'agent_thought_chunk', messageId: 'th1', content: { type: 'text', text: 'Checking the call sites.' } },
    {
      sessionUpdate: 'plan_update',
      plan: { type: 'items', planId: 'plan-1', entries: [{ content: 'Read the code', status: 'in_progress', priority: 'medium' }] },
    },
    { sessionUpdate: 'usage_update', used: 40, size: 100 },
  ]
  expect(updates.flatMap((update) => parse(JSON.stringify({ sessionId: CHILD, update })))).toEqual([
    of(CHILD, { k: 'thinking', t: 'Checking the call sites.' }),
    of(CHILD, { k: 'plan', entries: [{ content: 'Read the code', status: 'in_progress' }] }),
  ])
})

test("a child's progress and step rows stream before its final message", async () => {
  const w = world()
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', title: 'Read code' })
  w.nested.set('n1', 'a1/c#1')
  const send = (norm: Norm) => route(w, 'a1', 'via:codex', of('c', norm))
  send({ k: 'thinking', t: 'Checking the call sites.' })
  const plan: Norm = { k: 'plan', entries: [{ content: 'Read the code', status: 'in_progress' }] }
  send(plan)
  send(plan)
  send({ k: 'message' })
  send({ k: 'text', t: 'Reading the implementation.' })
  send({ k: 'call', id: 'read', kind: 'read', title: 'Read hooks/children.ts' })
  send({ k: 'called', id: 'read', output: 'source', failed: false })
  const job = startJob('t1', () =>
    childRun(w, {
      agentId: 'n1',
      name: 'codex',
      e: { turnId: 't1', index: 0 },
      signal: new AbortController().signal,
      handback: false,
      wait: () => new Promise(() => {}),
    }),
  )
  const steps = {
    ...w,
    tool: 'mcp__plugin_via_step__step',
    jobs: new Map([['n1', job]]),
    calls: new Map(),
    spawns: new Map(),
    handed: new Map(),
    peers: new Map(),
  }
  const step = { turnId: 't1', index: 0, agentId: 'n1' }
  const signal = new AbortController().signal
  const wait = () => new Promise<void>(() => {})
  const now = () => Promise.resolve(0)
  const first = await drain(pump(steps, { job, e: step, signal, wait }))
  expect(first.out[0]).toEqual({ kind: 'thinking', index: 0, text: 'Checking the call sites.' })
  expect(first.result.toolUses[0]?.input).toEqual({ kind: 'plan', title: 'Plan' })
  const planCall = first.out.find((c) => c.kind === 'tool')
  expect(await answerCall(steps, { toolUseId: planCall?.kind === 'tool' ? planCall.id : undefined, signal, wait, now })).toEqual({
    result: '◐ Read the code',
  })
  const second = await drain(pump(steps, { job, e: { ...step, index: 1 }, signal, wait }))
  expect(second.out[0]).toEqual({ kind: 'text', index: 0, text: 'Reading the implementation.' })
  expect(second.result.toolUses[0]?.input).toEqual({ kind: 'read', title: 'Read hooks/children.ts' })
  const readCall = second.out.find((c) => c.kind === 'tool')
  expect(await answerCall(steps, { toolUseId: readCall?.kind === 'tool' ? readCall.id : undefined, signal, wait, now })).toEqual({
    result: 'source',
  })
  expect(w.channels.get('a1/c#1')?.ended).toBe(false)
  send({ k: 'message' })
  send({ k: 'text', t: 'The implementation is correct.' })
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle' })
  const final = await drain(pump(steps, { job, e: { ...step, index: 2 }, signal, wait }))
  expect(final.result.answer).toBe('The implementation is correct.\n\n— answered by codex subagent')
  expect(final.result.stopReason).toBe('end_turn')
})

test("a child's consecutive messages have separate text blocks and only the last is its answer", async () => {
  const w = world()
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', title: 'Read code' })
  for (const t of ['Reading the code.', 'The code is correct.']) {
    route(w, 'a1', 'via:codex', of('c', { k: 'message' }))
    route(w, 'a1', 'via:codex', of('c', { k: 'text', t }))
  }
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle' })
  w.nested.set('n1', 'a1/c#1')
  const { out, result } = await drain(
    childRun(w, {
      agentId: 'n1',
      name: 'codex',
      e: { turnId: 't1', index: 0 },
      signal: new AbortController().signal,
      handback: false,
      wait: () => new Promise(() => {}),
    }),
  )
  expect(out.slice(0, 2)).toEqual([
    { kind: 'text', index: 0, text: 'Reading the code.' },
    { kind: 'text', index: 1, text: 'The code is correct.' },
  ])
  expect(result.answer).toBe('The code is correct.\n\n— answered by codex subagent')
})

async function drain(gen: AsyncGenerator<TurnStepChunk | Mark, TurnStepResult>) {
  const out: (TurnStepChunk | Mark)[] = []
  for (;;) {
    const r = await gen.next()
    if (r.done) return { out, result: r.value }
    out.push(r.value)
  }
}

test("a subagent's first work spawns its nested agent once, and its nested agent shows its rows then its signed answer", async () => {
  const w = world()
  expect(route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', title: 'List acp' })).toEqual([])
  expect(route(w, 'a1', 'via:codex', of('c', { k: 'model', name: 'gpt-6-luna' }))).toEqual([])
  expect(route(w, 'a1', 'via:codex', of('c', { k: 'call', id: 'x', kind: 'read', title: 'List files' }))).toEqual([
    { kind: 'spawn', child: 'a1/c#1', type: 'via:codex', title: 'List acp' },
  ])
  route(w, 'a1', 'via:codex', of('c', { k: 'called', id: 'x', output: 'steps.ts', failed: false }))
  route(w, 'a1', 'via:codex', of('c', { k: 'text', t: 'steps.ts' }))
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle' })
  w.nested.set('n1', 'a1/c#1')
  const { out, result } = await drain(
    childRun(w, {
      agentId: 'n1',
      name: 'codex',
      e: { turnId: 't1', index: 0 },
      signal: new AbortController().signal,
      handback: false,
      wait: () => new Promise(() => {}),
    }),
  )
  expect(out.filter((c) => c.kind === 'call-start' || c.kind === 'call-end')).toEqual([
    { kind: 'call-start', id: 'x', input: { kind: 'read', title: 'List files' }, usage: null },
    { kind: 'call-end', id: 'x', output: 'steps.ts', failed: false },
  ])
  expect(result.answer).toBe('steps.ts\n\n— answered by codex subagent, gpt-6-luna')
  expect(route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root' })).toEqual([])
  expect(route(w, 'a1', 'via:codex', of('c', { k: 'model', name: 'gpt-6-luna' }))).toEqual([])
  closeChildren(w, 'a1')
  expect(w.channels.size).toBe(0)
})

async function endedWith(end: { failure?: string; cancelled?: boolean }) {
  const w = world()
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', title: 'List acp' })
  route(w, 'a1', 'via:codex', of('c', { k: 'model', name: 'gpt-6-luna' }))
  route(w, 'a1', 'via:codex', of('c', { k: 'text', t: 'steps.ts' }))
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle', ...end })
  w.nested.set('n1', 'a1/c#1')
  const gen = childRun(w, {
    agentId: 'n1',
    name: 'codex',
    e: { turnId: 't1', index: 0 },
    signal: new AbortController().signal,
    handback: false,
    wait: () => new Promise(() => {}),
  })
  return (await drain(gen)).result.answer
}

test('a refused nested child keeps its text and says why, never a signature', async () => {
  expect(await endedWith({ failure: "it refused this request, and its next turn won't include this message" })).toBe(
    "steps.ts\n\nThe codex subagent failed: it refused this request, and its next turn won't include this message",
  )
})

test('a cancelled nested child keeps its text and says it was cancelled, not that it failed or answered', async () => {
  expect(await endedWith({ cancelled: true })).toBe('steps.ts\n\nThe codex subagent was cancelled before it finished.')
})

test('work after a subagent went idle is a new nested agent with the same title', () => {
  const w = world()
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', title: 'List acp' })
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle' })
  expect(route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'running' })).toEqual([])
  expect(route(w, 'a1', 'via:codex', of('c', { k: 'text', t: 'second' }))).toEqual([
    { kind: 'spawn', child: 'a1/c#2', type: 'via:codex', title: 'List acp' },
  ])
  expect(w.channels.get('a1/c#1')?.queue).toEqual([{ k: 'end' }])
  expect(w.channels.get('a1/c#2')?.queue).toEqual([{ k: 'text', t: 'second' }])
})

test("a subagent with no announcement (codex-acp 2.3.0's own form) still gets a nested agent, ended by its parent's run", async () => {
  const w = world()
  expect(route(w, 'a1', 'via:codex', of('c', { k: 'text', t: 'done' }))).toEqual([
    { kind: 'spawn', child: 'a1/c#1', type: 'via:codex', title: 'subagent' },
  ])
  closeChildren(w, 'a1')
  w.nested.set('n1', 'a1/c#1')
  const { result } = await drain(
    childRun(w, {
      agentId: 'n1',
      name: 'codex',
      e: { turnId: 't1', index: 0 },
      signal: new AbortController().signal,
      handback: true,
      wait: () => new Promise(() => {}),
    }),
  )
  expect(result.toolUses[0]?.name).toBe('SubagentHandback')
  expect(JSON.stringify(result.toolUses[0]?.input)).toContain('done')
})

test("a subagent's own subagent is spawned by its nested agent, not the run's", async () => {
  const w = world()
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', title: 'outer' })
  route(w, 'a1', 'via:codex', of('c', { k: 'told', t: 'Delegate the search.' }))
  route(w, 'a1', 'via:codex', { k: 'child', id: 'g', parent: 'c', title: 'inner' })
  expect(route(w, 'a1', 'via:codex', of('g', { k: 'told', t: 'Search acp.' }))).toEqual([])
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle' })
  w.nested.set('n1', 'a1/c#1')
  const { out } = await drain(
    childRun(w, {
      agentId: 'n1',
      name: 'codex',
      e: { turnId: 't1', index: 0 },
      signal: new AbortController().signal,
      handback: false,
      wait: () => new Promise(() => {}),
    }),
  )
  expect(out.filter((c) => c.kind === 'spawn')).toEqual([
    { kind: 'spawn', child: 'a1/g#1', type: 'via:codex', title: 'inner', prompt: 'Search acp.' },
  ])
})

test("a subagent's new assignment keeps the model its session reported", () => {
  const w = world()
  route(w, 'a1', 'via:codex', of('c', { k: 'told', t: 'One.' }))
  route(w, 'a1', 'via:codex', of('c', { k: 'model', name: 'gpt-6-luna' }))
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle' })
  route(w, 'a1', 'via:codex', of('c', { k: 'told', t: 'Two.' }))
  expect(w.channels.get('a1/c#2')?.model).toBe('gpt-6-luna')
})

test("a subagent's own subagent given new work after its parent's nested agent ended is shown from the run", () => {
  const w = world()
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', title: 'outer' })
  route(w, 'a1', 'via:codex', of('c', { k: 'told', t: 'Delegate the search.' }))
  route(w, 'a1', 'via:codex', { k: 'child', id: 'g', parent: 'c', title: 'inner' })
  route(w, 'a1', 'via:codex', of('g', { k: 'told', t: 'Search acp.' }))
  route(w, 'a1', 'via:codex', { k: 'child', id: 'g', parent: 'c', state: 'idle' })
  route(w, 'a1', 'via:codex', { k: 'child', id: 'c', parent: 'root', state: 'idle' })
  const outer = w.channels.get('a1/c#1')
  if (outer) outer.read = true
  expect(route(w, 'a1', 'via:codex', of('g', { k: 'told', t: 'Search again.' }))).toEqual([
    { kind: 'spawn', child: 'a1/g#2', type: 'via:codex', title: 'inner', prompt: 'Search again.' },
  ])
})

test('a spawn mark ends the step with an Agent call in the background, remembered for its spawn', async () => {
  const gen = (async function* (): AsyncGenerator<TurnStepChunk | Mark, TurnStepResult> {
    yield { kind: 'spawn', child: 'a1/c#1', type: 'via:codex', title: 'List acp' }
    return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })()
  const job = startJob('t1', () => gen)
  const w = {
    tool: 'mcp__plugin_via_step__step',
    jobs: new Map([['a1', job]]),
    calls: new Map(),
    spawns: new Map<string, string>(),
    handed: new Map(),
    peers: new Map(),
  }
  const step = pump(w, {
    job,
    e: { turnId: 't1', index: 0, agentId: 'a1' },
    signal: new AbortController().signal,
    wait: () => new Promise(() => {}),
  })
  const chunks: TurnStepChunk[] = []
  let r = await step.next()
  while (!r.done) {
    chunks.push(r.value)
    r = await step.next()
  }
  const input = { description: 'List acp', prompt: 'List acp', subagent_type: 'via:codex', run_in_background: true }
  expect(r.value.toolUses).toEqual([{ name: 'Agent', input }])
  const tool = chunks.find((c) => c.kind === 'tool')
  expect(tool?.kind === 'tool' && tool.name).toBe('Agent')
  const id = tool?.kind === 'tool' ? tool.id : ''
  expect(id.startsWith(CHILD_CALL)).toBe(true)
  expect(w.spawns.get(id)).toBe('a1/c#1')
})

test("a nested agent's end or message to its via parent is a wake, and a prompt beside one still runs", () => {
  const nested = new Map([['n1', { key: 'a1/c#1' }]])
  const ended = `[SYSTEM NOTIFICATION - NOT USER INPUT]\nThis is an automated background-task event, NOT a message from the user.\nDo NOT interpret this as user acknowledgement, confirmation, or response to any pending question.\nNo human input has been received since the last genuine user message in this conversation.\n\n<task-notification>\n<tool-use-id>${CHILD_CALL}t1_1</tool-use-id>\n<status>completed</status>\n</task-notification>`
  expect(woken(ended, nested)).toBe('')
  const note =
    'Another Claude session sent a message while you were working:\n<agent-message from="n1">\n  Note: The server-side auto mode classifier was unavailable.\n</agent-message>\n\nThat "other Claude session" is an agent working inside this same session.'
  expect(woken(note, nested)).toBe('')
  expect(woken(`${ended}\n\nReview the error handling in src/api.`, nested)).toBe('Review the error handling in src/api.')
  expect(woken('<agent-message from="someone-else">hi</agent-message>', nested)).toBeUndefined()
  expect(woken('<agent-message from="n1" summary="done">ok</agent-message>', nested)).toBe('')
  expect(woken('Review the error handling in src/api.', nested)).toBeUndefined()
})

test('a child answers during a parent tool, whose continuation still delivers its eventual output', async ($, on) => {
  const clock = mock.clock(on)
  agentStore(on, { a1: { harness: 'codex' } })
  mock.env(on, { HOME: '/home/u' })
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'parent', type: 'via:codex' })] }))
  on('session.messages', () => ({ value: [] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  on('fs.write', () => ({ value: undefined }))
  on('process.run', () => ({ value: NODE }))
  on('agent.spawn', (_, e) => ({ agentId: 'n1', model: e.model ?? 'codex' }))
  let requests = 0
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const line = (events: unknown[]) => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
  child(on, async function* () {
    requests += 1
    yield { stream: 'stdout', text: line([CAPTURED[0], CAPTURED[1], CAPTURED[6]]) }
    yield {
      stream: 'stdout',
      text: line([
        {
          sessionId: ROOT,
          update: { toolCallId: 'parallel', title: 'parallel', kind: 'execute', status: 'in_progress', sessionUpdate: 'tool_call_update' },
        },
        ...CAPTURED.slice(2, 5),
        CAPTURED[10],
        CAPTURED[11],
      ]),
    }
    await held
    yield {
      stream: 'stdout',
      text: line([
        {
          sessionId: ROOT,
          update: { toolCallId: 'parallel', status: 'completed', sessionUpdate: 'tool_call_update' },
          _meta: { terminal_output_delta: { data: 'parallel output' } },
        },
        {
          sessionId: ROOT,
          update: { toolCallId: 'w', status: 'completed', sessionUpdate: 'tool_call_update' },
          _meta: { terminal_output_delta: { data: 'parent output' } },
        },
        CAPTURED[13],
      ]),
    }
    return { value: { code: 0, signal: null } }
  })
  await $.turn.start({ turnId: 'parent', text: 'go', agentId: 'a1' })
  const step = { ...STEP, turnId: 'parent' }
  const first = await run($, step)
  const call = first.chunks.find((chunk) => chunk.kind === 'tool')
  let released = false
  const pending = $.tool
    .call({ tool: call?.kind === 'tool' ? call.name : '', tool_use_id: call?.kind === 'tool' ? call.id : '' } as never)
    .then((result) => {
      released = true
      return result
    })
  await clock.settle()
  const before = released
  let answer = ''
  let continued: unknown
  let continuation: Promise<unknown> | undefined
  try {
    if (before) {
      const spawn = await run($, { ...step, index: 1 })
      const tool = spawn.chunks.find((chunk) => chunk.kind === 'tool')
      expect(tool?.kind === 'tool' && tool.name).toBe('Agent')
      await $.agent.spawn({
        tool_use_id: tool?.kind === 'tool' ? tool.id : '',
        subagentType: 'via:codex',
        prompt: 'List acp',
        description: 'List acp',
        provider: { plugin: 'engine', tier: 'core' },
        parentModel: 'codex',
        parentAgentId: 'a1',
        background: true,
        fork: false,
      })
      const child = run($, { ...STEP, turnId: 'nested', agentId: 'n1' })
      const wait = await run($, { ...step, index: 2 })
      expect(wait.result.toolUses[0]?.input).toEqual({ kind: 'wait', title: 'Waiting for wait' })
      const next = wait.chunks.find((chunk) => chunk.kind === 'tool')
      continuation = $.tool
        .call({ tool: next?.kind === 'tool' ? next.name : '', tool_use_id: next?.kind === 'tool' ? next.id : '' } as never)
        .then((result) => {
          continued = result
          return result
        })
      await clock.settle()
      answer = (await child).result.answer
      expect(continued).toBeUndefined()
    }
  } finally {
    release()
    await pending
    if (continuation) await continuation
  }
  expect(before).toBe(true)
  expect(answer).toBe('steps.ts\n\n— answered by codex subagent, gpt-6-luna')
  expect(continued).toEqual({ result: 'parent output' })
  const parallel = await run($, { ...step, index: 3 })
  const parallelTool = parallel.chunks.find((chunk) => chunk.kind === 'tool')
  expect(
    await $.tool.call({
      tool: parallelTool?.kind === 'tool' ? parallelTool.name : '',
      tool_use_id: parallelTool?.kind === 'tool' ? parallelTool.id : '',
    } as never),
  ).toEqual({ result: 'parallel output' })
  const last = await run($, { ...step, index: 4 })
  expect(last.result.toolUses).toEqual([])
  expect(last.result.answer).toContain('It found steps.ts.')
  expect(requests).toBe(1)
})

test('a subagent of a run that replaced one still stopping keeps its own view; the old one ends as stopped', async ($, on) => {
  const clock = mock.clock(on)
  agentStore(on, { a1: { harness: 'codex' } })
  mock.env(on, { HOME: '/home/u' })
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'parent', type: 'via:codex' })] }))
  on('session.messages', () => ({ value: [] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  on('fs.write', () => ({ value: undefined }))
  on('process.run', () => ({ value: NODE }))
  let nested = 0
  on('agent.spawn', (_, e) => {
    nested += 1
    return { agentId: `n${nested}`, model: e.model ?? 'codex' }
  })
  const line = (events: unknown[]) => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
  let stop!: () => void
  const stopping = new Promise<void>((resolve) => {
    stop = resolve
  })
  let finish!: () => void
  const finishing = new Promise<void>((resolve) => {
    finish = resolve
  })
  let runs = 0
  child(
    on,
    async function* (_, _e, next) {
      runs += 1
      const isOld = runs === 1
      yield { stream: 'stdout', text: line([...CAPTURED.slice(0, 5), CAPTURED[10]]) }
      if (!isOld) {
        await finishing
        yield { stream: 'stdout', text: line([CAPTURED[9], CAPTURED[11], CAPTURED[13]]) }
        return { value: { code: 0, signal: null } }
      }
      await new Promise<void>((resolve) => {
        if (next.signal.aborted) resolve()
        next.signal.addEventListener('abort', () => resolve(), { once: true })
      })
      return { value: { code: null, signal: 'SIGTERM' } }
    },
    { sending: (text) => (text.trim() === STOP ? stopping : undefined) },
  )
  const spawnedBy = async (turnId: string) => {
    await $.turn.start({ turnId, text: 'go', agentId: 'a1' })
    const { chunks } = await run($, { ...STEP, turnId })
    const tool = chunks.find((chunk) => chunk.kind === 'tool')
    expect(tool?.kind === 'tool' && tool.name).toBe('Agent')
    const { agentId } = await $.agent.spawn({
      tool_use_id: tool?.kind === 'tool' ? tool.id : '',
      subagentType: 'via:codex',
      prompt: 'List acp',
      description: 'List acp',
      provider: { plugin: 'engine', tier: 'core' },
      parentModel: 'codex',
      parentAgentId: 'a1',
      background: true,
      fork: false,
    })
    const [nestedRun] = await Promise.all([
      run($, { ...STEP, turnId: `nested-${turnId}`, agentId: agentId ?? '' }),
      runTurn($, { ...STEP, turnId, index: 1 }),
    ])
    return nestedRun
  }
  const old = spawnedBy('t1')
  await clock.settle()
  const fresh = spawnedBy('t2')
  await clock.settle()
  expect(runs).toBe(2)
  stop()
  await clock.settle()
  finish()
  expect((await old).result.answer).toContain('The codex subagent failed: the harness run was stopped')
  expect((await fresh).result.answer).toBe('steps.ts\n\n— answered by codex subagent, gpt-6-luna')
})

test('a handed question moved up behind a spawn answerCall took is shown at its place, before what the harness said after it', async ($, on) => {
  const clock = mock.clock(on)
  agentStore(on, { a1: { harness: 'codex' } })
  mock.env(on, { HOME: '/home/u' })
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'parent', type: 'via:codex' })] }))
  on('session.messages', () => ({ value: [] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  on('fs.write', () => ({ value: undefined }))
  on('process.run', () => ({ value: NODE }))
  on('agent.spawn', (_, e) => ({ agentId: 'a1', model: e.model ?? 'codex' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const opener = () => {
    let open!: () => void
    const opened = new Promise<void>((resolve) => {
      open = resolve
    })
    return { open, opened }
  }
  const [called, spawned, ended] = [opener(), opener(), opener()]
  const form = (id: string) => ({
    relay: 'question',
    id,
    mode: 'form',
    message: `Which target for ${id}?`,
    requestedSchema: { type: 'object', properties: { target: { type: 'string', enum: ['staging', 'production'] } } },
  })
  const said = (text: string, messageId: string) => ({
    sessionId: ROOT,
    update: { content: { text, type: 'text' }, messageId, sessionUpdate: 'agent_message_chunk' },
  })
  const line = (events: unknown[]) => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
  child(on, async function* (_, _e, next) {
    yield { stream: 'stdout', text: line([CAPTURED[0], CAPTURED[1], form('q1'), form('q2')]) }
    await called.opened
    yield { stream: 'stdout', text: line([CAPTURED[6]]) }
    await spawned.opened
    yield { stream: 'stdout', text: line([said('<T1>', 'm1'), ...CAPTURED.slice(2, 5), CAPTURED[10]]) }
    await ended.opened
    yield { stream: 'stdout', text: line([said('<T2>', 'm2'), CAPTURED[12]]) }
    await new Promise<void>((resolve) => {
      if (next.signal.aborted) resolve()
      next.signal.addEventListener('abort', () => resolve(), { once: true })
    })
    return { value: { code: null, signal: 'SIGTERM' } }
  })
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.agent.spawn({
    tool_use_id: 'toolu_spawn',
    subagentType: 'via:codex',
    prompt: 'go',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
  })
  await $.turn.start({ turnId: 'parent', text: 'go', agentId: 'a1' })
  let index = 0
  const step = async () => {
    const done = await run($, { ...STEP, turnId: 'parent', index })
    index += 1
    return done
  }
  const answer = (chunks: TurnStepChunk[]) => {
    const tool = chunks.find((c) => c.kind === 'tool')
    const input = chunks.find((c) => c.kind === 'input')
    if (tool?.kind !== 'tool' || tool.name !== 'mcp__plugin_via_step__step') throw new Error('the step shows no call of the step tool')
    const args = input?.kind === 'input' ? (JSON.parse(input.json) as Record<string, unknown>) : {}
    return $.tool.call({ tool: tool.name, tool_use_id: tool.id, ...args } as never) as Promise<{ result?: unknown }>
  }
  const tools = (chunks: TurnStepChunk[]) => chunks.flatMap((c) => (c.kind === 'tool' ? [c.name] : []))
  expect((await answer((await step()).chunks)).result).toMatch(/^Handed to the main agent:/)
  expect(tools((await step()).chunks)).toEqual(['SendMessage'])
  expect((await answer((await step()).chunks)).result).toMatch(/^Handed to the main agent, after the question it was already asked/)
  called.open()
  const x = answer((await step()).chunks)
  await clock.settle()
  spawned.open()
  expect((await x).result).toBe('The harness tool is still running; showing its subagent now.')
  const reply = await $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'q1: staging', tool_use_id: 'm1' })
  expect(reply.result).toMatchObject({ success: true })
  expect(tools((await step()).chunks)).toEqual(['Agent'])
  const waiting = await step()
  expect(waiting.result.toolUses[0]?.input).toEqual({ kind: 'wait', title: 'Waiting for wait' })
  const rest = answer(waiting.chunks)
  await clock.settle()
  ended.open()
  await rest
  const { chunks } = await step()
  const text = chunks.map((c) => (c.kind === 'text' ? c.text : '')).join('')
  expect(text, 'what the harness said before the spawn is shown').toContain('<T1>')
  expect(tools(chunks), 'the handed question comes next, in the same step').toEqual(['SendMessage'])
  expect(text, 'what the harness said after the question moved up waits for the next step').not.toContain('<T2>')
})

test("a harness's message from a child session goes to that child; from the root or no session, to the run", () => {
  const parse = relayEvents()
  parse(JSON.stringify(CAPTURED[0]))
  parse(JSON.stringify(CAPTURED[1]))
  const peersLine = (session?: string) => JSON.stringify({ relay: 'peers', id: 'p2', ...(session === undefined ? {} : { session }) })
  expect(parse(peersLine(CHILD))).toEqual([{ k: 'peers', id: 'p2', child: CHILD }])
  expect(parse(peersLine())).toEqual([{ k: 'peers', id: 'p2' }])
  const peerLine = (session?: string) =>
    JSON.stringify({ relay: 'peer', id: 'p1', to: 'main', message: 'hi', ...(session === undefined ? {} : { session }) })
  const peer: Norm = { k: 'peer', id: 'p1', to: 'main', message: 'hi' }
  expect(parse(peerLine(CHILD))).toEqual([of(CHILD, peer)])
  expect(parse(peerLine(ROOT))).toEqual([peer])
  expect(parse(peerLine())).toEqual([peer])
})

test("a child's message goes out as that nested agent's own SendMessage, its answer owed to the run that holds the harness", async () => {
  const w = world()
  route(w, 'a1', 'via:claude', { k: 'child', id: 'c', parent: 'root', title: 'Review' })
  w.nested.set('n1', 'a1/c#1')
  route(w, 'a1', 'via:claude', of('c', { k: 'peer', id: 'p1', to: 'main', message: 'hi' }))
  const job = startJob('t1', () =>
    childRun(w, {
      agentId: 'n1',
      name: 'claude',
      e: { turnId: 't1', index: 0 },
      signal: new AbortController().signal,
      handback: false,
      wait: () => new Promise(() => {}),
    }),
  )
  const peers = new Map<string, { agentId: string; id: string }>()
  const steps = {
    ...w,
    tool: 'mcp__plugin_via_step__step',
    jobs: new Map([['n1', job]]),
    calls: new Map(),
    spawns: new Map(),
    handed: new Map(),
    peers,
  }
  const signal = new AbortController().signal
  const first = await drain(
    pump(steps, { job, e: { turnId: 't1', index: 0, agentId: 'n1' }, signal, wait: () => new Promise<void>(() => {}) }),
  )
  const [use] = first.result.toolUses
  expect(use).toMatchObject({ name: 'SendMessage', input: { to: 'main', message: 'hi' } })
  expect([...peers.values()]).toEqual([{ agentId: 'a1', id: 'p1' }])
})

test('a nested agent is found by the run and child session it shows; the newest when the child ran twice', () => {
  const nested = new Map([
    ['n1', 'a1/c#1'],
    ['n2', 'a1/c#2'],
    ['n3', 'a1/cc#1'],
    ['n4', 'a2/c#1'],
  ])
  expect(nestedFor(nested, 'a1', 'c')).toBe('n2')
  expect(nestedFor(nested, 'a1', 'd')).toBeUndefined()
})
