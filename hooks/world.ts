import type { Records } from './agents/record'
import type { Adapter } from './harness/adapter'
import type { Installs } from './harness/install'
import type { Children } from './nested/core/children'
import type { Asking, Handed, Inbox } from './questions/state'
import type { Steps } from './run/core/jobs'
import type { StepUsage } from './run/core/step'
import type { Pipe } from './run/pipe'

export type Turn = { prompt: string; done?: true; used?: StepUsage }

import type { Remotes } from './run/remote'
export type World = Steps<Handed> &
  Children &
  Records &
  Installs &
  Asking &
  Remotes & {
    adapters: ReadonlyMap<string, Adapter>
    defaultModel: string
    latest: ReadonlySet<string>
    timeoutMinutes: number
    raiseContextWindow: boolean
    peerMessages: boolean
    turns: Map<string, Turn>
    starting: { mode: string; handback: boolean }[]
    others: Set<string>
    started: Map<string, { session: string; at: number }>
    inboxes: Map<string, Inbox>
    waking: Map<string, string>
    messaged: Set<string>
    stdins: Map<string, Pipe>
  }
