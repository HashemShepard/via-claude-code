import { createInterface } from 'node:readline'

type Take = (raw: string, lineNumber: number) => void

export type Stdin = { readonly request: Promise<string | undefined>; readonly ended: Promise<void>; each(take: Take): void }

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
  let close: () => void = () => {}
  const ended = new Promise<void>((resolve) => {
    close = resolve
  })
  reader.on('close', () => {
    first(undefined)
    close()
  })
  return {
    request,
    ended,
    each: (next) => {
      take = next
      for (const raw of waiting.splice(0)) next(raw, ++later)
    },
  }
}
