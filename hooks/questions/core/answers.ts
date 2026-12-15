import { type Asked, DECLINE, LET_CLAUDE, type Plan, rangeOf, type Shown } from './questions'

type Value = { value?: unknown; text?: string } | { error: string }
const lower = (l: string) => l.toLowerCase()
const namedOf = (a: Asked) => `one of ${a.choices.map((c) => `"${c.label}"`).join(', ')}`
const sinkOr = (a: Asked, rest: string, error: string): Value => (rest === '' ? {} : a.sink !== undefined ? { text: rest } : { error })

function numberValue(asked: Asked, text: string): Value {
  const number = Number(text)
  if (
    text === '' ||
    !Number.isFinite(number) ||
    (asked.integer && !Number.isInteger(number)) ||
    (asked.min !== undefined && number < asked.min) ||
    (asked.max !== undefined && number > asked.max)
  )
    return { error: `"${asked.title}" needs ${rangeOf(asked)}, not "${text}".` }
  return { value: number }
}

function multiValue(asked: Asked, text: string): Value {
  const parts = text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  const picked = asked.choices.filter((c) => parts.some((p) => lower(p) === lower(c.label)))
  const rest = parts.filter((p) => !asked.choices.some((c) => lower(p) === lower(c.label))).join(', ')
  const left = sinkOr(asked, rest, `"${asked.title}" takes ${namedOf(asked)}, comma-separated.`)
  if ('error' in left) return left
  return { ...(picked.length > 0 ? { value: picked.map((c) => c.value) } : {}), ...left }
}

function choiceValue(asked: Asked, text: string): Value {
  const exact = asked.choices.find((c) => lower(c.label) === lower(text))
  if (exact) return { value: exact.value }
  const leading = [...asked.choices]
    .sort((x, y) => y.label.length - x.label.length)
    .find((c) => lower(text).startsWith(lower(c.label)) && !/\w/.test(text[c.label.length] ?? ''))
  if (leading) {
    const rest = text.slice(leading.label.length).replace(/^[\s,.:;—-]+/, '')
    return { value: leading.value, ...(asked.sink !== undefined && rest ? { text: rest } : {}) }
  }
  return sinkOr(asked, text, `"${asked.title}" takes ${namedOf(asked)}.`)
}

function fieldValue(asked: Asked, said: string): Value {
  const text = said.trim()
  if (asked.kind === 'text') return { value: text }
  if (asked.kind === 'number') return numberValue(asked, text)
  return asked.kind === 'multi' ? multiValue(asked, text) : choiceValue(asked, text)
}

export type Read = { content: Record<string, unknown>; handed: Asked[]; declined?: true; errors: string[] }

function put(content: Record<string, unknown>, asked: Asked, value: { value?: unknown; text?: string }) {
  if (value.value !== undefined) content[asked.name] = value.value
  if (value.text !== undefined && asked.sink !== undefined) content[asked.sink] = value.text
}

function take(read: Read, asked: Asked, text: string) {
  const value = fieldValue(asked, text)
  if ('error' in value) read.errors.push(value.error)
  else put(read.content, asked, value)
}

function readOne(read: Read, asked: Asked, text: string) {
  if (text === LET_CLAUDE || (asked.kind === 'multi' && text.split(',').some((p) => p.trim() === LET_CLAUDE))) read.handed.push(asked)
  else if (text === DECLINE) read.declined = true
  else if (text.trim() === '') {
    if (asked.required) read.errors.push(`"${asked.title}" needs an answer.`)
  } else take(read, asked, text)
}

const saidText = (said: unknown) => (typeof said === 'string' ? said : Array.isArray(said) ? said.join(', ') : '')

export function readAnswers(plan: Plan, answers: Readonly<Record<string, unknown>>, shown: Shown[]): Read {
  const read: Read = { content: {}, handed: [], errors: [] }
  for (const [index, asked] of plan.asked.entries()) readOne(read, asked, saidText(answers[shown[index]?.question ?? asked.title]))
  return read
}

export function readReply(handed: Asked[], message: string): Read {
  const read: Read = { content: {}, handed: [], errors: [] }
  if (message.trim().toLowerCase() === DECLINE.toLowerCase()) return { ...read, declined: true }
  const said = new Map<number, string>()
  if (handed.length === 1) said.set(0, message)
  else {
    let at: number | undefined
    for (const line of message.split(/\r?\n/)) {
      const numbered = /^\s*(\d+)[.):]\s*(.*)$/.exec(line)
      if (numbered) {
        at = Number(numbered[1]) - 1
        said.set(at, numbered[2] ?? '')
      } else if (at !== undefined && line.trim()) said.set(at, `${said.get(at)}\n${line}`)
    }
  }
  handed.forEach((asked, index) => {
    const text = said.get(index)?.trim() ?? ''
    if (text === '') {
      if (asked.required || handed.length > 1) read.errors.push(`No answer to question ${index + 1}, "${asked.title}".`)
      return
    }
    take(read, asked, text)
  })
  return read
}
