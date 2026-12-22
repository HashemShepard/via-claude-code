import { isRecord } from '../../shared/json'
import { ask, question, unfinished } from './events'
import type { Norm } from './norm'
import { type RelayState, relayState } from './relay-state'
import { sessionStep } from './session-events'
import { flush, keep, type Seen } from './session-messages'
import { sessionState, type Update } from './session-state'
import type { SessionUpdate, UsageRead } from './wire'
import type { Heard, RelayKind, Unchecked } from './wire-relay'

const SHOWN: ReadonlySet<string> = new Set(['message', 'text', 'thinking', 'plan', 'call', 'called', 'notice'])

const ENDS: readonly RelayKind[] = ['interrupted', 'error', 'done']

type LineHandlers = {
  [K in SessionUpdate['sessionUpdate']]?: (state: RelayState, update: Update<K>, seen: Seen) => Norm[]
}
type RelayHandlers = { [K in RelayKind]: (state: RelayState, event: Extract<Heard, { relay: K }>) => Norm[] }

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

const count = (value: unknown) => (typeof value === 'number' ? value : 0)

const usedOf = (usage: Unchecked<Record<UsageRead, unknown>>): Norm[] => {
  if (typeof usage.inputTokens !== 'number' || typeof usage.totalTokens !== 'number') return []
  const input = usage.inputTokens
  const cacheRead = count(usage.cachedReadTokens)
  const cacheWrite = count(usage.cachedWriteTokens)
  const output = usage.totalTokens - input - cacheRead - cacheWrite
  const isWhole = usage.totalTokens > 0 && output >= count(usage.outputTokens)
  return isWhole ? [{ k: 'used', used: { input, cacheRead, cacheWrite, output } }] : []
}

const finished = (state: RelayState, stopReason: unknown, raw: unknown): Norm[] => {
  const usage: Unchecked<Record<UsageRead, unknown>> = isRecord(raw) ? raw : {}
  const why = unfinished(stopReason)
  return [
    { k: 'usage', usage: { input: state.own.context, cacheRead: 0, cacheWrite: 0, output: count(usage.outputTokens) } },
    ...usedOf(usage),
    ...(why ? [{ k: 'unfinished', why } as const] : []),
  ]
}

const peer = (state: RelayState, event: Extract<Heard, { relay: 'peer' }>): Norm[] => {
  if (typeof event.id !== 'string' || typeof event.to !== 'string' || !event.to || typeof event.message !== 'string' || !event.message)
    return []
  const norm: Norm = { k: 'peer', id: event.id, to: event.to, message: event.message }
  return [routed(state, event.session, norm)]
}

const childSession = (state: RelayState, session: unknown): { child?: string } =>
  typeof session === 'string' && state.root !== undefined && session !== state.root ? { child: session } : {}

const routed = (state: RelayState, session: unknown, norm: Norm): Norm => {
  const { child } = childSession(state, session)
  return child === undefined ? norm : { k: 'of', child, norm }
}

const peers = (state: RelayState, event: Extract<Heard, { relay: 'peers' }>): Norm[] =>
  typeof event.id === 'string' && event.id ? [{ k: 'peers', id: event.id, ...childSession(state, event.session) }] : []

const relayKinds: RelayHandlers = {
  session: (state, event) => {
    if (typeof event.cwd === 'string' && event.cwd) state.cwd = event.cwd.replace(/\/+$/, '')
    if (typeof event.sessionId === 'string') state.root = event.sessionId
    return typeof event.sessionId === 'string'
      ? [{ k: 'session', id: event.sessionId, ...(typeof event.cwd === 'string' && event.cwd ? { folder: event.cwd } : {}) }]
      : []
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
  quota: () => [],
  peer,
  peers,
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
