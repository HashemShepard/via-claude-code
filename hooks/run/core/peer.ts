import type { Norm } from '../../harness/core/norm'
import type { PeerUse } from './jobs'

const SUMMARY_LENGTH = 60

export const PEER_STOPPED = 'the via agent stopped before the call finished'

export function peerUse(peer: Extract<Norm, { k: 'peer' }>): PeerUse {
  const line =
    peer.message
      .split(/\r?\n/)
      .find((each) => each.trim() !== '')
      ?.trim() ?? ''
  const summary = [...line].slice(0, SUMMARY_LENGTH).join('')
  return { name: 'SendMessage', input: { to: peer.to, summary, message: peer.message } }
}
