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

type Finishing = {
  args: FinishArgs
  chunks: StepChunk[]
  report: string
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

function say(finishing: Finishing, text: string): void {
  finishing.chunks.push(finishing.args.writer.say(text))
}

function addText(finishing: Finishing, text: string, emptyPrefix: string): void {
  const partial = finishing.report.trim()
  finishing.report = partial ? `${partial}\n\n${text}` : text
  say(finishing, partial ? `\n\n${text}` : `${emptyPrefix}${text}`)
}

function initialText(finishing: Finishing): void {
  if (!finishing.args.writer.spoke && finishing.report.trim()) say(finishing, finishing.report.trim())
}

function limitNotice(finishing: Finishing): void {
  if (finishing.args.stopped !== 'limit') return
  addText(finishing, `${finishing.args.name} ran past ${finishing.args.timeoutMinutes} minutes and was stopped.`, '')
}

function noticesText(finishing: Finishing): void {
  if (finishing.args.notices.length === 0) return
  addText(finishing, finishing.args.notices.join('\n'), '')
}

function failureText(finishing: Finishing): void {
  if (!finishing.args.failure) return
  addText(finishing, finishing.args.failure, '\n')
}

function undeliveredText(finishing: Finishing): void {
  const undelivered = finishing.args.undelivered
  if (!undelivered) return
  addText(finishing, undelivered, '\n\n')
}

function namedOf(args: FinishArgs): string {
  return args.failure ? '' : args.answeredBy
}

function usageOf(args: FinishArgs, named: string): StepUsage | null {
  return named
    ? {
        model: named,
        input_tokens: args.total.input,
        output_tokens: args.total.output,
        cache_read_input_tokens: args.total.cacheRead,
        cache_creation_input_tokens: args.total.cacheWrite,
      }
    : null
}

function byOf(named: string): string {
  return named === '' ? 'model not reported' : named
}

export function finish(args: FinishArgs): Finished {
  const finishing: Finishing = { args, chunks: [], report: args.report }
  initialText(finishing)
  limitNotice(finishing)
  noticesText(finishing)
  failureText(finishing)
  undeliveredText(finishing)
  const named = namedOf(args)
  const answer = finishing.report.trim()
  const signedBy = args.stopped === undefined && !args.failure
  const line = `\n\n${answeredBy(args.name, byOf(named))}`
  const signed = signedBy ? `${answer}${line}` : answer
  if (signedBy) say(finishing, line)
  return { signed, usage: usageOf(args, named), chunks: finishing.chunks }
}
