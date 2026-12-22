import type { EngineInterface } from 'claude-code'
import type { AgentRecord } from './record'

export type Engine = Pick<EngineInterface, 'store' | 'ui' | 'process' | 'env' | 'fs' | 'plugin' | 'agent' | 'clock' | 'session'>

export async function markedRunning($: Pick<Engine, 'clock'>, record: AgentRecord | undefined): Promise<boolean> {
  return record !== undefined && record.runningUntil !== undefined && (await $.clock.now()) < record.runningUntil
}

export type Subject = {
  harness: string
  nested: boolean
  title: string
  cwd?: string
  running: boolean
  record: AgentRecord | undefined
}

export const live = (status: string | undefined) => status === 'running' || status === 'pending' || status === 'paused'

export const listed = (names: readonly string[]) => `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

export type Outcome = { result: string; isError?: true }
export const failed = (result: string): Outcome => ({ result, isError: true })
