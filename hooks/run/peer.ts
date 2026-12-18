import type { EngineInterface } from 'claude-code'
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

export function failPeers($: Pick<EngineInterface, 'process'>, world: Pick<World, 'peers'>, run: { agentId: string; line: Pipe }): void {
  for (const [toolUseId, peer] of world.peers) {
    if (peer.agentId !== run.agentId) continue
    world.peers.delete(toolUseId)
    void replyPeer($, run.line, { peer: peer.id, ok: false, text: PEER_STOPPED })
  }
}
