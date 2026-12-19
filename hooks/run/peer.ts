import type { AgentInfo, EngineInterface } from 'claude-code'
import type { PeerReply } from '../harness/core/wire-relay'
import { isRecord } from '../shared/json'
import type { World } from '../world'
import { PEER_STOPPED } from './core/peer'
import { type Pipe, sendLine } from './pipe'

const NOT_SENT = 'via could not send the message.'

type Peers = Pick<World, 'peers' | 'stdins'>
type Outcome = { result?: unknown; deny?: string; isError?: true; text?: string }

export function replyPeer($: Pick<EngineInterface, 'process'>, line: Pipe, reply: PeerReply): Promise<void> {
  return sendLine($, line, JSON.stringify(reply)).catch(() => {})
}

function said(outcome: Outcome): { ok: boolean; text: string } {
  if (outcome.deny !== undefined) return { ok: false, text: outcome.deny }
  const { result } = outcome
  if (outcome.isError) return { ok: false, text: outcome.text ?? (typeof result === 'string' ? result : (JSON.stringify(result) ?? '')) }
  if (!isRecord(result)) return { ok: true, text: JSON.stringify(result) ?? '' }
  return { ok: result.success !== false, text: typeof result.message === 'string' ? result.message : JSON.stringify(result) }
}

export async function answerPeer<Sent extends Outcome>(
  $: Pick<EngineInterface, 'process'>,
  world: Peers,
  toolUseId: string | undefined,
  send: () => Promise<Sent>,
): Promise<Sent> {
  const peer = toolUseId === undefined ? undefined : world.peers.get(toolUseId)
  if (toolUseId === undefined || peer === undefined) return send()
  const close = (answer: { ok: boolean; text: string }) => {
    const line = world.stdins.get(peer.agentId)
    if (world.peers.delete(toolUseId) && line !== undefined) void replyPeer($, line, { peer: peer.id, ...answer })
  }
  try {
    const outcome = await send()
    close(said(outcome))
    return outcome
  } catch (error) {
    close({ ok: false, text: NOT_SENT })
    throw error
  }
}

const MAIN = 'main: the lead that started you'

function addressed(agents: readonly AgentInfo[]): string[] {
  const named = new Map<string, number>()
  for (const agent of agents) if (agent.name) named.set(agent.name, (named.get(agent.name) ?? 0) + 1)
  return agents.map((agent) => {
    const address = agent.name && named.get(agent.name) === 1 ? agent.name : agent.id
    return `${address}: ${agent.type}, ${agent.status}, ${agent.description}`
  })
}

export async function listPeers(
  $: Pick<EngineInterface, 'process' | 'agent'>,
  asked: { agentId: string; line: Pipe; id: string },
): Promise<void> {
  const answer = await $.agent.list().then(
    (agents) => ({ ok: true, text: [MAIN, ...addressed(agents.filter((agent) => agent.id !== asked.agentId))].join('\n') }),
    (error: unknown) => ({ ok: false, text: `via could not list the agents: ${error instanceof Error ? error.message : String(error)}` }),
  )
  await replyPeer($, asked.line, { peer: asked.id, ...answer })
}

export function failPeers($: Pick<EngineInterface, 'process'>, world: Pick<World, 'peers'>, run: { agentId: string; line: Pipe }): void {
  for (const [toolUseId, peer] of world.peers) {
    if (peer.agentId !== run.agentId) continue
    world.peers.delete(toolUseId)
    void replyPeer($, run.line, { peer: peer.id, ok: false, text: PEER_STOPPED })
  }
}
