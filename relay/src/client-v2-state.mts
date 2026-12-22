import * as acp from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { signedOut } from './session.mts'
import type { Shell } from './shell.mts'

type Cancellable = { readonly terminal: Set<string>; readonly toolCall: Set<string>; readonly subagent: Set<string> }
export type State = {
  sessionId: string | undefined
  sentPrompt: boolean
  working: boolean
  latest: acp.IdleStateUpdate | undefined
  readonly inserted: Set<string>
  insertedBeforeLatest: Set<string>
  check: () => void
  readonly cancellable: Cancellable
  readonly background: Map<string, readonly acp.BackgroundWork[]>
  readonly helpers: Map<string, boolean>
  waitedForHelper: boolean
  lingering: object | undefined
  readonly inFlight: Set<{ cancelled: boolean }>
  openQuestions: number
  spokeV1: boolean | undefined
  interrupt: string | undefined
  finishing: boolean
  settling: boolean
  finish: (idle: acp.IdleStateUpdate) => void
  readonly queue: string[]
  images: boolean
  readonly refused: string[]
  goneOn: number
  held: acp.UpdateSessionNotification | undefined
  signIn: (() => Promise<unknown>) | undefined
  signingIn: boolean
  readonly unanswered: string[]
}
export type Link = { readonly ctx: acp.ClientContext; readonly shell: Shell; readonly st: State; readonly id: string }

export const newState = (): State => ({
  sessionId: undefined,
  sentPrompt: false,
  working: false,
  latest: undefined,
  inserted: new Set(),
  insertedBeforeLatest: new Set(),
  check: () => {},
  cancellable: { terminal: new Set(), toolCall: new Set(), subagent: new Set() },
  background: new Map(),
  helpers: new Map(),
  waitedForHelper: false,
  lingering: undefined,
  inFlight: new Set(),
  openQuestions: 0,
  spokeV1: undefined,
  interrupt: undefined,
  finishing: false,
  settling: false,
  finish: () => {},
  queue: [],
  images: false,
  refused: [],
  goneOn: 0,
  held: undefined,
  signIn: undefined,
  signingIn: false,
  unanswered: [],
})

const MAX_GO_ONS = 3

export const goesOn = (shell: Shell, st: State, stopReason: string | null | undefined): boolean =>
  stopReason === 'cancelled' && st.refused.length > 0 && st.goneOn < MAX_GO_ONS && st.interrupt === undefined && !shell.stopping()

export const needsSignIn = (shell: Shell, st: State, idle: acp.IdleStateUpdate): boolean =>
  st.signIn !== undefined && st.interrupt === undefined && !shell.stopping() && idle.stopReason === 'error' && signedOut(idle.error)

const heldBack = (shell: Shell, st: State, notification: acp.UpdateSessionNotification): boolean => {
  const { update } = notification
  if (notification.sessionId !== st.sessionId || !st.working) return false
  if (!acp.SessionUpdate.isStateUpdate(update) || !acp.StateUpdate.isIdle(update)) return false
  return goesOn(shell, st, update.stopReason) || needsSignIn(shell, st, update)
}

export const cancelling = (st: State): void => {
  for (const sent of st.inFlight) sent.cancelled = true
  st.refused.length = 0
}

const markVersion = (st: State, message: acp.AnyMessage): void => {
  if (st.spokeV1 !== undefined || !('result' in message)) return
  const { result } = message as { result?: { protocolVersion?: unknown; info?: unknown } | null }
  const version = result?.protocolVersion
  st.spokeV1 = (typeof version === 'number' && version < acp.PROTOCOL_VERSION) || result?.info === undefined
}

export const watchedStream = (shell: Shell, st: State): acp.Stream => {
  const raw = acp.ndJsonStream(shell.output, shell.input)
  return {
    writable: raw.writable,
    readable: raw.readable.pipeThrough(
      new TransformStream<acp.AnyMessage, acp.AnyMessage>({
        transform(message, controller) {
          markVersion(st, message)
          controller.enqueue(message)
        },
      }),
    ),
  }
}

const trackUserMessage = (st: State, update: acp.SessionUpdate): void => {
  if (!(acp.SessionUpdate.isUserMessage(update) || acp.SessionUpdate.isUserMessageChunk(update))) return
  if (st.inserted.has(update.messageId)) return
  st.inserted.add(update.messageId)
  st.latest = undefined
}

const trackToolCall = (shell: Shell, sessionId: string, update: acp.SessionUpdate): void => {
  if (acp.SessionUpdate.isToolCallUpdate(update)) shell.rememberToolCall(sessionId, update)
}

const trackCancel = (ids: Set<string>, id: string, capabilities: { readonly cancel?: unknown } | null | undefined): void => {
  if (capabilities?.cancel) ids.add(id)
  else ids.delete(id)
}

const isActive = (state: acp.StateUpdate): boolean => acp.StateUpdate.isRunning(state) || acp.StateUpdate.isRequiresAction(state)

export const backgroundOf = (st: State, sessionId = st.sessionId ?? ''): readonly acp.BackgroundWork[] => {
  const own = st.background.get(sessionId) ?? []
  return own.flatMap((work) => (acp.BackgroundWork.isSubagent(work) ? [work, ...backgroundOf(st, work.sessionId)] : [work]))
}

export const helpersWork = (st: State): boolean =>
  backgroundOf(st).some((work) => acp.BackgroundWork.isSubagent(work) && (st.helpers.get(work.sessionId) ?? true))

const trackBackground = (st: State, sessionId: string, update: acp.SessionUpdate): void => {
  if (acp.SessionUpdate.isSubagentUpdate(update)) {
    if (update.capabilities !== undefined) trackCancel(st.cancellable.subagent, update.sessionId, update.capabilities)
    if (update.state) trackActivity(st, update.sessionId, update.state)
  } else if (acp.SessionUpdate.isStateUpdate(update)) trackActivity(st, sessionId, update)
}

const trackActivity = (st: State, sessionId: string, state: acp.StateUpdate): void => {
  const listed = backgroundOf(st).some((work) => acp.BackgroundWork.isSubagent(work) && work.sessionId === sessionId)
  if (listed && st.helpers.get(sessionId) && !isActive(state)) st.waitedForHelper = true
  if (sessionId !== st.sessionId) st.helpers.set(sessionId, isActive(state))
  if ('background' in state && Array.isArray(state.background)) st.background.set(sessionId, state.background)
}

const trackCancellable = (st: State, update: acp.SessionUpdate): void => {
  if (acp.SessionUpdate.isTerminalUpdate(update) && update.capabilities !== undefined)
    trackCancel(st.cancellable.terminal, update.terminalId, update.capabilities)
  if (acp.SessionUpdate.isToolCallUpdate(update) && update.capabilities !== undefined)
    trackCancel(st.cancellable.toolCall, update.toolCallId, update.capabilities)
}

const trackState = (st: State, update: acp.SessionUpdate): void => {
  if (!acp.SessionUpdate.isStateUpdate(update)) return
  if (acp.StateUpdate.isRunning(update) || acp.StateUpdate.isRequiresAction(update)) {
    st.working = true
    st.latest = undefined
  } else if (acp.StateUpdate.isIdle(update) && st.working) {
    st.working = false
    st.latest = update
    if (update.stopReason !== 'error') st.unanswered.length = 0
    st.insertedBeforeLatest = new Set(st.inserted)
  }
}

const startsTurn = (st: State, notification: acp.UpdateSessionNotification): boolean => {
  const { update } = notification
  return (
    notification.sessionId === st.sessionId &&
    acp.SessionUpdate.isStateUpdate(update) &&
    (acp.StateUpdate.isRunning(update) || acp.StateUpdate.isRequiresAction(update))
  )
}

export const releaseHeld = (shell: Shell, st: State): void => {
  if (st.held === undefined) return
  shell.out(st.held)
  st.held = undefined
}

const trackOwn = (shell: Shell, st: State, { sessionId, update }: acp.UpdateSessionNotification): void => {
  trackUserMessage(st, update)
  trackToolCall(shell, sessionId, update)
  trackCancellable(st, update)
  trackState(st, update)
}

export const onUpdate = (shell: Shell, st: State, notification: acp.UpdateSessionNotification): void => {
  const line = st.sentPrompt ? { ...notification, update: shell.savedUpdate(notification.update) } : notification
  if (startsTurn(st, notification)) releaseHeld(shell, st)
  if (heldBack(shell, st, notification)) st.held = line
  else shell.out(line)
  trackBackground(st, notification.sessionId, notification.update)
  if (notification.sessionId === st.sessionId) trackOwn(shell, st, notification)
  if (acp.SessionUpdate.isStateUpdate(notification.update) || acp.SessionUpdate.isSubagentUpdate(notification.update)) st.check()
}
