import type { Records } from './agents/record'
import type { Adapter } from './harness/adapter'
import type { Installs } from './harness/install'
import type { Children } from './nested/core/children'
import type { Asking, Handed, Inbox } from './questions/state'
import type { Steps } from './run/core/jobs'

export type Turn = { prompt: string; done?: true; wake?: true }

export type World = Steps<Handed> &
  Children &
  Records &
  Installs &
  Asking & {
    adapters: ReadonlyMap<string, Adapter>
    defaultModel: string
    latest: ReadonlySet<string>
    timeoutMinutes: number
    raiseContextWindow: boolean
    turns: Map<string, Turn>
    starting: string[]
    others: Set<string>
    inboxes: Map<string, Inbox>
  }
