import type { EngineInterface, MatchedHook, Timer } from 'claude-code'
import { recordOf } from '../agents/record'
import type { Ask } from '../harness/adapter'
import type { InboxLine } from '../harness/core/wire-relay'
import { dropHanded } from '../run/core/steps'
import { pipe, sendLine } from '../run/pipe'
import { dataDir } from '../shared/data'
import { isRecord } from '../shared/json'
import type { World } from '../world'
import { readReply } from './core/answers'
import { fromAgent } from './core/from-agent'
import { permissionOf, permissionText } from './core/permission'
import { CANCEL, type Reply, saidOf } from './person'
import type { Asking, Handed, Inbox } from './state'

const INTERRUPT = /^interrupt:[ \t]*/i

const steerDelivered = (name: string) => `Delivered to the running ${name} agent; ${name} reads it at its next step.`
const interruptDelivered = (name: string) => `Interrupting the running ${name} agent: it stops its current step, then takes this message.`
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

export function closeInbox(agentId: string, inbox: Inbox, inboxes: Map<string, Inbox>): void {
  if (inboxes.get(agentId) === inbox) inboxes.delete(agentId)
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

async function refusedNested(world: World, $: Parameters<typeof recordOf>[1], agentId: string | undefined): Promise<string | undefined> {
  if (agentId === undefined || world.inboxes.has(agentId)) return undefined
  const record = await recordOf(world, $, agentId)
  return record?.nested ? takesNoMessages(world, agentId, record.harness) : undefined
}

export function takesNoMessages(world: World, agentId: string, harness: string): string {
  const parent = world.nested.get(agentId)?.split('/')[0]
  const to = parent === undefined ? 'the agent that started it' : `${parent}, the agent that started it`
  return `${agentId} is ${harness}'s own subagent, which takes messages only from ${harness}. Send this to ${to}.`
}

async function recipient(world: World, $: Pick<EngineInterface, 'agent'>, to: string | undefined, message: string | undefined) {
  if (to === undefined || message === undefined) return undefined
  if (world.inboxes.has(to)) return to
  return (await $.agent.list()).find((a) => a.name === to)?.id ?? to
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
  const refused = await refusedNested(world, $, agentId)
  if (refused !== undefined) return { result: { success: false, message: refused } }
  if (agentId === undefined || inbox === undefined || message === undefined || event.notify_when_idle) return next(event)
  return passOn(world, $, event.agentId, { agentId, inbox, message })
}

type Passed = { agentId: string; inbox: Inbox; message: string }

async function passOn(world: World, $: Parameters<SendHook>[0], sender: string | undefined, { agentId, inbox, message }: Passed) {
  const stored = world.handed.get(agentId)?.[0]
  if (stored !== undefined && stored.inbox !== inbox) world.handed.delete(agentId)
  const handed = world.handed.get(agentId)?.[0]
  if (sender === undefined && !INTERRUPT.test(message)) {
    const decision = tagDecision(world, agentId, handed, message)
    if (typeof decision === 'string') return { result: { success: false, message: decision } }
    if (decision === true && handed !== undefined) return answerHanded($, { w: world, agentId, h: handed, message })
  }
  const framed = sender === undefined ? undefined : (text: string) => fromAgent(sender, text, world.peerMessages)
  return { result: steerReply(inbox.name, await steer($, inbox, message, framed)) }
}

function steerReply(name: string, steered: Steered): { success: boolean; message: string } {
  if (steered === 'undelivered') return { success: false, message: notDelivered(name) }
  return { success: true, message: steered === 'interrupted' ? interruptDelivered(name) : steerDelivered(name) }
}

type Steered = 'steered' | 'interrupted' | 'undelivered'

export async function steer(
  $: Pick<EngineInterface, 'process'>,
  inbox: Inbox,
  message: string,
  framed: (text: string) => string = (text) => text,
): Promise<Steered> {
  const asked = INTERRUPT.test(message) ? framed(message.replace(INTERRUPT, '')) : undefined
  const line = JSON.stringify((asked === undefined ? framed(message) : { interrupt: asked }) satisfies InboxLine)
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
  const { ask } = asker
  const { choices, denyId, typed } = permissionOf(ask)
  const question = permissionText(ask, harness)
  void $.ui.notify(`${harness} needs your answer`).catch(() => {})
  const picked = await $.ui.ask(question, [...choices.keys()]).catch(() => undefined)
  const named = picked === undefined ? undefined : typed.get(picked.trim().toLowerCase())
  const optionId = picked !== undefined && choices.has(picked) ? (choices.get(picked) ?? null) : (named ?? denyId)
  await answered($, { inboxes, agentId, inbox, line: { answer: ask.id, optionId } })
}

type Answered = { inboxes: Map<string, Inbox>; agentId: string; inbox: Inbox; line: InboxLine }

export async function answered($: Pick<EngineInterface, 'process'>, answer: Answered) {
  const { inboxes, agentId, inbox, line } = answer
  if (inboxes.get(agentId) !== inbox) return
  const text = JSON.stringify(line)
  inbox.lines = [...inbox.lines, text]
  await sendLine($, inbox.pipe, text).catch(() => {})
}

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

export async function cancelHanded(
  $: Pick<EngineInterface, 'process'>,
  world: Pick<World, 'inboxes' | 'handed' | 'jobs'>,
  call: { agentId: string; toolUseId: string },
) {
  const { agentId, toolUseId } = call
  const head = world.handed.get(agentId)?.[0]
  if (head === undefined || head.sent !== toolUseId) return
  dropHanded(world, world.jobs.get(agentId), agentId, head.id)
  await answered($, { inboxes: world.inboxes, agentId, inbox: head.inbox, line: { question: head.id, answer: CANCEL } })
}
