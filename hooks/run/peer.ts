import type { EngineInterface } from 'claude-code'
import { recordOf } from '../agents/record'
import type { PeerReply } from '../harness/core/wire-relay'
import type { World } from '../world'
import { listing, NOT_SENT, type Outcome, PEER_STOPPED, said, unlisted } from './core/peer'
import { type Pipe, sendLine } from './pipe'

type Peers = Pick<World, 'peers' | 'stdins'>

export function replyPeer($: Pick<EngineInterface, 'process'>, line: Pipe, reply: PeerReply): Promise<void> {
  return sendLine($, line, JSON.stringify(reply)).catch(() => {})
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

async function messageable($: Pick<EngineInterface, 'agent'> & Parameters<typeof recordOf>[1], world: Parameters<typeof recordOf>[0]) {
  const agents = await $.agent.list()
  const records = await Promise.all(agents.map((agent) => recordOf(world, $, agent.id)))
  return agents.filter((_, at) => !records[at]?.nested)
}

export async function listPeers(
  $: Pick<EngineInterface, 'process' | 'agent'> & Parameters<typeof recordOf>[1],
  world: Parameters<typeof recordOf>[0],
  asked: { agentId: string; line: Pipe; id: string },
): Promise<void> {
  const answer = await messageable($, world).then(
    (agents) => ({ ok: true, text: listing(agents, asked.agentId) }),
    (error: unknown) => ({ ok: false, text: unlisted(error) }),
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
