import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { Readable, Writable } from 'node:stream'
import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type * as v1 from '@agentclientprotocol/sdk/unstable'
import type { AskOption, InboxLine, Policy, QuestionReply, RelayLine, RelayQuestion } from '../../hooks/harness/core/wire-relay.ts'
import { connectV1 } from './client-v1.mts'
import { connectV2 } from './client-v2.mts'
import { descendants, flushStdout, warnClose, warnSurvivor } from './ending.mts'
import { env } from './env.mts'
import { attached } from './images.mts'
import { inboxLine } from './inbox-line.mts'
import { platform } from './platform.mts'
import { type Saver, savedUpdate } from './saved.mts'
import { toolCallMemory } from './tool-calls.mts'

type Answer = (optionId: string | null) => void
export type AskedCall = {
  readonly sessionId?: string
  readonly toolCallId?: string
  readonly title?: string | null
  readonly fallbackTitle?: string | null
  readonly kind?: string | null
  readonly rawInput?: unknown
}
export type SeenToolCall = AskedCall & { readonly toolCallId: string; readonly status?: string | null }
export type Picked = { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } }
export type Elicitation = v1.CreateElicitationRequest | v2.CreateElicitationRequest
export type Closed = 'closed' | 'failed' | 'unoffered' | 'timeout'
export type ImageBlock = { type: 'image'; mimeType: string; data: string }
export type Inbox = { readonly steer: (text: string) => void; readonly interrupt: (text: string) => void }
export type Shell = {
  readonly input: ReadableStream<Uint8Array>
  readonly output: WritableStream<Uint8Array>
  readonly prompt: string
  readonly cwd: string
  readonly forget: string | undefined
  readonly out: (event: RelayLine | v2.UpdateSessionNotification) => void
  readonly fail: (message: string) => never
  readonly end: (message: string) => never
  readonly reason: (error: unknown) => string
  readonly stop: (code: number, warn?: boolean) => Promise<void>
  readonly attached: (text: string) => ImageBlock[]
  readonly savedUpdate: (update: v2.SessionUpdate) => v2.SessionUpdate
  readonly rememberToolCall: (sessionId: string, call: SeenToolCall) => void
  readonly ask: (call: AskedCall, options: readonly AskOption[]) => Picked | Promise<Picked>
  readonly elicit: (request: Elicitation, signal: AbortSignal) => QuestionReply | Promise<QuestionReply>
  readonly listen: (inbox: Inbox) => void
  readonly onCancel: (cancel: () => Promise<void>) => void
  readonly onClose: (close: () => Promise<Closed>, sessionId: string) => void
}
export type Driver = (shell: Shell) => Promise<{ readonly stopReason: string | null; readonly failed?: boolean }>

const tracePath = env.RELAY_TRACE
if (tracePath) {
  try {
    mkdirSync(dirname(tracePath), { recursive: true, mode: 0o700 })
  } catch {}
}
const trace = (kind: 'prompt' | 'out' | 'inbox', data: unknown) => {
  if (!tracePath) return
  try {
    appendFileSync(tracePath, `${JSON.stringify({ t: new Date().toISOString(), kind, data })}\n`, { mode: 0o600 })
  } catch {}
}
const out = (event: RelayLine | v2.UpdateSessionNotification) => {
  trace('out', event)
  process.stdout.write(`${JSON.stringify(event)}\n`)
}
let agentPid: number | undefined
const end = (message: string): never => {
  process.stderr.write(`acp relay: ${message}\n`)
  if (agentPid !== undefined) platform.killTree(agentPid)
  process.exit(1)
}
const fail = (message: string): never => {
  out({ relay: 'error', message })
  return end(message)
}
const reason = (error: unknown) => {
  const { message, data } = (error ?? {}) as { message?: unknown; data?: unknown }
  const said = String(message ?? error)
  const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : undefined
  const words =
    typeof data === 'string'
      ? data
      : typeof record?.details === 'string'
        ? record.details
        : typeof record?.message === 'string'
          ? record.message
          : ''
  const cause = words.length > 500 ? `${words.slice(0, 500)}…` : words
  return cause && !said.includes(cause) ? `${said}: ${cause}` : said
}

const dash = process.argv.indexOf('--')
const [bin, ...args] = dash < 0 ? [] : process.argv.slice(dash + 1)
if (bin === undefined) fail('usage: relay.mjs -- <agent command...>')
const policy = (env.RELAY_POLICY ?? 'deny') as Policy
if (!['allow', 'deny', 'ask'].includes(policy)) fail(`RELAY_POLICY must be allow, deny or ask, not ${policy}`)
const cwd = process.cwd()

const forget = env.RELAY_DELETE
const prompt = await new Promise<string>((resolve) => {
  if (forget) return resolve('')
  let text = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk: string) => (text += chunk))
  process.stdin.on('end', () => resolve(text))
})
trace('prompt', prompt)

const agent = platform.spawnHarness(bin as string, args)
agentPid = agent.pid
agent.on('error', (error) => fail(`could not start ${bin}: ${error.message}`))
let cancel = async () => {}
let close: () => Promise<Closed> = async () => 'unoffered'
let closeSessionId: string | undefined
const stop = async (code: number, warn = false) => {
  agent.removeAllListeners('exit')
  let closed: Closed | undefined
  let timedOut = false
  const ended = async () => {
    await cancel()
    closed = await close()
  }
  await Promise.race([
    ended(),
    new Promise((resolve) =>
      setTimeout(() => {
        timedOut = true
        resolve(undefined)
      }, 2000),
    ),
  ])
  if (warn) warnClose(out, closeSessionId, closed, timedOut)
  const listed = warn && agent.pid !== undefined ? descendants(agent.pid) : []
  if (agent.pid !== undefined) platform.killTree(agent.pid)
  if (warn) await warnSurvivor(out, closeSessionId, agent.pid, listed)
  if (warn) await flushStdout()
  process.exit(code)
}
process.on('SIGTERM', () => void stop(0))
process.on('SIGINT', () => void stop(0))
agent.on('exit', (code) => {
  out({ relay: 'agent_exit', code })
  process.exit(code ?? 1)
})

const RUN = `${process.pid}-${Date.now().toString(36)}`
const toolCalls = toolCallMemory()
const asked = new Map<string, Answer>()
let asks = 0
const questions = new Map<string, (answer: QuestionReply) => void>()
const CANCEL: QuestionReply = { action: 'cancel' }
const files = env.RELAY_FILES
const saver: Saver = { files, run: RUN, reason, count: 0 }
const closeQuestion = (id: string) => {
  const answerIt = questions.get(id)
  if (answerIt === undefined) return
  questions.delete(id)
  out({ relay: 'question_closed', id })
  answerIt(CANCEL)
}
const question = (request: Elicitation): RelayQuestion => {
  if (request.mode === 'url') {
    const { message, url, elicitationId } = request as Extract<Elicitation, { mode: 'url' }>
    return { mode: 'url', message, url, elicitationId }
  }
  return { mode: 'form', message: request.message, requestedSchema: 'requestedSchema' in request ? request.requestedSchema : undefined }
}
const web = (url: unknown) => {
  try {
    return ['https:', 'http:'].includes(new URL(String(url)).protocol)
  } catch {
    return false
  }
}
const choose = (options: readonly AskOption[], kind: string): Picked => {
  const option = options.find((o) => o.kind === kind)
  return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } }
}

type Cursor = { offset: number; lines: number }

const routeInbox = (value: InboxLine, handlers: Inbox): void => {
  if (typeof value === 'string') {
    handlers.steer(value)
  } else if ('question' in value) {
    questions.get(value.question)?.(value.answer)
    questions.delete(value.question)
  } else if ('answer' in value) {
    asked.get(value.answer)?.(value.optionId)
    asked.delete(value.answer)
  } else if ('stop' in value) {
    void stop(0)
  } else {
    for (const [id, answerIt] of asked) {
      answerIt(null)
      asked.delete(id)
    }
    for (const id of [...questions.keys()]) closeQuestion(id)
    handlers.interrupt(value.interrupt)
  }
}

const readInboxLine = (raw: string, lineNumber: number, handlers: Inbox): void => {
  const read = inboxLine(raw)
  if ('skipped' in read) {
    trace('inbox', { skipped: read.skipped, line: raw })
    process.stderr.write(`acp relay: skipped inbox line ${lineNumber}: ${read.skipped}\n`)
    return
  }
  trace('inbox', read.line)
  routeInbox(read.line, handlers)
}

const drainInbox = (inbox: string, handlers: Inbox, cursor: Cursor): void => {
  if (!existsSync(inbox)) return
  const text = readFileSync(inbox, 'utf8')
  const end = text.lastIndexOf('\n')
  if (end < cursor.offset) return
  for (const raw of text.slice(cursor.offset, end).split('\n')) {
    cursor.lines += 1
    if (raw.trim()) readInboxLine(raw, cursor.lines, handlers)
  }
  cursor.offset = end + 1
}

const listen = (handlers: Inbox) => {
  const cursor: Cursor = { offset: 0, lines: 0 }
  const inbox = env.RELAY_INBOX
  if (inbox) setInterval(() => drainInbox(inbox, handlers, cursor), 300).unref()
}

const dialogOf = (toolCallId: string | undefined, raw: { message?: unknown; method?: unknown } | undefined) => {
  if (!toolCallId?.startsWith('pi-ui-') || (raw?.method !== 'confirm' && raw?.method !== 'select')) return {}
  const said = typeof raw.message === 'string' ? Array.from(raw.message) : []
  const message = said.length > 500 ? `${said.slice(0, 500).join('')}…` : said.join('')
  return { dialog: raw.method, ...(message ? { message } : {}) }
}

const ask = (call: AskedCall, options: readonly AskOption[]): Picked | Promise<Picked> => {
  if (policy === 'allow') return choose(options, 'allow_once')
  if (policy === 'deny' || !env.RELAY_INBOX) return choose(options, 'reject_once')
  const id = `${RUN}-${++asks}`
  const known = call.sessionId === undefined ? undefined : toolCalls.known(call.sessionId, call.toolCallId)
  const raw = (call.rawInput ?? known?.rawInput) as { command?: unknown; message?: unknown; method?: unknown } | undefined
  out({
    relay: 'ask',
    id,
    title: call.title || known?.title || call.fallbackTitle || '',
    kind: call.kind || known?.kind || 'other',
    ...(typeof raw?.command === 'string'
      ? { command: raw.command }
      : Array.isArray(raw?.command)
        ? { command: raw.command.join(' ') }
        : {}),
    ...dialogOf(call.toolCallId, raw),
    options: options.map((o) => ({ optionId: o.optionId, name: o.name, kind: o.kind })),
  })
  return new Promise<Picked>((resolve) =>
    asked.set(id, (optionId) => resolve(optionId ? { outcome: { outcome: 'selected', optionId } } : { outcome: { outcome: 'cancelled' } })),
  )
}

const elicit = (request: Elicitation, signal: AbortSignal): QuestionReply | Promise<QuestionReply> => {
  if (!env.RELAY_INBOX) return CANCEL
  if (request.mode === 'url' && !web(request.url)) return CANCEL
  const id = `${RUN}-q${++asks}`
  out({ relay: 'question', id, ...question(request) })
  return new Promise<QuestionReply>((resolve) => {
    questions.set(id, resolve)
    if (signal.aborted) closeQuestion(id)
    else signal.addEventListener('abort', () => closeQuestion(id), { once: true })
  })
}

const result = await (env.RELAY_ACP === '2' ? connectV2 : connectV1)({
  input: Readable.toWeb(agent.stdout) as ReadableStream<Uint8Array>,
  output: Writable.toWeb(agent.stdin) as WritableStream<Uint8Array>,
  prompt,
  cwd,
  forget,
  out,
  fail,
  end,
  reason,
  stop,
  attached,
  savedUpdate: (update) => savedUpdate(saver, update),
  rememberToolCall: (sessionId, call) => toolCalls.remember(sessionId, call),
  ask,
  elicit,
  listen,
  onCancel: (next) => {
    cancel = next
  },
  onClose: (next, sessionId) => {
    close = next
    closeSessionId = sessionId
  },
})

out({ relay: 'done', stopReason: result.stopReason })
cancel = async () => {}
await stop(result.failed ? 1 : 0, true)
