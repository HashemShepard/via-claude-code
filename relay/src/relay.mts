import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable, Writable } from 'node:stream'
import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type { AskOption, InboxLine, PeerReply, Policy, RelayLine } from '../../hooks/harness/core/wire-relay.ts'
import { connectV1 } from './client-v1.mts'
import { connectV2 } from './client-v2.mts'
import { inboxLine, requestLine } from './core/inbox-line.mts'
import { toolCallMemory } from './core/tool-calls.mts'
import { descendants, flushStdout, warnClose, warnSurvivor } from './ending.mts'
import { env, spec } from './env.mts'
import { attached } from './images.mts'
import type { Peers } from './peer.mts'
import { type Harness, platform } from './platform.mts'
import { questionsOf } from './questions.mts'
import { reason } from './reason.mts'
import { type Saver, savedUpdate } from './saved.mts'
import { pause } from './session.mts'
import type { Answered, AskedCall, Closed, Inbox, Picked } from './shell.mts'

type Answer = (optionId: string | null) => void

const tracePath = env.RELAY_TRACE
if (tracePath) {
  try {
    mkdirSync(dirname(tracePath), { recursive: true, mode: 0o700 })
  } catch {}
}
const trace = (kind: 'prompt' | 'out' | 'inbox' | 'stop', data: unknown) => {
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

if (spec === 'invalid') fail('--spec must be a base64 JSON run: { env, files?, cwd?, argv }')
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
const stdin =
  forget || quota ? undefined : createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })[Symbol.asyncIterator]()
const requested = stdin === undefined ? '' : requestLine((await stdin.next()).value ?? '')
const prompt = requested ?? fail('stdin must start with the request, one JSON string on its own line')
trace('prompt', prompt)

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
let stopping = false
const attempt = async (step: string, run: () => Promise<unknown>) => {
  try {
    await run()
  } catch (error) {
    trace('stop', { step, failed: reason(error) })
  }
}
const stop = async (code: number, warn = false) => {
  stopping = true
  let closed: Closed | undefined
  let timedOut = false
  const ended = async () => {
    await attempt('peers', async () => peers?.close())
    await attempt('cancel', cancel)
    await attempt('close', async () => {
      closed = await close()
    })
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
process.on('SIGINT', () => void stop(0))
process.stdout.on('error', () => void (stopping || stop(0)))
process.stderr.on('error', () => {})

let final: Answered | undefined
let connection: AbortSignal | undefined
const exited = new Promise<void>((resolve) => agent.once('exit', () => resolve()))
const lost = async (error: unknown): Promise<never> => {
  await Promise.race([exited, pause(500)])
  if (stopping) return new Promise<never>(() => {})
  stopping = true
  const { exitCode: code, signalCode: signal } = agent
  if (exitedOf(agent)) out({ relay: 'agent_exit', code })
  const why = signal ? `the harness was ended by ${signal}` : code === null ? reason(error) : `the harness exited with ${code}`
  process.stderr.write(`acp relay: ${why}\n`)
  if (agent.pid !== undefined) platform.killTree(agent.pid, exitedOf(agent))
  await flushStdout()
  return process.exit(code || 1)
}
void exited.then(async () => {
  if (stopping) return
  if (agent.pid !== undefined) platform.killTree(agent.pid, true)
  await pause(2000)
  if (final === undefined) await lost(undefined)
})

const toolCalls = toolCallMemory()
const asked = new Map<string, Answer>()
let asks = 0
const files = env.RELAY_FILES
const saver: Saver = { files, run: RUN, reason, count: 0 }
const questions = questionsOf(out, () => `${RUN}-q${++asks}`, Boolean(env.RELAY_STEER))
const choose = (options: readonly AskOption[], kind: string): Picked => {
  const option = options.find((o) => o.kind === kind)
  return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } }
}

type Held = Exclude<InboxLine, { stop: true } | PeerReply>

const answered = (value: Held): boolean => {
  if (typeof value === 'string') return false
  if ('question' in value) {
    questions.answer(value.question, value.answer)
  } else if ('answer' in value) {
    asked.get(value.answer)?.(value.optionId)
    asked.delete(value.answer)
  } else return false
  return true
}

const deliver = (value: Held, handlers: Inbox): void => {
  if (answered(value)) return
  if (typeof value === 'string') {
    handlers.steer(value)
  } else if ('interrupt' in value) {
    for (const [id, answerIt] of asked) {
      answerIt(null)
      asked.delete(id)
    }
    questions.closeAll()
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
  else if (handlers === undefined && !answered(value)) held.push(value)
  else if (handlers !== undefined) deliver(value, handlers)
}

const listen = (next: Inbox) => {
  handlers = next
  for (const value of held.splice(0)) deliver(value, next)
}

const readInbox = async (lines: AsyncIterable<string>) => {
  let lineNumber = 0
  for await (const raw of lines) {
    lineNumber += 1
    if (raw.trim()) readInboxLine(raw, lineNumber)
  }
  await stop(0)
}
if (stdin !== undefined) void readInbox(stdin)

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

const result = await (env.RELAY_ACP === '2' ? connectV2 : connectV1)({
  input: Readable.toWeb(agent.stdout) as ReadableStream<Uint8Array>,
  output: Writable.toWeb(agent.stdin) as WritableStream<Uint8Array>,
  prompt,
  cwd,
  forget,
  quota,
  peer: peers,
  out,
  fail: (message) => {
    if (connection?.aborted) throw connection.reason
    return fail(message)
  },
  end,
  reason,
  stop,
  stopping: () => stopping,
  onConnect: ({ signal }) => {
    connection = signal
  },
  closed: (error) => connection?.aborted === true && error === connection.reason,
  answered: (result) => {
    final = result
  },
  attached,
  savedUpdate: (update) => savedUpdate(saver, update),
  rememberToolCall: (sessionId, call) => toolCalls.remember(sessionId, call),
  ask,
  refusesAsks,
  elicit: questions.ask,
  completed: questions.completed,
  listen,
  onCancel: (next) => {
    cancel = next
  },
  onClose: (next, sessionId) => {
    close = next
    closeSessionId = sessionId
  },
}).catch((error: unknown) => final ?? lost(error))

out({ relay: 'done', stopReason: result.stopReason })
cancel = async () => {}
await stop(result.failed ? 1 : 0, true)
