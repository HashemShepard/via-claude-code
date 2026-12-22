import { isRecord } from '../../shared/json'
import { blockText, compactionOutput, noticeText, planOf } from './events'
import type { Norm } from './norm'
import type { Compaction, SessionInput, SessionState, Update } from './session-state'
import { terminalOutputChunk, terminalUpdate, toolCallContentChunk, toolCallUpdate } from './tool-events'
import type { SessionUpdate } from './wire'

type Handlers = {
  [K in SessionUpdate['sessionUpdate']]?: (state: SessionState, update: Update<K>, cwd: string, report: Record<string, unknown>) => Norm[]
}

const chunkText = (state: SessionState, content: unknown) => {
  const block = blockText(content, state.from)
  return isRecord(content) && content.type !== 'text' && block ? `\n${block}\n` : block
}

const speak = (state: SessionState, id: string, text: string): Norm[] => {
  if (!text) return []
  const fresh = id !== state.speaking
  state.speaking = id
  return [...(fresh ? [{ k: 'message' as const }] : []), { k: 'text', t: text }]
}

const thoughtText = (content: unknown) =>
  isRecord(content) && content.type === 'text' && typeof content.text === 'string' ? content.text : ''

const agentMessageChunk = (state: SessionState, update: Update<'agent_message_chunk'>): Norm[] => {
  const text = chunkText(state, update.content)
  if (typeof update.messageId !== 'string' || !text) return []
  state.spoken.add(update.messageId)
  return speak(state, update.messageId, text)
}

const agentMessage = (state: SessionState, update: Update<'agent_message'>): Norm[] => {
  if (typeof update.messageId !== 'string' || state.spoken.has(update.messageId)) return []
  const text = (Array.isArray(update.content) ? update.content : []).map((content) => chunkText(state, content)).join('')
  if (!text) return []
  state.spoken.add(update.messageId)
  return speak(state, update.messageId, text)
}

const agentThoughtChunk = (state: SessionState, update: Update<'agent_thought_chunk'>): Norm[] => {
  const text = thoughtText(update.content)
  if (typeof update.messageId !== 'string' || !text) return []
  state.thought.add(update.messageId)
  return [{ k: 'thinking', t: text }]
}

const agentThought = (state: SessionState, update: Update<'agent_thought'>): Norm[] => {
  if (typeof update.messageId !== 'string' || state.thought.has(update.messageId)) return []
  const text = (Array.isArray(update.content) ? update.content : []).map(thoughtText).join('')
  if (!text) return []
  state.thought.add(update.messageId)
  return [{ k: 'thinking', t: text }]
}

const notice = (_: SessionState, update: Update<'notice'>): Norm[] => {
  const text = noticeText(update.title, update.description, update.severity)
  return text ? [{ k: 'notice', t: text }] : []
}

const planUpdate = (_: SessionState, u: Update<'plan_update'>): Norm[] =>
  isRecord(u.plan) && u.plan.type === 'items' ? planOf(u.plan.entries) : []

type CompactionUpdate = Update<'compaction_summary_chunk' | 'compaction_update'>

const compactionStart = (state: SessionState, id: string): Norm[] => {
  if (state.compactions.has(id)) return []
  state.compactions.set(id, { before: state.context, summary: '' })
  return [{ k: 'call', id, kind: 'compact', title: 'conversation' }]
}

const summaryText = (event: CompactionUpdate) => {
  const blocks = event.sessionUpdate === 'compaction_summary_chunk' ? [event.content] : Array.isArray(event.summary) ? event.summary : []
  return blocks.map((b) => (isRecord(b) && b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('')
}

const compactionEnd = (state: SessionState, update: CompactionUpdate, id: string, entry: Compaction): Norm[] => {
  if (update.sessionUpdate !== 'compaction_update' || update.status === 'in_progress' || state.ended.has(id)) return []
  state.ended.add(id)
  const failed = update.status !== 'completed'
  const output = failed
    ? (typeof update.error === 'string' && update.error) || `Compaction ${update.status}.`
    : compactionOutput({ before: entry.before || undefined, summary: entry.summary })
  return [{ k: 'called', id, output, failed }]
}

const compaction = (state: SessionState, update: CompactionUpdate): Norm[] => {
  if (typeof update.compactionId !== 'string') return []
  const id = `compaction:${update.compactionId}`
  const started = compactionStart(state, id)
  const entry = state.compactions.get(id) ?? { before: state.context, summary: '' }
  const said = summaryText(update)
  entry.summary =
    update.sessionUpdate === 'compaction_summary_chunk' ? entry.summary + said : update.summary === undefined ? entry.summary : said
  return [...started, ...compactionEnd(state, update, id, entry)]
}

const usageUpdate = (state: SessionState, update: Update<'usage_update'>): Norm[] => {
  if (typeof update.used !== 'number') return []
  state.context = update.used
  return [{ k: 'usage', usage: { input: update.used, cacheRead: 0, cacheWrite: 0, output: 0 } }]
}

const heard = (): Norm[] => [{ k: 'heard' }]

const handlers: Handlers = {
  user_message: heard,
  user_message_chunk: heard,
  agent_message_chunk: agentMessageChunk,
  agent_message: agentMessage,
  agent_thought_chunk: agentThoughtChunk,
  agent_thought: agentThought,
  tool_call_content_chunk: toolCallContentChunk,
  terminal_update: terminalUpdate,
  terminal_output_chunk: terminalOutputChunk,
  tool_call_update: toolCallUpdate,
  notice,
  plan_update: planUpdate,
  compaction_summary_chunk: compaction,
  compaction_update: compaction,
  usage_update: usageUpdate,
}

export function sessionStep(state: SessionState, input: SessionInput): Norm[] {
  const update = input.update
  if (!Object.hasOwn(handlers, update.sessionUpdate)) return []
  const handle = handlers[update.sessionUpdate] as
    | ((state: SessionState, update: SessionUpdate, cwd: string, report: Record<string, unknown>) => Norm[])
    | undefined
  return handle?.(state, update, input.cwd, input.report) ?? []
}
