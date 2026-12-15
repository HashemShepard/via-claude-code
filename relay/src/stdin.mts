import { createInterface } from 'node:readline'

export type Take = (raw: string, lineNumber: number) => void

export type Stdin = { readonly request: Promise<string | undefined>; each(take: Take): void }

export const stdinLines = (): Stdin => {
  const reader = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })
  const waiting: string[] = []
  let started = false
  let later = 0
  let take: Take | undefined
  let first: (line: string | undefined) => void = () => {}
  const request = new Promise<string | undefined>((resolve) => {
    first = resolve
  })
  reader.on('line', (raw) => {
    if (!started) {
      started = true
      first(raw)
    } else if (take === undefined) waiting.push(raw)
    else take(raw, ++later)
  })
  reader.on('close', () => first(undefined))
  return {
    request,
    each: (next) => {
      take = next
      for (const raw of waiting.splice(0)) next(raw, ++later)
    },
  }
}
