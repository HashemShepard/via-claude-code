import type { EngineInterface } from 'claude-code'
import { type Read, readAnswers } from './core/answers'
import { type Asked, LET_CLAUDE, type Plan, type Shown, shownOf } from './core/questions'
import type { Asking, Pending } from './state'

export type Reply = { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' } | { action: 'cancel' }
export const CANCEL: Reply = { action: 'cancel' }

export type Hand = { why: string; handed: Asked[]; content: Record<string, unknown> }
export type Outcome = { reply: Reply } | { hand: Hand }

export function replyOf(result: unknown): Reply {
  const text = Array.isArray(result) ? (result[0] as { text?: unknown } | undefined)?.text : undefined
  let reply: { action?: unknown; content?: unknown } = {}
  try {
    reply = typeof text === 'string' ? (JSON.parse(text) as typeof reply) : {}
  } catch {}
  if (reply.action === 'accept')
    return {
      action: 'accept',
      content: typeof reply.content === 'object' && reply.content !== null ? (reply.content as Record<string, unknown>) : {},
    }
  return reply.action === 'decline' ? { action: 'decline' } : CANCEL
}

export const SAID: Record<Reply['action'], string> = { accept: 'Answered', decline: 'Declined', cancel: 'Not answered' }
export const saidOf = (reply: Reply) =>
  reply.action === 'accept' && Object.keys(reply.content).length > 0
    ? `${SAID.accept}: ${JSON.stringify(reply.content)}`
    : SAID[reply.action]

const NO_ONE = 'no one can be asked in this session'
const ASKS = 3

const duration = (ms: number) =>
  ms % 60_000 === 0 ? `${ms / 60_000} minute${ms === 60_000 ? '' : 's'}` : `${Math.round(ms / 1000)} seconds`

async function dialog($: Pick<EngineInterface, 'ui'>, world: Asking, questions: Shown[], stop: AbortSignal): Promise<Pending['result']> {
  let settle!: () => void
  world.asked += 1
  const pending: Pending = { id: world.asked, questions, stop, done: new Promise((resolve) => (settle = resolve)) }
  world.asking.set(pending.id, pending)
  const [first] = questions
  try {
    if (first !== undefined)
      await $.ui
        .ask(first.question, {
          options: first.options.map((o) => o.label),
          header: first.header,
          ...(first.multiSelect ? { multiSelect: true as const } : {}),
        })
        .catch(() => undefined)
  } finally {
    world.asking.delete(pending.id)
    settle()
  }
  return pending.result
}

const handOr = (plan: Plan, why: string): Outcome => (plan.offer ? { hand: { why, handed: plan.asked, content: {} } } : { reply: CANCEL })

function outcomeOf(read: Read): Outcome | undefined {
  if (read.declined) return { reply: { action: 'decline' } }
  if (read.errors.length > 0) return undefined
  if (read.handed.length > 0) return { hand: { why: `the person chose "${LET_CLAUDE}"`, handed: read.handed, content: read.content } }
  return { reply: { action: 'accept', content: read.content } }
}

export async function fromPerson($: Pick<EngineInterface, 'ui'>, world: Asking, plan: Plan, stop: AbortSignal): Promise<Outcome> {
  if (!world.interactive) return handOr(plan, NO_ONE)
  let note = ''
  for (let tries = 0; ; tries += 1) {
    if (tries === ASKS || stop.aborted) return { reply: CANCEL }
    const questions = shownOf(plan, note)
    const got = await dialog($, world, questions, stop)
    if (got === undefined) return { reply: CANCEL }
    if ('away' in got) return handOr(plan, `the person didn't answer within ${duration(got.away)}`)
    const read = readAnswers(plan, got.answers, questions)
    const outcome = outcomeOf(read)
    if (outcome !== undefined) return outcome
    note = read.errors.join(' ')
  }
}
