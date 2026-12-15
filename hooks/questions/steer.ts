import type { EngineInterface, MatchedHook, Timer } from 'claude-code'
import type { Ask, Question } from '../harness/adapter'
import type { InboxLine } from '../harness/core/wire-relay'
import type { Send } from '../run/core/jobs'
import { dropHanded, jobRunning, owe, questionClosed } from '../run/core/steps'
import { pipe, sendLine } from '../run/pipe'
import { dataDir } from '../shared/data'
import { isRecord } from '../shared/json'
import type { World } from '../world'
import { readReply } from './core/answers'
import { handoffText, planOf, wholeQuestions } from './core/questions'
import { permissionOf, permissionText } from './permission'
import { CANCEL, fromPerson, type Hand, type Outcome, type Reply, replyOf, saidOf } from './person'
import type { Asking, Handed, Inbox } from './state'

const INTERRUPT = /^interrupt:[ \t]*/i

export const steerDelivered = (name: string) => `Delivered to the running ${name} agent; ${name} reads it at its next step.`
export const interruptDelivered = (name: string) =>
  `Interrupting the running ${name} agent: it stops its current step, then takes this message.`
export const notDelivered = (name: string) => `Not delivered: the running ${name} agent had already finished. Send it again as a follow-up.`

export async function openInbox(
  $: Pick<EngineInterface, 'process'>,
  name: string,
  agentId: string,
  inboxes: Map<string, Inbox>,
): Promise<Inbox | undefined> {
  const data = await dataDir($)
  if (!data) return undefined
  const inbox: Inbox = { name, files: `${data}/files/${name}-${agentId}`, lines: [], pipe: pipe() }
  inboxes.set(agentId, inbox)
  return inbox
}

export function closeInbox(agentId: string, inboxes: Map<string, Inbox>): void {
  inboxes.delete(agentId)
}

export function undeliveredSteers(inbox: Inbox | undefined, steered: number): string[] {
  const steers = (inbox?.lines ?? [])
    .map((line) => JSON.parse(line) as InboxLine)
    .filter((value): value is string => typeof value === 'string')
  return steers.slice(Math.max(0, steered - 1))
}

export function undeliveredNotice(inbox: Inbox | undefined, steered: number, name: string): string | undefined {
  const steers = [...undeliveredSteers(inbox, steered), ...(inbox?.interrupt === undefined ? [] : [inbox.interrupt])]
  if (steers.length === 0) return undefined
  return `Not delivered before ${name} finished (send again as a follow-up):\n${steers.join('\n')}`
}

type SendHook = MatchedHook<'tool.call', { tool: 'SendMessage' }>

async function recipient(world: World, $: Pick<EngineInterface, 'agent'>, to: string | undefined, message: string | undefined) {
  if (to === undefined || message === undefined) return undefined
  if (world.inboxes.has(to)) return to
  const named = (await $.agent.list()).find((a) => a.name === to)
  return named !== undefined && world.inboxes.has(named.id) ? named.id : undefined
}

function tagDecision(world: World, agentId: string, handed: Handed | undefined, message: string): string | true | undefined {
  const tagged = /^q(\d+): /.exec(message)
  const number = tagged === null ? 0 : Number(tagged[1])
  const issued = number >= 1 && number <= (world.tagCounts?.get(agentId) ?? 0)
  const title = handed?.handed[0]?.title ?? ''
  const openQuestion =
    handed === undefined ? '' : `; the open question is ${handed.tag}: "${title}". Answer it with SendMessage starting "${handed.tag}: "`
  if (issued && !(world.handed.get(agentId) ?? []).some((entry) => entry.tag === `q${number}`))
    return `Not passed on: q${number} is no longer open${openQuestion}.`
  if (handed !== undefined && issued) return `q${number}` === handed.tag || `Not passed on: q${number} isn't asked yet${openQuestion}.`
  if (handed?.sent) return `Not passed on: start the answer with "${handed.tag}: " for the open question "${title}".`
}

export async function sendMessage(world: World, $: Parameters<SendHook>[0], event: Parameters<SendHook>[1], next: Parameters<SendHook>[2]) {
  const to = typeof event.to === 'string' ? event.to : undefined
  const message = typeof event.message === 'string' ? event.message : undefined
  const agentId = await recipient(world, $, to, message)
  const inbox = agentId === undefined ? undefined : world.inboxes.get(agentId)
  if (agentId === undefined || inbox === undefined || message === undefined || event.notify_when_idle) return next(event)
  const stored = world.handed.get(agentId)?.[0]
  if (stored !== undefined && stored.inbox !== inbox) world.handed.delete(agentId)
  const handed = world.handed.get(agentId)?.[0]
  if (event.agentId === undefined && !INTERRUPT.test(message)) {
    const decision = tagDecision(world, agentId, handed, message)
    if (typeof decision === 'string') return { result: { success: false, message: decision } }
    if (decision === true && handed !== undefined) return answerHanded($, { w: world, agentId, h: handed, message })
  }
  return { result: steerReply(inbox.name, await steer($, inbox, message)) }
}

function steerReply(name: string, steered: Steered): { success: boolean; message: string } {
  if (steered === 'undelivered') return { success: false, message: notDelivered(name) }
  return { success: true, message: steered === 'interrupted' ? interruptDelivered(name) : steerDelivered(name) }
}

type Steered = 'steered' | 'interrupted' | 'undelivered'

export async function steer($: Pick<EngineInterface, 'process'>, inbox: Inbox, message: string): Promise<Steered> {
  const asked = INTERRUPT.test(message) ? message.replace(INTERRUPT, '') : undefined
  const line = JSON.stringify((asked === undefined ? message : { interrupt: asked }) satisfies InboxLine)
  inbox.lines = [...inbox.lines, line]
  const sent = await sendLine($, inbox.pipe, line).then(
    () => true,
    () => false,
  )
  if (!sent) return 'undelivered'
  if (asked === undefined) return 'steered'
  inbox.interrupt = inbox.interrupt === undefined ? asked : `${inbox.interrupt}\n\n${asked}`
  return 'interrupted'
}

export function typed(content: readonly unknown[]): string {
  const text = content
    .map((block) =>
      typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text'
        ? String((block as { text?: unknown }).text ?? '')
        : '',
    )
    .join('')
  return (
    /^<system-reminder>\nThe user sent a new message while you were working:\n([\s\S]*?)\n\nThis is how Claude Code/
      .exec(text)?.[1]
      ?.trim() ?? ''
  )
}

type Asker = { inboxes: Map<string, Inbox>; agentId: string; inbox: Inbox | undefined; ask: Ask; harness: string }

export async function answerAsk($: Pick<EngineInterface, 'ui' | 'process'>, asker: Asker): Promise<void> {
  const { inboxes, agentId, inbox, harness } = asker
  if (inbox === undefined) return
  const { dialog: _dialog, message: _message, ...plain } = asker.ask
  const ask = harness === 'pi' ? asker.ask : plain
  const { choices, denyId, typed } = permissionOf(ask)
  const question = permissionText(ask, harness)
  void $.ui.notify(`${harness} needs your answer`).catch(() => {})
  const picked = await $.ui.ask(question, [...choices.keys()]).catch(() => undefined)
  const named = picked === undefined ? undefined : typed.get(picked.trim().toLowerCase())
  const optionId = picked !== undefined && choices.has(picked) ? (choices.get(picked) ?? null) : (named ?? denyId)
  await answered($, { inboxes, agentId, inbox, line: { answer: ask.id, optionId } })
}

type Answered = { inboxes: Map<string, Inbox>; agentId: string; inbox: Inbox; line: InboxLine }

async function answered($: Pick<EngineInterface, 'process'>, answer: Answered) {
  const { inboxes, agentId, inbox, line } = answer
  if (inboxes.get(agentId) !== inbox) return
  const text = JSON.stringify(line)
  inbox.lines = [...inbox.lines, text]
  await sendLine($, inbox.pipe, text).catch(() => {})
}

const CLOSED = 'No longer needed: the harness moved on before you answered.'

const AWAY: Readonly<Record<string, number>> = { '60s': 60_000, '5m': 300_000, '10m': 600_000 }
async function awayAfter($: Pick<EngineInterface, 'settings'>): Promise<number | undefined> {
  const set = await $.settings.read({ key: 'askUserQuestionTimeout' }).catch(() => undefined)
  return typeof set === 'string' ? AWAY[set] : undefined
}

type AskHook = MatchedHook<'tool.call', { tool: 'AskUserQuestion' }>
export async function showQuestions(
  world: Asking,
  $: Pick<EngineInterface, 'settings' | 'viaQuestions'>,
  event: Parameters<AskHook>[1],
  next: Parameters<AskHook>[2],
) {
  const first = (event.questions as readonly { question?: unknown }[] | undefined)?.[0]?.question
  const pending = [...world.asking.values()].find((p) => !p.taken && p.questions[0]?.question === first)
  if (pending === undefined) return next(event)
  pending.taken = true
  const ms = await awayAfter($)
  const asked = next({ ...event, questions: pending.questions })
  asked.catch(() => {})
  const stopped = new Promise<'stopped'>((resolve) => {
    if (pending.stop.aborted) resolve('stopped')
    pending.stop.addEventListener('abort', () => resolve('stopped'), { once: true })
  })
  const away = ms === undefined ? new Promise<never>(() => {}) : timeout($, pending.id, ms)
  const done = await Promise.race([asked, stopped, away])
  if (done === 'away' && ms !== undefined) pending.result = { away: ms }
  if (done === 'stopped' || done === 'away') return { result: { questions: pending.questions, answers: {} } }
  const result = done.deny === undefined && isRecord(done.result) ? done.result : undefined
  if (typeof result?.afkTimeoutMs === 'number') pending.result = { away: result.afkTimeoutMs }
  else if (isRecord(result?.answers)) pending.result = { answers: result.answers }
  return done
}

const SLICE = 5_000
async function timeout($: Pick<EngineInterface, 'viaQuestions'>, id: number, ms: number): Promise<'away'> {
  for (let left = ms; left > 0; left -= SLICE)
    if (!(await $.viaQuestions.away({ id, ms: Math.min(left, SLICE) }))) return new Promise<never>(() => {})
  return 'away'
}

export function awayWait(world: Asking, id: number, ms: number, after: (ms: number, wake: () => void) => Timer): Promise<boolean> {
  const pending = world.asking.get(id)
  if (pending === undefined) return Promise.resolve(false)
  return new Promise((resolve) => {
    const timer = after(ms, () => resolve(true))
    void pending.done.then(() => {
      timer.cancel()
      resolve(false)
    })
  })
}

const isQuestion = (q: unknown): q is Question =>
  isRecord(q) && typeof q.id === 'string' && typeof q.message === 'string' && (q.mode === 'form' || q.mode === 'url')

type Ref = NonNullable<ReturnType<World['calls']['get']>>
type Answering = Pick<World, 'calls' | 'inboxes' | 'jobs' | 'handed' | 'records'> & Asking
type Form = (question: Question) => Promise<{ result?: unknown } | { deny: string }>

function callOf(world: Answering, toolUseId: string) {
  const ref = world.calls.get(toolUseId)
  world.calls.delete(toolUseId)
  const inbox = ref === undefined ? undefined : world.inboxes.get(ref.agentId)
  const harness = (ref && world.records.get(ref.agentId)?.harness) || inbox?.name || 'harness'
  const offer = ref !== undefined && inbox !== undefined && world.background.has(ref.agentId) && world.jobs.has(ref.agentId)
  return { ref, inbox, harness, offer }
}

const viaForm = (question: unknown, form: Form): Promise<Outcome> =>
  isQuestion(question)
    ? form(wholeQuestions(question)).then(
        (done) => ({ reply: 'deny' in done ? CANCEL : replyOf(done.result) }),
        () => ({ reply: CANCEL }),
      )
    : Promise.resolve({ reply: CANCEL })

async function agentName($: Pick<EngineInterface, 'agent'>, agentId: string) {
  return (
    (await $.agent.list().then(
      (agents) => agents.find((a) => a.id === agentId)?.name,
      () => undefined,
    )) || agentId
  )
}

type Handing = { w: Answering; ref: Ref; inbox: Inbox; harness: string; hand: Hand }

async function handToMain($: Pick<EngineInterface, 'process' | 'agent'>, handing: Handing): Promise<{ result: string }> {
  const { w, ref, inbox, harness, hand } = handing
  const job = w.jobs.get(ref.agentId)
  const to = await agentName($, ref.agentId)
  if (job === undefined || w.jobs.get(ref.agentId) !== job || !jobRunning(job)) {
    await answered($, { inboxes: w.inboxes, agentId: ref.agentId, inbox, line: { question: ref.id, answer: CANCEL } })
    return { result: saidOf(CANCEL) }
  }
  w.tagCounts ??= new Map()
  const count = (w.tagCounts.get(ref.agentId) ?? 0) + 1
  w.tagCounts.set(ref.agentId, count)
  const tag = `q${count}`
  const send: Send = {
    kind: 'send',
    to: 'main',
    summary: `${harness} asks you a question`,
    message: handoffText({ harness, to, why: hand.why, handed: hand.handed, tag }),
    question: ref.id,
  }
  const line = w.handed.get(ref.agentId) ?? []
  line.push({ id: ref.id, tag, inbox, harness, handed: hand.handed, content: hand.content, send })
  w.handed.set(ref.agentId, line)
  if (line.length === 1) owe(job, send)
  return { result: `Handed to the main agent${line.length === 1 ? '' : ', after the question it was already asked'}: ${hand.why}.` }
}

type Questioned = { w: Answering; toolUseId: string; question: unknown; form: Form }

export async function answerQuestion(
  $: Pick<EngineInterface, 'process' | 'ui' | 'agent'>,
  questioned: Questioned,
): Promise<{ result: string }> {
  const { w, toolUseId, question, form } = questioned
  const { ref, inbox, harness, offer } = callOf(w, toolUseId)
  const plan = isQuestion(question) ? planOf(question, harness, offer) : undefined
  const settled = new AbortController()
  const closed = ref === undefined ? new Promise<never>(() => {}) : questionClosed(w, ref, settled.signal)
  const asked = plan !== undefined ? fromPerson($, w, plan, settled.signal) : viaForm(question, form)
  const done = await Promise.race([asked, closed.then((yes) => (yes ? ('closed' as const) : new Promise<never>(() => {})))])
  settled.abort()
  if (done === 'closed') return { result: CLOSED }
  if ('hand' in done && ref !== undefined && inbox !== undefined) return handToMain($, { w, ref, inbox, harness, hand: done.hand })
  const reply = 'reply' in done ? done.reply : CANCEL
  if (ref !== undefined && inbox !== undefined)
    await answered($, { inboxes: w.inboxes, agentId: ref.agentId, inbox, line: { question: ref.id, answer: reply } })
  return { result: saidOf(reply) }
}

type Handback = { w: Pick<World, 'inboxes' | 'handed' | 'jobs'>; agentId: string; h: Handed; message: string }

async function answerHanded($: Pick<EngineInterface, 'process'>, handback: Handback) {
  const { w, agentId, h, message } = handback
  const tagged = /^q(\d+): /.exec(message)
  const read = readReply(h.handed, tagged === null ? message : message.slice(tagged[0].length))
  if (read.errors.length > 0)
    return {
      result: { success: false, message: `Not passed on: ${read.errors.join(' ')} The question is still open; send the answer again.` },
    }
  const reply: Reply = read.declined ? { action: 'decline' } : { action: 'accept', content: { ...h.content, ...read.content } }
  dropHanded(w, w.jobs.get(agentId), agentId, h.id)
  await answered($, { inboxes: w.inboxes, agentId, inbox: h.inbox, line: { question: h.id, answer: reply } })
  return { result: { success: true, message: `${saidOf(reply)} for ${h.harness}, which goes on.` } }
}
