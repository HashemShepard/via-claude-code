import type { AgentInfo, TurnStepChunk } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { RelayLine } from '../hooks/harness/core/wire-relay'
import { child, STOP } from './child'
import { agentInfo, bottom, run, runTurn, STEP, type TestOn } from './helpers'

const SID = 'pi-a1'
const OPENING: RelayLine[] = [
  { relay: 'session', sessionId: SID, cwd: '/repo' },
  { relay: 'model', name: 'openrouter/kimi' },
  { relay: 'steered' },
]
const MESSAGE = 'The parser drops the last line of every file it reads, so the test fixture never matches\nSee hooks/parser.ts:12.'
const peer = (line: Omit<Extract<RelayLine, { relay: 'peer' }>, 'relay'>): RelayLine => ({ relay: 'peer', ...line })
const replyOf = (peer: string, ok: boolean, text: string) => JSON.stringify({ peer, ok, text })
const STOPPED = 'the via agent stopped before the call finished'

function arrange(on: TestOn, events: readonly unknown[], agents?: () => readonly AgentInfo[]) {
  const clock = mock.clock(on)
  const store = bottom(on, undefined, undefined, undefined, undefined, agents)
  on('session.messages', () => {
    throw new Error('the transcript was read')
  })
  const spawns = child(on, async function* (_, _e, next) {
    yield { stream: 'stdout' as const, text: `${events.map((event) => JSON.stringify(event)).join('\n')}\n` }
    await new Promise<void>((resolve) => {
      if (next.signal.aborted) resolve()
      else next.signal.addEventListener('abort', () => resolve(), { once: true })
    })
    return { value: { code: 0, signal: null } }
  })
  return { clock, spawns, store }
}

const used = (chunks: readonly TurnStepChunk[]) =>
  chunks.flatMap((chunk, at) => {
    const input = chunks[at + 1]
    return chunk.kind === 'tool' && input?.kind === 'input'
      ? [{ id: chunk.id, name: chunk.name, input: JSON.parse(input.json) as unknown }]
      : []
  })

const ON = { options: { peerMessages: true } }
const SENT = { result: { success: true, message: 'Message sent to main.' } }

const CALLED = {
  'went through': { answer: SENT, ok: true, text: 'Message sent to main.' },
  'came back unsent': {
    answer: { result: { success: false, message: 'No agent named "rex" is reachable.' } },
    ok: false,
    text: 'No agent named "rex" is reachable.',
  },
  'came back with no message': { answer: { result: { delivered: 1 } }, ok: true, text: '{"delivered":1}' },
  'was refused': {
    answer: { deny: 'Permission to use SendMessage was denied.' },
    ok: false,
    text: 'Permission to use SendMessage was denied.',
  },
}
for (const [what, { answer, ok, text }] of Object.entries(CALLED)) {
  test(
    `a harness's message becomes the via agent's own SendMessage, answered from that call's own result when it ${what}, with no transcript read`,
    ON,
    async ($, on) => {
      const { clock, spawns } = arrange(on, [...OPENING, peer({ id: 'p1', to: 'main', message: MESSAGE })])
      on('tool.call', { tool: 'SendMessage' }, () => answer)
      await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
      const first = await run($)
      expect(first.result.stopReason).toBe('tool_use')
      const [use, ...more] = used(first.chunks)
      expect(more).toEqual([])
      expect(use).toEqual({
        id: expect.any(String),
        name: 'SendMessage',
        input: { to: 'main', message: MESSAGE },
      })
      expect(spawns[0]?.lines?.slice(1)).toEqual([])
      const rest = run($, { ...STEP, index: 1 })
      const outcome = await $.tool.call({ tool: 'SendMessage', ...(use?.input as object), tool_use_id: use?.id, agentId: 'a1' } as never)
      expect(outcome).toEqual(answer)
      await clock.settle()
      expect(spawns[0]?.lines?.slice(1)).toEqual([replyOf('p1', ok, text)])
      await clock.advance(30 * 60 * 1000)
      await rest
      expect(spawns[0]?.lines?.slice(1)).toEqual([replyOf('p1', ok, text), STOP])
    },
  )
}

test(
  "a harness's message whose SendMessage call throws, as nothing beneath via answers it, is refused on the relay's stdin, and the call still throws",
  ON,
  async ($, on) => {
    const { clock, spawns } = arrange(on, [...OPENING, peer({ id: 'p2', to: 'main', message: 'ping' })])
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const first = await run($)
    const [use] = used(first.chunks)
    const rest = run($, { ...STEP, index: 1 })
    await expect(
      $.tool.call({ tool: 'SendMessage', ...(use?.input as object), tool_use_id: use?.id, agentId: 'a1' } as never),
    ).rejects.toThrow('no implementation for tool.call')
    await clock.settle()
    expect(spawns[0]?.lines?.slice(1)).toEqual([replyOf('p2', false, 'via could not send the message.')])
    await clock.advance(30 * 60 * 1000)
    await rest
  },
)

const EMPTY: Record<string, Omit<Extract<RelayLine, { relay: 'peer' }>, 'relay' | 'id'>> = {
  'an empty recipient': { to: '', message: 'hello' },
  'an empty message': { to: 'main', message: '' },
}
for (const [what, fields] of Object.entries(EMPTY)) {
  test(`a harness's message with ${what} makes no step and puts nothing on the relay's stdin`, ON, async ($, on) => {
    const { clock, spawns } = arrange(on, [...OPENING, peer({ id: 'p3', ...fields })])
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const pending = run($)
    await clock.settle()
    expect(spawns[0]?.lines?.slice(1)).toEqual([])
    await clock.advance(30 * 60 * 1000)
    const { chunks } = await pending
    expect(used(chunks).map((use) => use.name)).not.toContain('SendMessage')
    expect(spawns[0]?.lines?.slice(1)).toEqual([STOP])
  })
}

test(
  "a run stopped while the via agent's call is open refuses that call on the relay's stdin before asking it to stop",
  ON,
  async ($, on) => {
    const { clock, spawns } = arrange(on, [...OPENING, peer({ id: 'p4', to: 'main', message: 'done?' })])
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const first = await run($)
    expect(used(first.chunks).map((use) => use.name)).toEqual(['SendMessage'])
    const rest = run($, { ...STEP, index: 1 })
    await clock.settle()
    expect(spawns[0]?.lines?.slice(1)).toEqual([])
    await clock.advance(30 * 60 * 1000)
    await rest
    expect(spawns[0]?.lines?.slice(1)).toEqual([replyOf('p4', false, STOPPED), STOP])
  },
)

test("a harness's message while its own tool call is held answers that call at once, then sends the message", ON, async ($, on) => {
  const calling = {
    sessionId: SID,
    update: { sessionUpdate: 'tool_call_update', toolCallId: 'mcp-1', title: 'via message', kind: 'other', status: 'in_progress' },
  }
  const { clock, spawns } = arrange(on, [...OPENING, calling, peer({ id: 'p5', to: 'main', message: 'ping' })])
  on('tool.call', { tool: 'SendMessage' }, () => SENT)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const first = await runTurn($)
  expect(first.calls).toEqual([{ result: 'The harness tool is still running; sending its message now.' }])
  const [, send] = used(first.chunks)
  expect(send).toEqual({ id: expect.any(String), name: 'SendMessage', input: { to: 'main', message: 'ping' } })
  await $.tool.call({ tool: 'SendMessage', ...(send?.input as object), tool_use_id: send?.id, agentId: 'a1' } as never)
  const next = await run($, { ...STEP, index: first.result.index + 1 })
  expect(used(next.chunks).map((use) => use.input)).toEqual([{ kind: 'wait', title: 'Waiting for via message' }])
  expect(spawns[0]?.lines?.slice(1)).toEqual([replyOf('p5', true, 'Message sent to main.')])
  await clock.advance(30 * 60 * 1000)
})

const SWITCH = { 'is off by default': { options: {}, env: undefined }, 'is on': { options: { peerMessages: true }, env: '1' } }
for (const [what, { options, env }] of Object.entries(SWITCH)) {
  test(`the relay's env asks for the peer tool only when the peerMessages option ${what}`, { options }, async ($, on) => {
    const { clock, spawns } = arrange(on, OPENING)
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const pending = run($)
    await clock.settle()
    expect(spawns[0]?.env?.RELAY_PEER).toBe(env)
    await clock.advance(30 * 60 * 1000)
    await pending
  })
}

test(
  "a harness's message refused at Claude Code's permission check still answers the harness, at once",
  { options: { peerMessages: true } },
  async ($, on) => {
    const { clock, spawns } = arrange(on, [...OPENING, peer({ id: 'p7', to: 'main', message: 'ping' })])
    on('tool.check', { tool: 'SendMessage' }, () => ({ decision: 'deny' as const, reason: 'A SendMessage rule denies it.' }))
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const first = await run($)
    const [use] = used(first.chunks)
    const rest = run($, { ...STEP, index: 1 })
    await $.tool.call({ tool: 'SendMessage', ...(use?.input as object), tool_use_id: use?.id, agentId: 'a1' } as never)
    await clock.settle()
    const [reply] = (spawns[0]?.lines?.slice(1) ?? []).map((line) => JSON.parse(line) as { peer: string; ok: boolean; text: string })
    expect(reply).toMatchObject({ peer: 'p7', ok: false })
    expect(reply?.text).toContain('A SendMessage rule denies it.')
    await clock.advance(30 * 60 * 1000)
    await rest
  },
)

const SESSION_AGENTS = [
  agentInfo({ id: 'a1', description: 'Port the parser', type: 'via:pi' }),
  { ...agentInfo({ id: 'a2', description: 'Review the port', type: 'via:codex' }), name: 'reviewer', status: 'idle' as const },
  agentInfo({ id: 'a3', description: 'Find the callers', type: 'Explore' }),
  { ...agentInfo({ id: 'a4', description: 'Check one', type: 'general-purpose' }), name: 'checker' },
  { ...agentInfo({ id: 'a5', description: 'Check two', type: 'general-purpose' }), name: 'checker' },
]

test(
  "a harness's agents call is answered from this session's agents: main first, then each other agent by what SendMessage takes, never itself, and sends nothing",
  ON,
  async ($, on) => {
    const { clock, spawns } = arrange(on, [...OPENING, { relay: 'peers', id: 'p9' }], () => SESSION_AGENTS)
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const pending = run($)
    await clock.settle()
    expect(spawns[0]?.lines?.slice(1)).toEqual([
      replyOf(
        'p9',
        true,
        [
          'main: the lead of this session',
          'reviewer: via:codex, idle, Review the port',
          'a3: Explore, running, Find the callers',
          'a4: general-purpose, running, Check one',
          'a5: general-purpose, running, Check two',
        ].join('\n'),
      ),
    ])
    await clock.advance(30 * 60 * 1000)
    const step = await pending
    expect(used(step.chunks).filter((use) => use.name === 'SendMessage')).toEqual([])
  },
)

test("a harness's agents call leaves out harnesses' own subagents, those of an earlier process too", ON, async ($, on) => {
  const { clock, spawns, store } = arrange(on, [...OPENING, { relay: 'peers', id: 'p9' }], () => SESSION_AGENTS)
  store.seed('a3', { harness: 'codex', nested: true })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  const reply = JSON.parse(spawns[0]?.lines?.[1] ?? '{}') as { text?: string }
  expect(reply.text).toContain('reviewer: via:codex')
  expect(reply.text).not.toContain('a3')
  await clock.advance(30 * 60 * 1000)
  await pending
})

test("a harness's agents call that can't read the agent list still answers the harness, at once", ON, async ($, on) => {
  const clock = mock.clock(on)
  let broken = false
  bottom(on, undefined, undefined, undefined, undefined, () => {
    if (broken) throw new Error('the agent list is gone')
    return SESSION_AGENTS
  })
  let release = () => {}
  const asked = new Promise<void>((resolve) => {
    release = resolve
  })
  const lines = (events: readonly unknown[]) => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
  const spawns = child(on, async function* (_, _e, next) {
    yield { stream: 'stdout' as const, text: lines(OPENING) }
    await asked
    yield { stream: 'stdout' as const, text: lines([{ relay: 'peers', id: 'p9' }]) }
    await new Promise<void>((resolve) => {
      if (next.signal.aborted) resolve()
      else next.signal.addEventListener('abort', () => resolve(), { once: true })
    })
    return { value: { code: 0, signal: null } }
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = run($)
  await clock.settle()
  broken = true
  release()
  await clock.settle()
  const [reply, ...more] = (spawns[0]?.lines?.slice(1) ?? []).map((line) => JSON.parse(line) as { peer: string; ok: boolean; text: string })
  expect(more).toEqual([])
  expect(reply).toMatchObject({ peer: 'p9', ok: false })
  expect(reply?.text).toStartWith('via could not list the agents: ')
  await clock.advance(30 * 60 * 1000)
  await pending
})
