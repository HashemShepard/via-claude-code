import type { CallInput, Mark } from './jobs'
import type { StepChunk, StepUsage } from './step'

export class StepWriter {
  index: number
  spoke = false
  private said = ''
  private readonly answers: string[] = []
  private fresh = false
  private owed = -1
  private finished = false
  private kind: 'text' | 'thinking' | undefined
  private listed = ''
  private plans = 0
  private tolds = 0

  constructor(first = 0) {
    this.index = first - 1
  }

  get report(): string {
    const said = this.said.trim()
    const before = this.answers.join('\n\n')
    return said && before ? `${said}\n\n${BEFORE}${before}` : said || before
  }

  get unsaid(): string {
    if (!this.spoke) return this.report
    return this.report.slice(this.said.trim().length)
  }

  set report(text: string) {
    this.said = text
  }

  asked(): void {
    this.owed += 1
  }

  answered(): void {
    if (this.fresh) this.finished = true
  }

  interrupted(): void {
    this.fresh = false
    this.finished = false
    this.owed = -1
  }

  private keep(): void {
    if (this.finished && this.owed > 0) {
      this.answers.push(this.said.trim())
      this.said = ''
      this.owed -= 1
      this.kind = undefined
    }
    this.finished = false
  }

  private push(kind: 'text' | 'thinking', text: string): StepChunk {
    if (kind !== this.kind) {
      this.kind = kind
      this.index += 1
    }
    return { kind, index: this.index, text }
  }

  text(text: string): StepChunk {
    this.keep()
    this.said += text
    this.spoke = true
    this.fresh = true
    return this.push('text', text)
  }

  say(text: string): StepChunk {
    return this.push('text', text)
  }

  thinking(text: string): StepChunk {
    return this.push('thinking', text)
  }

  message(): void {
    this.keep()
    this.said = ''
    this.fresh = false
    this.boundary()
  }

  boundary(): void {
    this.kind = undefined
    this.spoke = false
  }

  call(id: string, input: CallInput, usage: StepUsage | null): Mark {
    this.keep()
    this.fresh = false
    return this.shown(id, input, usage)
  }

  private shown(id: string, input: CallInput, usage: StepUsage | null): Mark {
    this.boundary()
    return { kind: 'call-start', id, input, usage }
  }

  plan(entries: readonly { content: string; status: string }[], usage: StepUsage | null): Mark[] {
    const listed = entries.map((entry) => `${PLAN_MARKS[entry.status] ?? '☐'} ${entry.content}`).join('\n')
    if (listed === this.listed) return []
    this.listed = listed
    this.plans += 1
    const id = `plan-${this.plans}`
    return [this.shown(id, { kind: 'plan', title: 'Plan' }, usage), { kind: 'call-end', id, output: listed, failed: false }]
  }

  told(text: string): Mark[] {
    this.tolds += 1
    const id = `told-${this.tolds}`
    return [this.shown(id, { kind: 'message', title: 'From another agent' }, null), { kind: 'call-end', id, output: text, failed: false }]
  }
}

const BEFORE = 'Written before your last message:\n\n'

const PLAN_MARKS: Record<string, string> = { pending: '☐', in_progress: '◐', completed: '☑' }

export function* each<T>(items: readonly T[]): Generator<T> {
  for (const item of items) yield item
}

export const answeredBy = (who: string, by?: string) => `— answered by ${who}${by ? `, ${by}` : ''}`
