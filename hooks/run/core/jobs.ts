import type { Question } from '../../harness/core/norm'
import type { Reading } from './reading'
import type { StepChunk, StepResult, StepUsage } from './step'

export type Item = StepChunk | Mark

type Life = { k: 'running' } | Ended
export type Ended = { k: 'ended'; how: 'finished' | 'stopped' | 'failed'; result: StepResult }

export type Mark =
  | { kind: 'call-start'; id: string; input: CallInput; usage: StepUsage | null }
  | { kind: 'call-end'; id: string; output: string; failed: boolean }
  | { kind: 'question-closed'; id: string }
  | { kind: 'spawn'; child: string; type: string; title: string; prompt?: string }
  | { kind: 'send'; to: string; summary: string; message: string; question?: string }
  | { kind: 'peer'; id: string; use: PeerUse }
export type Send = Extract<Mark, { kind: 'send' }>
export type PeerUse = {
  readonly name: 'SendMessage'
  readonly input: { readonly to: string; readonly summary: string; readonly message: string }
}
export type CallInput = { kind: string; title: string; path?: string; question?: Question }

export type Job = {
  readonly turnId: string
  readonly gen: AsyncGenerator<Item, StepResult>
  readonly abort: AbortController
  readonly log: Item[]
  reading: Reading<Mark>
  life: Life
  count: number
  pulling?: Promise<void>
}

type Line = { id: string; send: Send; sent?: string }
export type Steps<Handed extends Line = Line> = {
  tool: string
  spawns: Map<string, string>
  jobs: Map<string, Job>
  calls: Map<string, { agentId: string; id: string; input?: CallInput; question?: true }>
  handed: Map<string, Handed[]>
  peers: Map<string, { agentId: string; id: string }>
}
