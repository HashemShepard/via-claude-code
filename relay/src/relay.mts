import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type {
  AskOption,
  InboxLine,
  PeerReply,
  Policy,
  QuestionReply,
  RelayLine,
  RelayQuestion,
} from '../../hooks/harness/core/wire-relay.ts'
import { connectV1 } from './client-v1.mts'
import { connectV2 } from './client-v2.mts'
import { inboxLine, requestLine } from './core/inbox-line.mts'
import { toolCallMemory } from './core/tool-calls.mts'
import { descendants, flushStdout, warnClose, warnSurvivor } from './ending.mts'
import { env, spec } from './env.mts'
import { attached } from './images.mts'
import type { Peers } from './peer.mts'
import { type Harness, platform } from './platform.mts'
import { type Saver, savedUpdate } from './saved.mts'
import type { AskedCall, Closed, Elicitation, Inbox, Picked } from './shell.mts'
import { stdinLines } from './stdin.mts'

type Answer = (optionId: string | null) => void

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
let started: Harness | undefined
const exitedOf = (child: Harness): boolean => child.exitCode !== null || child.signalCode !== null
const end = (message: string): never => {
  process.stderr.write(`acp relay: ${message}\n`)
  if (started?.pid !== undefined) platform.killTree(started.pid, exitedOf(started))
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

if (spec === 'invalid') fail('--spec must be a base64 JSON run: { env, cwd?, argv }')
const dash = process.argv.indexOf('--')
const [bin, ...args] = typeof spec === 'object' ? spec.argv : dash < 0 ? [] : process.argv.slice(dash + 1)
if (bin === undefined) fail('usage: relay.mjs -- <agent command...>')
const policy = (env.RELAY_POLICY ?? 'deny') as Policy
if (!['allow', 'deny', 'ask'].includes(policy)) fail(`RELAY_POLICY must be allow, deny or ask, not ${policy}`)
if (typeof spec === 'object' && spec.cwd !== undefined) {
  try {
    process.chdir(spec.cwd === '~' || spec.cwd.startsWith('~/') ? join(homedir(), spec.cwd.slice(1)) : spec.cwd)
  } catch {
    fail(`the folder ${spec.cwd} is not on this machine`)
  }
}
const cwd = process.cwd()

const forget = env.RELAY_DELETE
const quota = env.RELAY_QUOTA
if (quota !== undefined && quota !== '1' && quota !== 'session') fail(`RELAY_QUOTA must be 1 or session, not ${quota}`)
const stdin = forget || quota ? undefined : stdinLines()
const requested = stdin === undefined ? '' : requestLine((await stdin.request) ?? '')
const prompt = requested ?? fail('stdin must start with the request, one JSON string on its own line')
trace('prompt', prompt)

if (env.RELAY_STDIN_END !== undefined && env.RELAY_STDIN_END !== 'stop') fail(`RELAY_STDIN_END must be stop, not ${env.RELAY_STDIN_END}`)
if (env.RELAY_PEER !== undefined && env.RELAY_PEER !== '1') fail(`RELAY_PEER must be 1, not ${env.RELAY_PEER}`)
const RUN = `${process.pid}-${Date.now().toString(36)}`
const peers: Peers | undefined =
  env.RELAY_PEER === '1'
    ? await (import(new URL('./peer.mjs', import.meta.url).href) as Promise<typeof import('./peer.mts')>)
        .then((peer) => peer.openPeers(RUN, out))
        .catch((error: unknown) => fail(`could not listen for peer calls: ${reason(error)}`))
    : undefined
const peerEnv: Readonly<Record<string, string>> =
  peers === undefined ? {} : { VIA_PEER_URL: peers.endpoint.url, VIA_PEER_TOKEN: peers.endpoint.token }

const agent = (() => {
  try {
    return platform.spawnHarness(bin as string, args, peerEnv)
  } catch (error) {
    return fail(`could not start ${bin}: ${reason(error)}`)
  }
})()
started = agent
agent.on('error', (error) => fail(`could not start ${bin}: ${error.message}`))
let cancel = async () => {}
let close: () => Promise<Closed> = async () => 'unoffered'
let closeSessionId: string | undefined
const stop = async (code: number, warn = false) => {
  agent.removeAllListeners('exit')
  let closed: Closed | undefined
  let timedOut = false
  const ended = async () => {
    await peers?.close()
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
  if (agent.pid !== undefined) platform.killTree(agent.pid, exitedOf(agent))
  if (warn) await warnSurvivor(out, closeSessionId, agent.pid, listed)
  if (warn) await flushStdout()
  process.exit(code)
}
process.on('SIGTERM', () => void stop(0))
if (env.RELAY_STDIN_END === 'stop') void stdin?.ended.then(() => stop(0))
process.on('SIGINT', () => void stop(0))
agent.on('exit', (code) => {
  out({ relay: 'agent_exit', code })
  process.exit(code ?? 1)
})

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

type Held = Exclude<InboxLine, { stop: true } | PeerReply>

const deliver = (value: Held, handlers: Inbox): void => {
  if (typeof value === 'string') {
    handlers.steer(value)
  } else if ('question' in value) {
    questions.get(value.question)?.(value.answer)
    questions.delete(value.question)
  } else if ('answer' in value) {
    asked.get(value.answer)?.(value.optionId)
    asked.delete(value.answer)
  } else {
    for (const [id, answerIt] of asked) {
      answerIt(null)
      asked.delete(id)
    }
    for (const id of [...questions.keys()]) closeQuestion(id)
    handlers.interrupt(value.interrupt)
  }
}

const held: Held[] = []
let handlers: Inbox | undefined

const readInboxLine = (raw: string, lineNumber: number): void => {
  const read = inboxLine(raw)
  if ('skipped' in read) {
    trace('inbox', { skipped: read.skipped, line: raw })
    process.stderr.write(`acp relay: skipped inbox line ${lineNumber}: ${read.skipped}\n`)
    return
  }
  trace('inbox', read.line)
  const value = read.line
  if (typeof value !== 'string' && 'peer' in value) {
    if (!peers?.reply(value)) trace('inbox', { skipped: 'no peer call with this id', peer: value.peer })
  } else if (typeof value !== 'string' && 'stop' in value) void stop(0)
  else if (handlers === undefined) held.push(value)
  else deliver(value, handlers)
}

const listen = (next: Inbox) => {
  handlers = next
  for (const value of held.splice(0)) deliver(value, next)
}

stdin?.each((raw, lineNumber) => {
  if (raw.trim()) readInboxLine(raw, lineNumber)
})

const dialogOf = (toolCallId: string | undefined, raw: { message?: unknown; method?: unknown } | undefined) => {
  const prefix = env.RELAY_DIALOGS
  if (!prefix || !toolCallId?.startsWith(prefix) || (raw?.method !== 'confirm' && raw?.method !== 'select')) return {}
  const said = typeof raw.message === 'string' ? Array.from(raw.message) : []
  const message = said.length > 500 ? `${said.slice(0, 500).join('')}…` : said.join('')
  return { dialog: raw.method, ...(message ? { message } : {}) }
}

const refusesAsks = policy === 'deny' || (policy === 'ask' && !env.RELAY_STEER)
const ask = (call: AskedCall, options: readonly AskOption[]): Picked | Promise<Picked> => {
  if (policy === 'allow') return choose(options, 'allow_once')
  if (refusesAsks) return choose(options, 'reject_once')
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
  if (!env.RELAY_STEER) return CANCEL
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
  quota,
  peer: peers,
  out,
  fail,
  end,
  reason,
  stop,
  attached,
  savedUpdate: (update) => savedUpdate(saver, update),
  rememberToolCall: (sessionId, call) => toolCalls.remember(sessionId, call),
  ask,
  refusesAsks,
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
