import { expect, test } from 'claude-code/testing'
import type { Norm } from '../hooks/harness/core/norm'
import { relayEvents } from '../hooks/harness/core/relay-events'
import { sessionStep } from '../hooks/harness/core/session-events'
import { sessionState } from '../hooks/harness/core/session-state'
import type { SessionUpdate } from '../hooks/harness/core/wire'

function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const WORDS = ['a', 'bc', 'def ', '\n', 'ü', 'gh.', '  ']
const STATUSES = ['pending', 'in_progress', 'completed', 'failed', 'cancelled', undefined]
const ENDED = new Set(['completed', 'failed', 'cancelled'])
const UNKNOWN = ['toString', 'constructor', 'hasOwnProperty', '__proto__', 'bogus', 'state_update', 'session_message', 'subagent_update']

type Session = { readonly updates: SessionUpdate[]; readonly texts: string[] }

function chunked(r: () => number, text: string): string[] {
  const cuts = [...new Set(Array.from({ length: Math.floor(r() * 4) }, () => Math.floor(r() * (text.length + 1))))].sort((a, b) => a - b)
  return [0, ...cuts].map((from, i) => text.slice(from, [...cuts, text.length][i]))
}

function noise(r: () => number, i: number): SessionUpdate[] {
  const x = r()
  const toolCallId = `c${Math.floor(r() * 5)}`
  if (x < 0.3)
    return [{ sessionUpdate: 'tool_call_update', toolCallId, title: `t${i}`, kind: 'execute', status: STATUSES[Math.floor(r() * 6)] }]
  if (x < 0.4)
    return [
      { sessionUpdate: 'tool_call_content_chunk', toolCallId, content: { type: 'content', content: { type: 'text', text: `o${i}` } } },
    ]
  if (x < 0.5) return [{ sessionUpdate: 'agent_thought_chunk', messageId: `h${i}`, content: { type: 'text', text: `h${i}` } }]
  return []
}

function session(seed: number): Session {
  const r = random(seed)
  const updates: SessionUpdate[] = []
  const texts: string[] = []
  for (let m = 0; m < 6; m += 1) {
    const messageId = `m${m}`
    const text = Array.from({ length: 1 + Math.floor(r() * 6) }, () => WORDS[Math.floor(r() * WORDS.length)]).join('')
    texts.push(text)
    const way = r()
    if (way < 0.4 || way >= 0.7)
      for (const t of chunked(r, text)) {
        updates.push({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text: t } }, ...noise(r, updates.length))
      }
    if (way >= 0.4)
      updates.push({ sessionUpdate: 'agent_message', messageId, content: chunked(r, text).map((t) => ({ type: 'text', text: t })) })
    updates.push(...noise(r, updates.length))
  }
  return { updates, texts }
}

const read = (updates: readonly SessionUpdate[]): Norm[][] => {
  const s = sessionState('the agent')
  return updates.map((update) => sessionStep(s, { update, cwd: '/w', report: {} }))
}

function said(norms: readonly Norm[]): string[] {
  const out: string[] = []
  for (const n of norms) {
    if (n.k === 'message') out.push('')
    else if (n.k === 'text') out.push(`${out.pop() ?? '(no message)'}${n.t}`)
  }
  return out
}

const seeds = Array.from({ length: 300 }, (_, i) => i + 1)

test("a session's messages read as their texts, each once and in order, however each was chunked and whether it also came whole", () => {
  for (const seed of seeds) {
    const { updates, texts } = session(seed)
    const norms = read(updates).flat()
    expect(said(norms)).toEqual(texts)
  }
})

test('a tool call starts once and ends once, ending only after an update with an end status, failed unless that status was completed', () => {
  for (const seed of seeds) {
    const { updates } = session(seed)
    const norms = read(updates).flat()
    for (const id of ['c0', 'c1', 'c2', 'c3', 'c4']) {
      const statuses = updates.flatMap((u) => (u.sessionUpdate === 'tool_call_update' && u.toolCallId === id ? [u.status] : []))
      const end = statuses.find((status) => typeof status === 'string' && ENDED.has(status))
      const started = end !== undefined || statuses.includes('in_progress')
      const calls = norms.flatMap((n, at) => (n.k === 'call' && n.id === id ? [at] : []))
      const ends = norms.flatMap((n, at) => (n.k === 'called' && n.id === id ? [{ at, failed: n.failed }] : []))
      expect(calls.length).toBe(started ? 1 : 0)
      expect(ends.map((e) => e.failed)).toEqual(end === undefined ? [] : [end !== 'completed'])
      for (const e of ends) expect(e.at).toBeGreaterThan(calls[0] ?? Number.POSITIVE_INFINITY)
    }
  }
})

test('a session keeps what it learned of a tool call only until that call ends', () => {
  for (const seed of seeds) {
    const { updates } = session(seed)
    const state = sessionState('the agent')
    for (const update of updates) sessionStep(state, { update, cwd: '/w', report: {} })
    const kept = [state.titles, state.paths, state.kinds, state.printed, state.reported, state.exits, state.streamed, state.terminalOutputs]
    for (const held of kept) for (const id of held.keys()) expect([id, state.ended.has(id)]).toEqual([id, false])
  }
})

test("an update of a kind a session doesn't read reads as nothing and leaves what the others read unchanged", () => {
  for (const seed of seeds) {
    const { updates } = session(seed)
    const r = random(seed * 7919)
    const mixed = updates.flatMap((u): { u: SessionUpdate; known: boolean }[] =>
      r() < 0.3
        ? [
            { u: { sessionUpdate: UNKNOWN[Math.floor(r() * UNKNOWN.length)] } as unknown as SessionUpdate, known: false },
            { u, known: true },
          ]
        : [{ u, known: true }],
    )
    const out = read(mixed.map((m) => m.u))
    expect(out.filter((_, i) => !mixed[i]?.known)).toEqual(out.filter((_, i) => !mixed[i]?.known).map(() => []))
    expect(out.filter((_, i) => mixed[i]?.known)).toEqual(read(updates))
  }
})

test("the relay reads each session's updates as that session alone would, the root's bare and each child's as of that child", () => {
  const sessions = ['root', 'kidA', 'kidB']
  for (const seed of seeds) {
    const each = sessions.map((_, n) => session(seed * 3 + n).updates)
    const r = random(seed)
    const pending = each.map((u) => [...u])
    const lines: string[] = []
    while (pending.some((p) => p.length > 0)) {
      const n = Math.floor(r() * sessions.length)
      const next = pending[n]?.shift()
      if (next === undefined) continue
      lines.push(JSON.stringify({ sessionId: sessions[n], update: next }))
    }
    const relay = relayEvents()
    relay(JSON.stringify({ relay: 'session', sessionId: 'root', cwd: '/w' }))
    relay(JSON.stringify({ relay: 'steered' }))
    const norms = lines.flatMap((line) => relay(line))
    sessions.forEach((name, n) => {
      const alone = read(each[n] ?? []).flat()
      const got =
        name === 'root' ? norms.filter((x) => x.k !== 'of') : norms.flatMap((x) => (x.k === 'of' && x.child === name ? [x.norm] : []))
      expect(got).toEqual(alone)
    })
  }
})

test("pi-acp's terminal output appends its updates, and a rolled window replaces earlier output", () => {
  const parse = relayEvents('pi')
  parse(JSON.stringify({ relay: 'session', sessionId: 'pi-a1', cwd: '/w' }))
  parse(JSON.stringify({ relay: 'steered' }))
  const update = (id: string, extra: Record<string, unknown>, _meta?: Record<string, unknown>) =>
    parse(
      JSON.stringify({
        sessionId: 'pi-a1',
        update: { sessionUpdate: 'tool_call_update', toolCallId: id, ...extra },
        ...(_meta ? { _meta } : {}),
      }),
    )
  update('b', { status: 'in_progress', kind: 'execute', title: 'for i in 1 2 3 4 5; do echo line$i; sleep 0.4; done; exit 3' })
  for (const number of [1, 2, 3, 4, 5])
    update('b', { status: 'in_progress' }, { terminal_output: { terminal_id: 'b', data: `line${number}\n` } })
  update('b', { status: 'in_progress' }, { terminal_output: { terminal_id: 'b', data: '\n\nCommand exited with code 3' } })
  const done = update('b', { status: 'failed' }, { terminal_exit: { terminal_id: 'b', exit_code: 1, signal: null } })
  const called = done.at(-1) as { output: string; failed: boolean }
  expect(called.failed).toBe(true)
  for (const number of [1, 2, 3, 4, 5]) expect(called.output.includes(`line${number}`)).toBe(true)
  expect(called.output.includes('Command exited with code 3')).toBe(true)
  update('r', { status: 'in_progress', kind: 'execute', title: 'seq 1 3000' })
  update('r', { status: 'in_progress' }, { terminal_output: { terminal_id: 'r', data: 'early-window\n' } })
  const shifted = `${Array.from({ length: 2000 }, (_, index) => `line${1002 + index}`).join('\n')}\n\n[Showing lines 1002-3001 of 3001…]\n\nCommand exited with code 3`
  update('r', { status: 'in_progress' }, { terminal_output: { terminal_id: 'r', data: shifted } })
  const rolled = update('r', { status: 'failed' }, { terminal_exit: { terminal_id: 'r', exit_code: 1, signal: null } })
  const rolledCalled = rolled.at(-1) as { output: string; failed: boolean }
  expect(rolledCalled.failed).toBe(true)
  expect(rolledCalled.output.endsWith('Command exited with code 3')).toBe(true)
  expect(rolledCalled.output.includes('early-window')).toBe(false)
  expect(rolledCalled.output.length).toBeLessThanOrEqual(2001)
})

test('an ask line passes its message and dialog kind through to the ask, and a message that is no string is ignored', () => {
  const parse = relayEvents('pi')
  const options = [
    { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
    { optionId: 'no', name: 'No', kind: 'reject_once' },
  ]
  expect(
    parse(
      JSON.stringify({
        relay: 'ask',
        id: 'a1',
        title: 'Delete it?',
        kind: 'other',
        message: 'It removes staging.',
        dialog: 'confirm',
        options,
      }),
    ),
  ).toEqual([
    { k: 'ask', ask: { id: 'a1', title: 'Delete it?', kind: 'other', message: 'It removes staging.', dialog: 'confirm', options } },
  ])
  expect(parse(JSON.stringify({ relay: 'ask', id: 'a2', title: 'Delete it?', kind: 'other', message: 42, options }))).toEqual([
    { k: 'ask', ask: { id: 'a2', title: 'Delete it?', kind: 'other', options } },
  ])
})

test('a delta call whose text says exited with code 0 still shows its real exit code 2', () => {
  const parse = relayEvents()
  parse(JSON.stringify({ relay: 'steered' }))
  const update = (extra: Record<string, unknown>, _meta?: Record<string, unknown>) =>
    parse(
      JSON.stringify({
        sessionId: 's1',
        update: { sessionUpdate: 'tool_call_update', toolCallId: 'w', ...extra },
        ...(_meta ? { _meta } : {}),
      }),
    )
  update({ status: 'in_progress', kind: 'execute', title: 'run worker' })
  update({}, { terminal_output_delta: { data: 'worker exited with code 0\n', terminal_id: 'w' } })
  const done = update({ status: 'failed' }, { terminal_exit: { exit_code: 2 } })
  expect(done.at(-1)).toEqual({ k: 'called', id: 'w', output: 'worker exited with code 0\nexit code 2', failed: true })
})
