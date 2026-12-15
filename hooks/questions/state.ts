import type { Send } from '../run/core/jobs'
import type { Pipe } from '../run/pipe'
import type { Asked, Shown } from './core/questions'

export type Inbox = { name: string; files: string; lines: string[]; interrupt?: string; pipe: Pipe }

export type Pending = {
  id: number
  questions: Shown[]
  stop: AbortSignal
  taken?: true
  result?: { answers: Readonly<Record<string, unknown>> } | { away: number }
  done: Promise<void>
}
export type Asking = {
  asking: Map<number, Pending>
  asked: number
  interactive: boolean
  background: Set<string>
  tagCounts?: Map<string, number>
}
export type Handed = {
  id: string
  tag: string
  inbox: Inbox
  harness: string
  handed: Asked[]
  content: Record<string, unknown>
  send: Send
  sent?: string
}
