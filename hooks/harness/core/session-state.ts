import type { SessionUpdate } from './wire'

export type Compaction = { before: number; summary: string }

export type SessionState = {
  readonly from: string
  context: number
  speaking: string | undefined
  readonly spoken: Set<string>
  readonly thought: Set<string>
  readonly streamed: Map<string, string>
  readonly terminals: Map<string, Set<string>>
  readonly terminalBytes: Map<string, Uint8Array>
  readonly terminalExit: Map<string, number>
  readonly shown: Set<string>
  readonly ended: Set<string>
  readonly titles: Map<string, string>
  readonly compactions: Map<string, Compaction>
  readonly kinds: Map<string, string>
  readonly printed: Map<string, string>
  readonly terminalOutputs: Set<string>
  readonly exits: Map<string, number>
  readonly paths: Map<string, string>
  readonly reported: Map<string, string>
}

export type SessionInput = { readonly update: SessionUpdate; readonly cwd: string; readonly report: Record<string, unknown> }

export type Update<K extends SessionUpdate['sessionUpdate']> = Extract<SessionUpdate, { sessionUpdate: K }>

export function sessionState(from: string): SessionState {
  return {
    from,
    context: 0,
    speaking: undefined,
    spoken: new Set(),
    thought: new Set(),
    streamed: new Map(),
    terminals: new Map(),
    terminalBytes: new Map(),
    terminalExit: new Map(),
    shown: new Set(),
    ended: new Set(),
    titles: new Map(),
    compactions: new Map(),
    kinds: new Map(),
    printed: new Map(),
    terminalOutputs: new Set(),
    exits: new Map(),
    paths: new Map(),
    reported: new Map(),
  }
}
