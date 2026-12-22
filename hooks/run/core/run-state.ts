import type { Ask, Norm, Usage } from '../../harness/core/norm'
import type { Mark } from './jobs'
import type { Totals } from './report'
import type { StepChunk, StepUsage } from './step'
import { StepWriter } from './writer'

export type RunState = {
  readonly writer: StepWriter
  issued?: { readonly id: string; readonly folder?: string }
  opened: boolean
  answeredBy: string
  readonly notices: string[]
  cut?: true
  error: string
  lost: boolean
  steered: number
  heard: boolean
  readonly compacting: Set<string>
  compacted: boolean
  readonly asks: Ask[]
  readonly lists: { readonly id: string; readonly child?: string }[]
  readonly open: Map<string, string>
  readonly last: Totals
}

export type RunPorts = {
  readonly name: string
  interrupted(): void
  used(usage: StepUsage): void
  route(event: Extract<Norm, { k: 'child' | 'of' }>): Mark[]
}

export function runState(block: number): RunState {
  return {
    writer: new StepWriter(block),
    opened: false,
    answeredBy: '',
    notices: [],
    error: '',
    lost: false,
    steered: 0,
    heard: false,
    compacting: new Set(),
    compacted: false,
    asks: [],
    lists: [],
    open: new Map(),
    last: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 },
  }
}

const usageOf = (s: RunState, name: string, usage: Usage = s.last): StepUsage => ({
  model: s.answeredBy || name,
  input_tokens: usage.input,
  output_tokens: usage.output,
  cache_read_input_tokens: usage.cacheRead,
  cache_creation_input_tokens: usage.cacheWrite,
})

export function closeOpen(state: RunState, why: string): Mark[] {
  const marks = [...state.open.keys()].map((id): Mark => ({ kind: 'call-end', id, output: why, failed: true }))
  state.open.clear()
  return marks
}

type Out = (StepChunk | Mark)[]
type Spoken = Extract<Norm, { k: 'text' | 'thinking' | 'tool' }>
type EventOf<K extends Norm['k']> = K extends 'text' | 'thinking' | 'tool' ? Spoken : Extract<Norm, { k: K }>
type Handler<K extends Norm['k']> = (state: RunState, ports: RunPorts, event: EventOf<K>) => Out
type Handlers = { [K in Norm['k']]: Handler<K> }

const onMessage: Handler<'message'> = (state, ports) => {
  if (state.cut) state.notices.push(`${ports.name} was interrupted: what it said before is in its view, not here.`)
  state.cut = undefined
  state.writer.message()
  return []
}

const onSession: Handler<'session'> = (state, _c, event) => {
  state.issued = event
  state.opened = true
  return []
}

const onModel: Handler<'model'> = (state, _c, event) => {
  state.answeredBy = event.name
  return []
}

const onUsage: Handler<'usage'> = (state, _c, event) => {
  Object.assign(state.last, event.usage)
  state.error = ''
  if (!state.heard) state.writer.answered()
  return []
}

const onHeard: Handler<'heard'> = (state) => {
  state.heard = true
  state.writer.answered()
  return []
}

const onUsed: Handler<'used'> = (state, ports, event) => {
  ports.used(usageOf(state, ports.name, event.used))
  return []
}

const onSteered: Handler<'steered'> = (state) => {
  state.steered += 1
  state.writer.asked()
  return []
}

const onInterrupted: Handler<'interrupted'> = (state, ports) => {
  ports.interrupted()
  if (state.writer.report.trim() !== '') state.cut = true
  state.writer.interrupted()
  return closeOpen(state, 'interrupted')
}

const onAsk: Handler<'ask'> = (state, _c, event) => {
  state.asks.push(event.ask)
  return []
}

const onQuestionClosed: Handler<'question-closed'> = (_s, _c, event) => [{ kind: 'question-closed', id: event.id }]

const onQuestion: Handler<'question'> = (s, c, event) => [
  s.writer.call(event.question.id, { kind: 'question', title: event.question.message, question: event.question }, usageOf(s, c.name)),
]

const onNotice: Handler<'notice'> = (state, _c, event) => {
  state.notices.push(event.t)
  return []
}

const onError: Handler<'error'> = (state, ports, event) => {
  state.error = `${ports.name}'s model call failed: ${event.message}`
  return []
}

const onUnfinished: Handler<'unfinished'> = (state, ports, event) => {
  state.error = `${ports.name} did not finish: ${event.why}.`
  return []
}

const onLost: Handler<'lost'> = (state) => {
  state.lost = true
  return []
}

const onText: Handler<'text'> = (s, _c, event) => [s.writer.text(event.t)]

const onThinking: Handler<'thinking'> = (state, _c, event) => {
  if (!state.heard) state.writer.answered()
  return [state.writer.thinking(event.t)]
}

const onCall: Handler<'call'> = (state, ports, event) => {
  state.open.set(event.id, event.title)
  if (event.kind === 'compact') state.compacting.add(event.id)
  const input = { kind: event.kind, title: event.title, ...(event.path ? { path: event.path } : {}) }
  return [state.writer.call(event.id, input, usageOf(state, ports.name))]
}

const onPlan: Handler<'plan'> = (s, c, event) => s.writer.plan(event.entries, usageOf(s, c.name))

const onCalled: Handler<'called'> = (state, _c, event) => {
  if (!state.open.delete(event.id)) return []
  if (state.compacting.has(event.id) && !event.failed) state.compacted = true
  return [{ kind: 'call-end', id: event.id, output: event.output, failed: event.failed }]
}

const onRouted: (state: RunState, ports: RunPorts, event: Extract<Norm, { k: 'child' | 'of' }>) => Out = (state, ports, event) => {
  const marks = ports.route(event)
  if (marks.length > 0) state.writer.boundary()
  return marks
}

const onTold: Handler<'told'> = (s, _c, event) => s.writer.told(event.t)

const onPeer: Handler<'peer'> = (_s, _c, event) => [
  { kind: 'peer', id: event.id, use: { name: 'SendMessage', input: { to: event.to, message: event.message } } },
]

const onPeers: Handler<'peers'> = (state, _c, event) => {
  state.lists.push({ id: event.id, ...(event.child === undefined ? {} : { child: event.child }) })
  return []
}

const onTool: Handler<'tool'> = (s, _c, event) => [s.writer.say(event.t)]

const handlers: Handlers = {
  message: onMessage,
  heard: onHeard,
  session: onSession,
  model: onModel,
  text: onText,
  thinking: onThinking,
  tool: onTool,
  call: onCall,
  called: onCalled,
  plan: onPlan,
  usage: onUsage,
  used: onUsed,
  steered: onSteered,
  error: onError,
  unfinished: onUnfinished,
  lost: onLost,
  notice: onNotice,
  interrupted: onInterrupted,
  ask: onAsk,
  question: onQuestion,
  'question-closed': onQuestionClosed,
  child: onRouted,
  of: onRouted,
  told: onTold,
  peer: onPeer,
  peers: onPeers,
}

export function take(state: RunState, ports: RunPorts, event: Norm): Out {
  const handle = handlers[event.k] as (state: RunState, ports: RunPorts, event: Norm) => Out
  return handle(state, ports, event)
}
