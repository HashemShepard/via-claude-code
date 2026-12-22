import type { QuestionReply, RelayLine, RelayQuestion } from '../../hooks/harness/core/wire-relay.ts'
import type { Elicitation } from './shell.mts'

type Url = Extract<Elicitation, { mode: 'url' }>

const CANCEL: QuestionReply = { action: 'cancel' }
const DONE: QuestionReply = { action: 'accept', content: {} }

const shown = (request: Elicitation): RelayQuestion => {
  if (request.mode === 'url') {
    const { message, url, elicitationId } = request as Url
    return { mode: 'url', message, url, elicitationId }
  }
  const via = request._meta?.via as { person?: unknown } | undefined
  return {
    mode: 'form',
    message: request.message,
    requestedSchema: 'requestedSchema' in request ? request.requestedSchema : undefined,
    ...(via?.person === true ? { person: true as const } : {}),
  }
}

const web = (url: unknown) => {
  try {
    return ['https:', 'http:'].includes(new URL(String(url)).protocol)
  } catch {
    return false
  }
}

export const questionsOf = (out: (line: RelayLine) => void, nextId: () => string, canAsk: boolean) => {
  const open = new Map<string, (answer: QuestionReply) => void>()
  const links = new Map<string, string>()
  const close = (id: string, reply: QuestionReply = CANCEL) => {
    const answerIt = open.get(id)
    if (answerIt === undefined) return
    open.delete(id)
    out({ relay: 'question_closed', id })
    answerIt(reply)
  }
  const ask = (request: Elicitation, signal: AbortSignal): QuestionReply | Promise<QuestionReply> => {
    if (!canAsk) return CANCEL
    if (request.mode === 'url' && !web(request.url)) return CANCEL
    const id = nextId()
    if (request.mode === 'url') links.set((request as Url).elicitationId, id)
    out({ relay: 'question', id, ...shown(request) })
    return new Promise<QuestionReply>((resolve) => {
      open.set(id, resolve)
      if (signal.aborted) close(id)
      else signal.addEventListener('abort', () => close(id), { once: true })
    })
  }
  return {
    ask,
    answer: (id: string, reply: QuestionReply) => {
      open.get(id)?.(reply)
      open.delete(id)
    },
    closeAll: () => {
      for (const id of [...open.keys()]) close(id)
    },
    completed: (elicitationId: string) => {
      const id = links.get(elicitationId)
      links.delete(elicitationId)
      if (id !== undefined) close(id, DONE)
    },
  }
}
