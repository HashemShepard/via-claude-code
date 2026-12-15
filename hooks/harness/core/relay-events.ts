import { isRecord } from '../../shared/json'
import { ask, blockText, question, unfinished } from './events'
import type { Norm } from './norm'
import { sessionStep } from './session-events'
import { type SessionState, sessionState, type Update } from './session-state'
import type { SessionUpdate, UsageRead } from './wire'
import type { Heard, RelayKind, Unchecked } from './wire-relay'

export type Message = { to?: string; from?: string; other?: string; blocks: unknown[]; said: boolean }

export type RelayState = {
  readonly from: string
  live: boolean
  working: boolean
  cwd: string
  root: string | undefined
  readonly own: SessionState
  readonly children: Map<string, SessionState>
  readonly messages: Map<string, Message>
  readonly waiting: Set<string>
  kept: boolean
  moving: ReadonlySet<string> | undefined
  readonly heldNotices: Norm[]
}

export function relayState(from: string): RelayState {
  return {
    from,
    live: false,
    working: false,
    cwd: '',
    root: undefined,
    own: sessionState(from),
    children: new Map(),
    messages: new Map(),
    waiting: new Set(),
    kept: false,
    moving: undefined,
    heldNotices: [],
  }
}

const SHOWN: ReadonlySet<string> = new Set(['message', 'text', 'thinking', 'plan', 'call', 'called', 'notice'])

const ENDS: readonly RelayKind[] = ['interrupted', 'error', 'done']

type Seen = { session: string | undefined; ending: boolean }
type LineHandlers = {
  [K in SessionUpdate['sessionUpdate']]?: (state: RelayState, update: Update<K>, seen: Seen) => Norm[]
}
type RelayHandlers = { [K in RelayKind]: (state: RelayState, event: Extract<Heard, { relay: K }>) => Norm[] }

const idOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

const outgoing = (m: Message, session: string) => (m.to !== undefined ? m.to !== session : m.from === session)

const held = (moving: ReadonlySet<string> | undefined, session: string, m: Message | undefined, sent: boolean) =>
  (moving !== undefined && !moving.has(session) && !(sent && m?.to !== undefined && moving.has(m.to))) || (sent && m?.to === undefined)

const failureOf = (error: unknown) => (isRecord(error) && typeof error.message === 'string' ? error.message : 'error')

const parseLine = (line: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(line)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

const movingOf = (u: SessionUpdate, session: string | undefined): ReadonlySet<string> =>
  new Set([session, u.sessionUpdate === 'subagent_update' ? u.sessionId : undefined].filter((s) => typeof s === 'string'))

const modelOf = (configUpdate: Update<'config_option_update'>) => {
  const option = (Array.isArray(configUpdate.configOptions) ? configUpdate.configOptions : []).find(
    (o) => isRecord(o) && o.category === 'model',
  )
  return isRecord(option) && typeof option.currentValue === 'string' ? option.currentValue : undefined
}

const childUpdate = (_: RelayState, update: Update<'subagent_update'>, seen: Seen): Norm[] => {
  if (typeof update.sessionId !== 'string' || seen.session === undefined) return []
  const now = isRecord(update.state) ? update.state : undefined
  const state = typeof now?.state === 'string' ? now.state : undefined
  const idle = now?.state === 'idle' ? now : undefined
  const failure = idle?.stopReason === 'error' ? failureOf(idle.error) : unfinished(idle?.stopReason)
  return [
    {
      k: 'child',
      id: update.sessionId,
      parent: seen.session,
      ...(typeof update.title === 'string' ? { title: update.title } : {}),
      ...(typeof update.description === 'string' ? { description: update.description } : {}),
      ...(state ? { state } : {}),
      ...(failure ? { failure } : {}),
      ...(idle?.stopReason === 'cancelled' ? { cancelled: true } : {}),
    },
  ]
}

const entry = (state: RelayState, key: string) => {
  const found = state.messages.get(key)
  if (found) return found
  const made: Message = { blocks: [], said: false }
  state.messages.set(key, made)
  return made
}

const link = (state: RelayState, first: string, second: string) => {
  entry(state, first).other = second
  entry(state, second).other = first
}

const said = (s: RelayState, blocks: readonly unknown[]) =>
  blocks
    .map((block) => blockText(block, s.from))
    .filter(Boolean)
    .join('')

const keepWhole = (state: RelayState, messageUpdate: Update<'session_message'>, key: string, session: string) => {
  const message = entry(state, key)
  if (messageUpdate.recipientSessionId !== undefined) message.to = idOf(messageUpdate.recipientSessionId)
  if (messageUpdate.senderSessionId !== undefined) message.from = idOf(messageUpdate.senderSessionId)
  if (messageUpdate.content !== undefined) message.blocks = Array.isArray(messageUpdate.content) ? [...messageUpdate.content] : []
  const sent = outgoing(message, session)
  if (sent && message.to !== undefined && typeof messageUpdate.recipientMessageId === 'string')
    link(state, key, `${message.to}\n${messageUpdate.recipientMessageId}`)
  if (!sent && message.from !== undefined && typeof messageUpdate.senderMessageId === 'string')
    link(state, key, `${message.from}\n${messageUpdate.senderMessageId}`)
}

const keep = (state: RelayState, update: Update<'session_message' | 'session_message_chunk'>, seen: Seen): Norm[] => {
  const session = seen.session
  if (session === undefined) return []
  state.kept = true
  if (typeof update.messageId !== 'string') return []
  const key = `${session}\n${update.messageId}`
  const message = entry(state, key)
  if (update.sessionUpdate === 'session_message') keepWhole(state, update, key, session)
  else if (isRecord(update.content)) message.blocks.push(update.content)
  if (!message.said) state.waiting.add(key)
  return []
}

const toldTo = (s: RelayState, to: string, t: string): Norm =>
  to === s.root ? { k: 'told', t } : { k: 'of', child: to, norm: { k: 'told', t } }

const tell = (state: RelayState, message: Message, sent: boolean, session: string): Norm | undefined => {
  if (message.said) return undefined
  const other = message.other === undefined ? undefined : state.messages.get(message.other)
  if (other?.said) {
    message.said = true
    return undefined
  }
  const text = said(state, message.blocks)
  if (!text || (sent && other !== undefined && said(state, other.blocks))) return undefined
  message.said = true
  if (other) other.said = true
  return toldTo(state, sent ? (message.to as string) : session, text)
}

const flush = (state: RelayState): Norm[] => {
  const out: Norm[] = []
  for (const key of state.waiting) {
    const session = key.slice(0, key.indexOf('\n'))
    const message = state.messages.get(key)
    const sent = message !== undefined && outgoing(message, session)
    if (held(state.moving, session, message, sent)) continue
    state.waiting.delete(key)
    const told = message === undefined ? undefined : tell(state, message, sent, session)
    if (told) out.push(told)
  }
  return out
}

const finished = (state: RelayState, stopReason: unknown, raw: unknown): Norm[] => {
  const usage: Unchecked<Record<UsageRead, unknown>> = isRecord(raw) ? raw : {}
  const output = typeof usage.outputTokens === 'number' ? usage.outputTokens : 0
  const why = unfinished(stopReason)
  return [
    { k: 'usage', usage: { input: state.own.context, cacheRead: 0, cacheWrite: 0, output } },
    ...(why ? [{ k: 'unfinished', why } as const] : []),
  ]
}

const relayKinds: RelayHandlers = {
  session: (state, event) => {
    if (typeof event.cwd === 'string' && event.cwd) state.cwd = event.cwd.replace(/\/+$/, '')
    if (typeof event.sessionId === 'string') state.root = event.sessionId
    return typeof event.sessionId === 'string' ? [{ k: 'session', id: event.sessionId }] : []
  },
  model: (_, e) => (typeof e.name === 'string' ? [{ k: 'model', name: e.name }] : []),
  steered: (state) => {
    state.live = true
    state.working = true
    state.own.speaking = undefined
    return [{ k: 'steered' }, ...state.heldNotices.splice(0)]
  },
  interrupted: (state) => {
    state.live = false
    return [{ k: 'interrupted' }, { k: 'tool', t: '\n▸ interrupted\n' }]
  },
  question_closed: (_, e) => (typeof e.id === 'string' ? [{ k: 'question-closed', id: e.id }] : []),
  question: (_, event) => {
    const asked = question(event)
    return asked ? [{ k: 'question', question: asked }] : []
  },
  ask: (_, event) => {
    const asked = ask(event)
    return asked ? [{ k: 'ask', ask: asked }] : []
  },
  error: (_, e) => [{ k: 'error', message: typeof e.message === 'string' ? e.message : 'the relay failed' }],
  session_lost: () => [{ k: 'lost' }],
  agent_exit: () => [],
  done: () => [],
  forgotten: () => [],
}

const relayLine = (state: RelayState, event: Heard): Norm[] => {
  if (!ENDS.includes(event.relay)) state.moving = new Set()
  if (!Object.hasOwn(relayKinds, event.relay)) return []
  return (relayKinds[event.relay] as (state: RelayState, event: Heard) => Norm[])(state, event)
}

const stateUpdate = (state: RelayState, update: Update<'state_update'>, seen: Seen): Norm[] => {
  if (!seen.ending) return []
  const failed = update.stopReason === 'error' ? [{ k: 'error', message: failureOf(update.error) } as const] : []
  return [...finished(state, update.stopReason, update.usage), ...failed]
}

const lineKinds: LineHandlers = {
  state_update: stateUpdate,
  session_message: keep,
  session_message_chunk: keep,
  subagent_update: childUpdate,
}

const childOf = (state: RelayState, session: string) => {
  const known = state.children.get(session)
  if (known) return known
  const made = sessionState(state.from)
  state.children.set(session, made)
  return made
}

const nested = (state: RelayState, sessionUpdate: SessionUpdate, report: Record<string, unknown>, session: string): Norm[] => {
  if (sessionUpdate.sessionUpdate === 'config_option_update') {
    const value = modelOf(sessionUpdate)
    return value ? [{ k: 'of', child: session, norm: { k: 'model', name: value } }] : []
  }
  return sessionStep(childOf(state, session), { update: sessionUpdate, cwd: state.cwd, report }).flatMap((norm): Norm[] =>
    SHOWN.has(norm.k) ? [{ k: 'of', child: session, norm }] : [],
  )
}

const track = (state: RelayState, sessionUpdate: SessionUpdate, ofRoot: boolean) => {
  if (
    sessionUpdate.sessionUpdate === 'state_update' &&
    ofRoot &&
    (sessionUpdate.state === 'running' || sessionUpdate.state === 'requires_action')
  )
    state.working = true
  const ending = sessionUpdate.sessionUpdate === 'state_update' && sessionUpdate.state === 'idle' && ofRoot && state.working
  if (ending) state.working = false
  return ending
}

const update = (state: RelayState, event: Record<string, unknown>, sessionUpdate: SessionUpdate): Norm[] => {
  const session = typeof event.sessionId === 'string' ? event.sessionId : state.root
  const ofRoot = state.root === undefined || session === undefined || session === state.root
  const ending = track(state, sessionUpdate, ofRoot)
  state.moving = ending ? undefined : movingOf(sessionUpdate, session)
  if (Object.hasOwn(lineKinds, sessionUpdate.sessionUpdate)) {
    const handle = lineKinds[sessionUpdate.sessionUpdate] as ((state: RelayState, update: SessionUpdate, seen: Seen) => Norm[]) | undefined
    return handle?.(state, sessionUpdate, { session, ending }) ?? []
  }
  const report = isRecord(event._meta) ? event._meta : {}
  return ofRoot || session === undefined
    ? sessionStep(state.own, { update: sessionUpdate, cwd: state.cwd, report })
    : nested(state, sessionUpdate, report, session)
}

const read = (state: RelayState, line: string): Norm[] => {
  const event = parseLine(line)
  if (event === undefined) return []
  if (event.relay !== undefined) return typeof event.relay === 'string' ? relayLine(state, event as Heard) : []
  if (!isRecord(event.update) || typeof event.update.sessionUpdate !== 'string') return []
  const sessionUpdate = event.update as SessionUpdate
  if (state.live) return update(state, event, sessionUpdate)
  if (sessionUpdate.sessionUpdate === 'notice' && sessionUpdate.severity === 'warning') {
    const movingBefore = state.moving
    state.heldNotices.push(...update(state, event, sessionUpdate))
    state.moving = movingBefore
  }
  return []
}

export function relayStep(state: RelayState, line: string): Norm[] {
  state.kept = false
  state.moving = undefined
  const norms = read(state, line)
  return state.kept ? norms : [...flush(state), ...norms]
}

export function relayEvents(from = 'the agent'): (line: string) => Norm[] {
  const state = relayState(from)
  return (line) => relayStep(state, line)
}
