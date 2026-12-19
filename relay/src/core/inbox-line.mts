import * as z from 'zod/v4'
import type { InboxLine } from '../../../hooks/harness/core/wire-relay.ts'

const REPLY = z
  .discriminatedUnion('action', [
    z.object({ action: z.literal('accept'), content: z.record(z.string(), z.unknown()).catch({}) }),
    z.object({ action: z.literal('decline') }),
    z.object({ action: z.literal('cancel') }),
  ])
  .catch({ action: 'cancel' })
const INBOX: z.ZodType<InboxLine> = z.union([
  z.string(),
  z.object({ question: z.string(), answer: REPLY }),
  z.object({ answer: z.string(), optionId: z.string().nullable().default(null) }),
  z.object({ interrupt: z.string() }),
  z.object({ stop: z.literal(true) }),
  z.object({ peer: z.string(), ok: z.boolean(), text: z.string() }),
])
export const inboxLine = (text: string): { line: InboxLine } | { skipped: string } => {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { skipped: 'not JSON' }
  }
  const parsed = INBOX.safeParse(value)
  return parsed.success ? { line: parsed.data } : { skipped: 'not a steer, an interrupt, an answer, a peer reply or a stop' }
}
export const requestLine = (text: string): string | undefined => {
  try {
    const parsed = z.string().safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}
