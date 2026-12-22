import type { EngineInterface } from 'claude-code'
import type { Question } from '../harness/adapter'
import { questionClosed } from '../run/core/answer-call'
import type { Send } from '../run/core/jobs'
import { jobRunning, owe } from '../run/core/steps'
import { isRecord } from '../shared/json'
import type { World } from '../world'
import { handoffText, planOf, wholeQuestions } from './core/questions'
import { CANCEL, fromPerson, type Hand, type Outcome, replyOf, SAID, saidOf } from './person'
import type { Asking, Inbox } from './state'
import { answered } from './steer'

const CLOSED = 'No longer needed: the harness moved on before you answered.'

const isQuestion = (q: unknown): q is Question =>
  isRecord(q) && typeof q.id === 'string' && typeof q.message === 'string' && (q.mode === 'form' || q.mode === 'url')

const isPrivate = (q: unknown) => isQuestion(q) && q.mode === 'form' && q.person === true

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
  return { result: isPrivate(question) ? SAID[reply.action] : saidOf(reply) }
}
