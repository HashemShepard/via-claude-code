import { isRecord } from '../../shared/json'
import { blockText } from './events'
import type { Norm } from './norm'
import type { Message, RelayState } from './relay-state'
import type { Update } from './session-state'

export type Seen = { session: string | undefined; ending: boolean }

const idOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

const outgoing = (m: Message, session: string) => (m.to !== undefined ? m.to !== session : m.from === session)

const held = (moving: ReadonlySet<string> | undefined, session: string, m: Message | undefined, sent: boolean) =>
  (moving !== undefined && !moving.has(session) && !(sent && m?.to !== undefined && moving.has(m.to))) || (sent && m?.to === undefined)

const entry = (state: RelayState, key: string) => {
  const found = state.messages.get(key)
  if (found) return found
  const made: Message = { blocks: [], said: false }
  state.messages.set(key, made)
  return made
}

const link = (state: RelayState, first: string, second: string) => {
  entry(state, first).other = second
  entry(state, second).other = first
}

const said = (s: RelayState, blocks: readonly unknown[]) =>
  blocks
    .map((block) => blockText(block, s.from))
    .filter(Boolean)
    .join('')

const keepWhole = (state: RelayState, messageUpdate: Update<'session_message'>, key: string, session: string) => {
  const message = entry(state, key)
  if (messageUpdate.recipientSessionId !== undefined) message.to = idOf(messageUpdate.recipientSessionId)
  if (messageUpdate.senderSessionId !== undefined) message.from = idOf(messageUpdate.senderSessionId)
  if (messageUpdate.content !== undefined) message.blocks = Array.isArray(messageUpdate.content) ? [...messageUpdate.content] : []
  const sent = outgoing(message, session)
  if (sent && message.to !== undefined && typeof messageUpdate.recipientMessageId === 'string')
    link(state, key, `${message.to}\n${messageUpdate.recipientMessageId}`)
  if (!sent && message.from !== undefined && typeof messageUpdate.senderMessageId === 'string')
    link(state, key, `${message.from}\n${messageUpdate.senderMessageId}`)
}

export const keep = (state: RelayState, update: Update<'session_message' | 'session_message_chunk'>, seen: Seen): Norm[] => {
  const session = seen.session
  if (session === undefined) return []
  state.kept = true
  if (typeof update.messageId !== 'string') return []
  const key = `${session}\n${update.messageId}`
  const message = entry(state, key)
  if (update.sessionUpdate === 'session_message') keepWhole(state, update, key, session)
  else if (isRecord(update.content)) message.blocks.push(update.content)
  if (!message.said) state.waiting.add(key)
  return []
}

const toldTo = (s: RelayState, to: string, t: string): Norm =>
  to === s.root ? { k: 'told', t } : { k: 'of', child: to, norm: { k: 'told', t } }

const tell = (state: RelayState, message: Message, sent: boolean, session: string): Norm | undefined => {
  if (message.said) return undefined
  const other = message.other === undefined ? undefined : state.messages.get(message.other)
  if (other?.said) {
    message.said = true
    return undefined
  }
  const text = said(state, message.blocks)
  if (!text || (sent && other !== undefined && said(state, other.blocks))) return undefined
  message.said = true
  if (other) other.said = true
  return toldTo(state, sent ? (message.to as string) : session, text)
}

export const flush = (state: RelayState): Norm[] => {
  const out: Norm[] = []
  for (const key of state.waiting) {
    const session = key.slice(0, key.indexOf('\n'))
    const message = state.messages.get(key)
    const sent = message !== undefined && outgoing(message, session)
    if (held(state.moving, session, message, sent)) continue
    state.waiting.delete(key)
    const told = message === undefined ? undefined : tell(state, message, sent, session)
    if (told) out.push(told)
  }
  return out
}
