import { isRecord } from '../../shared/json'

export type Listed = {
  readonly id: string
  readonly name?: string
  readonly type: string
  readonly status: string
  readonly description: string
}

export const PEER_STOPPED = 'the via agent stopped before the call finished'
export const NOT_SENT = 'via could not send the message.'
const MAIN = 'main: the lead of this session'

export type Outcome = { result?: unknown; deny?: string; isError?: true; text?: string }

export function said(outcome: Outcome): { ok: boolean; text: string } {
  if (outcome.deny !== undefined) return { ok: false, text: outcome.deny }
  const { result } = outcome
  if (outcome.isError) return { ok: false, text: outcome.text ?? (typeof result === 'string' ? result : (JSON.stringify(result) ?? '')) }
  if (!isRecord(result)) return { ok: true, text: JSON.stringify(result) ?? '' }
  return { ok: result.success !== false, text: typeof result.message === 'string' ? result.message : JSON.stringify(result) }
}

function addressed(agents: readonly Listed[]): string[] {
  const named = new Map<string, number>()
  for (const agent of agents) if (agent.name) named.set(agent.name, (named.get(agent.name) ?? 0) + 1)
  return agents.map((agent) => {
    const address = agent.name && named.get(agent.name) === 1 ? agent.name : agent.id
    return `${address}: ${agent.type}, ${agent.status}, ${agent.description}`
  })
}

export const listing = (agents: readonly Listed[], self: string, nested: ReadonlyMap<string, string>): string =>
  [MAIN, ...addressed(agents.filter((agent) => agent.id !== self && !nested.has(agent.id)))].join('\n')

export const unlisted = (error: unknown): string =>
  `via could not list the agents: ${error instanceof Error ? error.message : String(error)}`
