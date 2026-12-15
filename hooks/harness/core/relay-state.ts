import type { Norm } from './norm'
import { type SessionState, sessionState } from './session-state'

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
