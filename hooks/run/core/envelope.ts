const SENT = 'The coordinator sent a message while you were working:\n'
const ADDRESS = '\n\nAddress this before completing your current task.'
function fromCoordinator(text: string): string | undefined {
  if (!text.startsWith(SENT) || !text.endsWith(ADDRESS)) return undefined
  return text.slice(SENT.length, -ADDRESS.length).trim()
}
const OPEN = '<teammate-message'
const CLOSE = '</teammate-message>'
const skipSpace = (text: string, from: number): number => {
  let at = from
  while (at < text.length && /\s/.test(text[at] as string)) at += 1
  return at
}

const quoteAfter = (quote: string, character: string): string => {
  if (quote) return character === quote ? '' : quote
  return character === '"' || character === "'" ? character : ''
}

function tagEnd(text: string, from: number): number {
  let quote = ''
  let end = from
  for (; end < text.length; end += 1) {
    const character = text[end] as string
    if (!quote && character === '>') break
    quote = quoteAfter(quote, character)
  }
  return end
}

const trimmedBody = (body: string): string => body.replace(/^\r?\n/, '').replace(/\r?\n$/, '')

function messageAt(text: string, at: number): { body: string; next: number } | undefined {
  if (!text.startsWith(OPEN, at) || !/[\s>]/.test(text[at + OPEN.length] ?? '')) return undefined
  const end = tagEnd(text, at + OPEN.length)
  const close = text.indexOf(CLOSE, end + 1)
  if (end >= text.length || close < 0) return undefined
  return { body: trimmedBody(text.slice(end + 1, close)), next: close + CLOSE.length }
}

function messagesIn(text: string): string[] | undefined {
  const inner: string[] = []
  let at = skipSpace(text, 0)
  while (at < text.length) {
    const taken = messageAt(text, at)
    if (taken === undefined) return undefined
    inner.push(taken.body)
    at = skipSpace(text, taken.next)
  }
  return inner
}

export function unwrapped(text: string): string {
  const sent = fromCoordinator(text)
  if (sent !== undefined) return sent
  const inner = messagesIn(text)
  return inner !== undefined && inner.length > 0 ? inner.join('\n\n') : text
}

export const fromTeammates = (text: string): boolean => fromCoordinator(text) === undefined && (messagesIn(text)?.length ?? 0) > 0
