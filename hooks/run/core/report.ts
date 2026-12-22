import type { Usage } from '../../harness/core/norm'
import type { StepChunk, StepUsage } from './step'
import { answeredBy, type StepWriter } from './writer'

export type Totals = { -readonly [K in keyof Usage]: Usage[K] }
export type Finished = { signed: string; usage: StepUsage | null; chunks: StepChunk[] }

type FinishArgs = {
  readonly name: string
  readonly notices: readonly string[]
  readonly stopped: 'limit' | undefined
  readonly timeoutMinutes: number
  readonly report: string
  readonly answeredBy: string
  readonly failure: string
  readonly undelivered: string | undefined
  readonly total: Totals
  readonly writer: StepWriter
}

export function added(sum: StepUsage | undefined, usage: StepUsage): StepUsage {
  if (sum === undefined) return usage
  return {
    model: usage.model,
    input_tokens: sum.input_tokens + usage.input_tokens,
    output_tokens: sum.output_tokens + usage.output_tokens,
    cache_read_input_tokens: sum.cache_read_input_tokens + usage.cache_read_input_tokens,
    cache_creation_input_tokens: sum.cache_creation_input_tokens + usage.cache_creation_input_tokens,
  }
}

export function finish(args: FinishArgs): Finished {
  const chunks: StepChunk[] = []
  let report = args.report
  const add = (text: string | undefined, emptyPrefix: string) => {
    if (!text) return
    const partial = report.trim()
    report = partial ? `${partial}\n\n${text}` : text
    chunks.push(args.writer.say(partial ? `\n\n${text}` : `${emptyPrefix}${text}`))
  }
  const unsaid = args.writer.unsaid
  if (unsaid) chunks.push(args.writer.say(unsaid))
  add(args.stopped === 'limit' ? `${args.name} ran past ${args.timeoutMinutes} minutes and was stopped.` : undefined, '')
  add(args.notices.join('\n'), '')
  add(args.failure, '\n')
  add(args.undelivered, '\n\n')
  const named = args.failure ? '' : args.answeredBy
  const answer = report.trim()
  const line = `\n\n${answeredBy(args.name, named || 'model not reported')}`
  const signedBy = args.stopped === undefined && !args.failure
  if (signedBy) chunks.push(args.writer.say(line))
  const usage = named
    ? {
        model: named,
        input_tokens: args.total.input,
        output_tokens: args.total.output,
        cache_read_input_tokens: args.total.cacheRead,
        cache_creation_input_tokens: args.total.cacheWrite,
      }
    : null
  return { signed: signedBy ? `${answer}${line}` : answer, usage, chunks }
}
