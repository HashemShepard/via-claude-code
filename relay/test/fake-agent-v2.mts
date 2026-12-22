import { EventEmitter, once } from 'node:events'
import { appendFileSync, existsSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { type HangUp, hangUp } from './support/hang-up.mts'
import { PNG } from './support/png.mts'
import { tether } from './support/tether.mts'

const log = (what: string) => process.env.FAKE_LOG && appendFileSync(process.env.FAKE_LOG, `${what}\n`)
const turn = process.env.FAKE_TURN ?? 'echo'
const SESSION = 's1'
const USAGE = { totalTokens: 5, inputTokens: 3, outputTokens: 2 }
const select = (configId: string, category: string, currentValue: string, values: readonly string[]): acp.SessionConfigOption => ({
  configId,
  name: configId,
  category,
  type: 'select',
  currentValue,
  options: values.map((value) => ({ value, name: value })),
})
const OPTIONS: acp.SessionConfigOption[] = [
  select('model', 'model', 'gpt-6-luna', ['gpt-6-luna', 'gpt-6.1-sol']),
  select('approval', 'mode', 'read-only', ['read-only', 'agent-full-access']),
  select('reasoning_effort', 'thought_level', 'medium', ['low', 'medium', 'high']),
  { configId: 'fast-mode', name: 'fast-mode', category: 'model_config', type: 'boolean', currentValue: false },
]
const options = () => (process.env.FAKE_OPTIONS === 'nomode' ? OPTIONS.filter((o) => o.category !== 'mode') : OPTIONS)

const written = new EventEmitter()
const stream = acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>)
const watched: acp.Stream = {
  readable: stream.readable,
  writable: new WritableStream<acp.AnyMessage>({
    async write(message) {
      const writer = stream.writable.getWriter()
      try {
        await writer.write(message)
      } finally {
        writer.releaseLock()
      }
      const { result } = message as { result?: { messageId?: unknown } | null }
      if (typeof result?.messageId === 'string') written.emit(result.messageId)
    },
  }),
}
const answered = (messageId: string) => new Promise<void>((resolve) => written.once(messageId, () => resolve()))

let messages = 0
const cancels = new EventEmitter()
let hanging = false
let inserted: ((text: string) => void) | undefined
let held = false
let deferring = false
let closing = false
let closed = false
const asking = new AbortController()
let replied: Promise<void> | undefined
const mcp = new acp.McpOverAcpCaller({ clientInfo: { name: 'fake-v2', version: '1' } })
let acpServers: acp.McpServerAcpDeclaration[] = []
const turns = new EventEmitter()

const released = async (fifo: string) => {
  const handle = await open(fifo, 'r')
  try {
    await handle.read(Buffer.alloc(1), 0, 1)
  } finally {
    await handle.close()
  }
}

const ask = process.env.FAKE_ASK
const question = (mode: string): acp.CreateElicitationRequest => {
  if (mode === 'url')
    return { sessionId: SESSION, mode: 'url', message: 'Sign in to continue.', url: 'https://example.com/login', elicitationId: 'e1' }
  return {
    sessionId: mode === 'child' ? 's2' : SESSION,
    mode: 'form',
    message: 'Which target?',
    requestedSchema: {
      type: 'object',
      properties: { target: { type: 'string', enum: ['staging', 'production'] } },
      required: ['target'],
    },
    ...(mode === 'form' ? {} : { _meta: { codex: { delivery: 'async' } } }),
  }
}

let sessionOpened = false
const signIn = process.env.FAKE_SIGN_IN
let signedIn = signIn === undefined
const SIGN_IN_URL = {
  mode: 'url',
  message: 'Sign in and enter this code: AB12-CD34',
  url: 'https://example.com/device',
  elicitationId: 'sign-in',
} as const

const login = async (client: acp.AgentContext, request: { methodId: string; requestId: acp.RequestId }) => {
  const { methodId, requestId } = request
  if (signIn === 'dies') process.exit(1)
  log(`login ${methodId}`)
  const asking = client.request(acp.methods.client.elicitation.create, { ...SIGN_IN_URL, requestId })
  if (signIn === 'elsewhere') {
    signedIn = true
    await client.notify(acp.methods.client.elicitation.complete, { elicitationId: SIGN_IN_URL.elicitationId })
    log(`answered ${(await asking).action}`)
    return {}
  }
  const answered = await asking
  if (answered.action !== 'accept') throw new acp.RequestError(-32000, 'Authentication required: Sign-in did not complete')
  signedIn = true
  await client.notify(acp.methods.client.elicitation.complete, { elicitationId: SIGN_IN_URL.elicitationId })
  return {}
}
const QUOTA_POOLS: acp.QuotaPool[] = [
  {
    poolId: 'plan',
    label: 'Plan usage',
    state: 'available',
    meters: [{ meterId: 'seven_day', label: 'Weekly limit', usedPercent: 51.6, window: 'P7D', resetsAt: '2026-12-17T01:00:01.000Z' }],
  },
]
const textOf = (prompt: readonly acp.ContentBlock[]) => prompt.flatMap((b) => (acp.ContentBlock.isText(b) ? [b.text] : [])).join('')

await acp
  .agent({ name: 'fake-v2' })
  .onNotification(acp.methods.agent.mcp.message, mcp.handleNotification)
  .onRequest(acp.methods.agent.initialize, (ctx) => {
    log(`init ${JSON.stringify({ info: ctx.params.info, capabilities: ctx.params.capabilities })}`)
    const forgets = process.env.FAKE_DELETE
    return {
      protocolVersion: acp.PROTOCOL_VERSION,
      info: { name: 'fake-v2', version: '1.0.0' },
      ...(signIn ? { authMethods: [{ type: 'agent' as const, methodId: 'device', name: 'Device code' }] } : {}),
      capabilities: {
        ...(process.env.FAKE_QUOTA ? { quota: {} } : {}),
        ...(signIn ? { auth: { status: {} } } : {}),
        session: {
          prompt: { image: {} },
          mcp: { ...(process.env.FAKE_HTTP ? { http: {} } : {}), ...(process.env.FAKE_ACP ? { acp: {} } : {}) },
          ...(process.env.FAKE_TITLE ? { title: {} } : {}),
          ...(process.env.FAKE_FORK ? { fork: {} } : {}),
          ...(forgets === 'archive' ? { archive: {}, delete: {} } : forgets === 'delete' ? { delete: {} } : {}),
        },
      },
    }
  })
  .onRequest(acp.methods.agent.auth.login, (ctx) =>
    login(ctx.client, { methodId: ctx.params.methodId, requestId: ctx.requestId as acp.RequestId }),
  )
  .onRequest(acp.methods.agent.quota.status, () => {
    log('quota')
    if (process.env.FAKE_QUOTA === 'broken') throw acp.RequestError.internalError(undefined, 'usage service is down')
    return { pools: process.env.FAKE_QUOTA === 'session' && !sessionOpened ? [] : QUOTA_POOLS }
  })
  .onRequest(acp.methods.agent.session.new, (ctx) => {
    sessionOpened = true
    log('new')
    if (process.env.FAKE_MCP) log(`mcp ${JSON.stringify(ctx.params.mcpServers)}`)
    if (ctx.params._meta) log(`meta ${JSON.stringify(ctx.params._meta)}`)
    acpServers = (ctx.params.mcpServers ?? []).filter(acp.isMcpServerAcp)
    if (process.env.FAKE_NEW === 'auth' || !signedIn) throw acp.RequestError.authRequired()
    if (process.env.FAKE_NEW === 'server') throw new acp.RequestError(-32000, 'workspace path does not exist')
    if (process.env.FAKE_NEW === 'other') throw acp.RequestError.internalError(undefined, 'disk on fire')
    return process.env.FAKE_OPTIONS ? { sessionId: SESSION, configOptions: options() } : { sessionId: SESSION }
  })
  .onRequest(acp.methods.agent.session.fork, (ctx) => {
    log(`fork ${ctx.params.sessionId}`)
    if (process.env.FAKE_FORK === 'gone') throw new acp.RequestError(-32002, 'gone away')
    return { sessionId: SESSION }
  })
  .onRequest(acp.methods.agent.session.resume, async (ctx) => {
    if (process.env.FAKE_LOST === 'code') throw new acp.RequestError(-32002, 'gone away', { sessionId: ctx.params.sessionId })
    if (process.env.FAKE_LOST === 'auth' || !signedIn) throw acp.RequestError.authRequired()
    if (process.env.FAKE_LOST === 'other') throw acp.RequestError.internalError(undefined, 'disk on fire')
    log(`resume ${ctx.params.sessionId} replayFrom=${JSON.stringify(ctx.params.replayFrom ?? null)}`)
    if (ctx.params._meta) log(`meta ${JSON.stringify(ctx.params._meta)}`)
    await ctx.client.notify(acp.methods.client.session.update, {
      sessionId: ctx.params.sessionId,
      update: { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' },
    })
    return process.env.FAKE_OPTIONS ? { configOptions: options() } : {}
  })
  .onRequest(acp.methods.agent.session.setConfigOption, (ctx) => {
    if (process.env.FAKE_REFUSE === '1')
      throw acp.RequestError.invalidParams(undefined, `no ${ctx.params.configId} ${String(ctx.params.value)} here`)
    log(`set ${ctx.params.configId}=${String(ctx.params.value)}:${ctx.params.type}`)
    return { configOptions: options() }
  })
  .onRequest(acp.methods.agent.session.setTitle, (ctx) => {
    log(`title ${ctx.params.title}`)
    return { title: ctx.params.title }
  })
  .onRequest(acp.methods.agent.session.close, async () => {
    log('close')
    if (process.env.FAKE_CLOSE === 'exit') process.exit(0)
    closed = true
    asking.abort()
    turns.emit('closed')
    await replied
    if (process.env.FAKE_CLOSE === 'inbox') {
      closing = true
      const trace = String(process.env.FAKE_TRACE)
      const traced = new EventEmitter()
      const watcher = watch(trace, () => traced.emit('change'))
      const read = () => readFileSync(trace, 'utf8').includes('"kind":"inbox"')
      writeFileSync(String(process.env.FAKE_CLOSING), '')
      while (!read()) await once(traced, 'change')
      watcher.close()
    }
    return {}
  })
  .onRequest(acp.methods.agent.session.delete, (ctx) => {
    log(`delete ${ctx.params.sessionId}`)
    return {}
  })
  .onRequest(acp.methods.agent.session.archive, (ctx) => {
    log(`archive ${ctx.params.sessionId}`)
    return {}
  })
  .onNotification(acp.methods.agent.session.cancel, ({ params }) => {
    log(params.sessionId === SESSION ? 'cancel' : `cancel ${params.sessionId}`)
    cancels.emit(params.sessionId === SESSION ? 'cancel' : params.sessionId)
  })
  .onRequest(acp.methods.agent.terminal.cancel, async (ctx) => {
    log(`terminal/cancel ${ctx.params.terminalId}`)
    if (process.env.FAKE_CANCEL === 'hang') await new Promise<never>(() => {})
    const again = process.env.FAKE_CANCEL === 'again' ? once(cancels, 'cancel') : undefined
    await ctx.client.notify(acp.methods.client.session.update, {
      sessionId: SESSION,
      update: { sessionUpdate: 'notice', severity: 'info', title: `stopping ${ctx.params.terminalId}` },
    })
    await again
    return {}
  })
  .onRequest(acp.methods.agent.toolCall.cancel, async (ctx) => {
    log(`tool_call/cancel ${ctx.params.toolCallId}`)
    if (process.env.FAKE_CANCEL === 'hang') await new Promise<never>(() => {})
    const again = process.env.FAKE_CANCEL === 'again' ? once(cancels, 'cancel') : undefined
    await ctx.client.notify(acp.methods.client.session.update, {
      sessionId: SESSION,
      update: { sessionUpdate: 'notice', severity: 'info', title: `stopping ${ctx.params.toolCallId}` },
    })
    await again
    return {}
  })
  .onRequest(acp.methods.agent.session.prompt, async (ctx) => {
    const text = textOf(ctx.params.prompt)
    const messageId = `m${++messages}`
    log(`prompt ${text}${held || deferring ? ' while running' : ''}`)
    const say = (update: acp.SessionUpdate) => ctx.client.notify(acp.methods.client.session.update, { sessionId: SESSION, update })
    if (process.env.FAKE_REPEAT === '1' && messages > 1)
      await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' })
    if (hanging && process.env.FAKE_HOLD === '1') {
      log(`held ${text}`)
      await say({ sessionUpdate: 'notice', severity: 'info', title: `held ${text}` })
      await once(cancels, 'cancel')
      throw acp.RequestError.requestCancelled()
    }
    if (closing) {
      log(`prompt ${text} during close`)
      throw acp.RequestError.requestCancelled()
    }
    if (deferring) {
      turns.emit('second')
      await once(turns, 'idle')
    }
    if (held && inserted) {
      inserted(text)
      return { messageId }
    }
    if (turn === 'refuse') throw acp.RequestError.internalError({ details: "You've hit your usage limit. Try again at 10:04 PM." })
    const work = async () => {
      await say({ sessionUpdate: 'user_message', messageId, content: [{ type: 'text', text }] })
      await say({ sessionUpdate: 'state_update', state: 'running' })
      const store = process.env.FAKE_CREDENTIALS
      if (store && !existsSync(store)) {
        await say({
          sessionUpdate: 'state_update',
          state: 'idle',
          stopReason: 'error',
          error: { code: -32000, message: 'Authentication required' },
        })
        return
      }
      if (turn === 'error' && messages === 1) {
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'trying' } })
        await say({
          sessionUpdate: 'state_update',
          state: 'idle',
          stopReason: 'error',
          error: { code: -32603, message: 'the model is overloaded' },
        })
        return
      }
      if (turn === 'hang' && messages === 1) {
        if (process.env.FAKE_TETHER) await tether(process.env.FAKE_TETHER)
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'holding' } })
        hanging = true
        if (process.env.FAKE_HANG_UP) hangUp(process.env.FAKE_HANG_UP as HangUp)
        await once(cancels, 'cancel')
        hanging = false
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled', usage: USAGE })
        return
      }
      if (turn === 'acp') {
        for (const args of JSON.parse(String(process.env.FAKE_ACP_CALLS)) as ({ tool?: string; session?: string } & Record<
          string,
          unknown
        >)[]) {
          const outcome = await mcp.request(
            ctx.client,
            String(acpServers[0]?.serverId),
            'tools/call',
            { name: args.tool ?? 'message', arguments: args.tool === undefined ? { to: args.to, message: args.message } : {} },
            args.session === undefined ? undefined : { sessionId: args.session },
          )
          await say({
            sessionUpdate: 'agent_message_chunk',
            messageId: 'a1',
            content: { type: 'text', text: `acp ${JSON.stringify(outcome)}` },
          })
        }
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE })
        return
      }
      if (turn === 'nested' && messages === 1) {
        const told = (sessionId: string, state: acp.StateUpdate) =>
          say({ sessionUpdate: 'subagent_update', sessionId, title: sessionId, state, capabilities: { cancel: {} } })
        await told('s2', { state: 'idle', stopReason: 'end_turn', background: [{ type: 'subagent', sessionId: 's3' }] })
        await told('s3', { state: 'running', background: [] })
        const background = [{ type: 'subagent', sessionId: 's2' } as const]
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'started' } })
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE, background })
        await once(cancels, 's3')
        await told('s3', { state: 'idle', stopReason: 'cancelled', background: [] })
        await told('s2', { state: 'idle', stopReason: 'end_turn', background: [] })
        await say({ sessionUpdate: 'state_update', state: 'idle', background: [] })
        return
      }
      if (turn === 'reports' && messages === 1) {
        const working = [{ type: 'subagent', sessionId: 's2' } as const]
        const helper = (state: acp.StateUpdate) => say({ sessionUpdate: 'subagent_update', sessionId: 's2', title: 's2', state })
        await say({ sessionUpdate: 'state_update', state: 'running', background: working })
        await helper({ state: 'running', background: [] })
        await helper({ state: 'idle', stopReason: 'end_turn', background: [] })
        await say({ sessionUpdate: 'state_update', state: 'running', background: [] })
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE, background: [] })
        await Promise.race([released(String(process.env.FAKE_RELEASE)), once(turns, 'closed')])
        if (closed) return
        await say({ sessionUpdate: 'state_update', state: 'running' })
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'reported' } })
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE, background: [] })
        return
      }
      if (turn === 'lost' && messages === 1) {
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'started' } })
        const background = [{ type: 'subagent', sessionId: 's2' } as const]
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE, background })
        await say({ sessionUpdate: 'subagent_update', sessionId: 's2', title: 's2', state: { state: 'unknown' } })
        return
      }
      if (turn === 'helper' && messages === 1) {
        const working = { type: 'subagent', sessionId: 's2' } as const
        const server = { type: 'terminal', terminalId: 't-server' } as const
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'started' } })
        const first = {
          sessionUpdate: 'state_update',
          state: 'idle',
          usage: USAGE,
          background: [working, server],
        } satisfies acp.SessionUpdate
        if (process.env.FAKE_HELPER_STOP === 'error')
          await say({ ...first, stopReason: 'error', error: { code: -32603, message: 'the model is overloaded' } })
        else await say({ ...first, stopReason: 'end_turn' })
        await say({ sessionUpdate: 'state_update', state: 'idle', background: null })
        const helper = (state: acp.StateUpdate, capabilities: acp.SubagentSessionCapabilities = { cancel: {} }) =>
          say({ sessionUpdate: 'subagent_update', sessionId: 's2', title: 'Helper', state, capabilities })
        await helper({ state: 'running', background: [] })
        if (process.env.FAKE_HELPER === 'held') {
          hanging = true
          cancels.once('cancel', () => {
            hanging = false
          })
        }
        const ended = await Promise.race([
          released(String(process.env.FAKE_RELEASE)).then(() => 'finished'),
          once(cancels, 's2').then(() => 'cancelled'),
          once(turns, 'closed'),
        ])
        if (closed) return
        log(`helper ${String(ended)}`)
        if (process.env.FAKE_HELPER === 'server') return helper({ state: 'idle', stopReason: 'end_turn', background: [server] })
        await helper(
          ended === 'cancelled'
            ? { state: 'idle', stopReason: 'cancelled', background: [] }
            : { state: 'idle', stopReason: 'end_turn', background: [] },
        )
        await say({ sessionUpdate: 'state_update', state: 'idle', background: [server] })
        if (process.env.FAKE_HELPER !== 'reports') return
        await say({ sessionUpdate: 'state_update', state: 'running' })
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a2', content: { type: 'text', text: ' reported' } })
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE, background: [server] })
        return
      }
      if (turn === 'background' && messages === 1) {
        await say({ sessionUpdate: 'terminal_update', terminalId: 't-cancel', capabilities: { cancel: {} } })
        await say({ sessionUpdate: 'terminal_update', terminalId: 't-fixed', capabilities: { cancel: {} } })
        await say({ sessionUpdate: 'terminal_update', terminalId: 't-fixed', capabilities: {} })
        await say({ sessionUpdate: 'tool_call_update', toolCallId: 'c-cancel', capabilities: { cancel: {} } })
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'holding' } })
        await once(cancels, 'cancel')
        await say({
          sessionUpdate: 'state_update',
          state: 'idle',
          stopReason: 'cancelled',
          usage: USAGE,
          background: [
            { type: 'terminal', terminalId: 't-cancel' },
            { type: 'terminal', terminalId: 't-fixed' },
            { type: 'tool_call', toolCallId: 'c-cancel' },
          ],
        })
        return
      }
      if (turn === 'defer' && messages === 1) {
        deferring = true
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'first' } })
        await once(turns, 'second')
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE })
        deferring = false
        turns.emit('idle')
        return
      }
      if (turn === 'defer' && messages === 2) {
        await Promise.race([released(String(process.env.FAKE_RELEASE)), once(turns, 'closed')])
        if (closed) return
      }
      if (ask === 'early' && messages === 1) {
        const early = ctx.client.request(acp.methods.client.elicitation.create, question(ask), { cancellationSignal: asking.signal })
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'asked' } })
        const reply = await early
        const said = reply.action === 'accept' ? Object.values(reply.content ?? {}).join(' ') : reply.action
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: ` got ${said}` } })
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE })
        log('answered')
        return
      }
      if (ask !== undefined && messages === 1) {
        replied = ctx.client.request(acp.methods.client.elicitation.create, question(ask), { cancellationSignal: asking.signal }).then(
          async (reply) => {
            log(`replied ${reply.action}`)
            if (ask !== 'async' || reply.action !== 'accept') return
            await say({ sessionUpdate: 'state_update', state: 'running' })
            if (!closed) await Promise.race([released(String(process.env.FAKE_RELEASE)), once(turns, 'closed')])
            if (closed) return
            const said = Object.values(reply.content ?? {}).join(' ')
            await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a2', content: { type: 'text', text: `got ${said}` } })
            await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE })
            log('answered')
          },
          () => {},
        )
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'asked' } })
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE })
        if (ask === 'withdraw') asking.abort()
        return
      }
      if (turn === 'insert' && messages === 1) {
        held = true
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'holding' } })
        const next = await new Promise<string>((resolve) => {
          inserted = resolve
        })
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a2', content: { type: 'text', text: ` then ${next}` } })
        held = false
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE })
        return
      }
      if (turn === 'escalate-on-cancel' && messages === 1) {
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: 'holding' } })
        await once(cancels, 'cancel')
        const chose = await ctx.client.request(acp.methods.client.session.requestPermission, {
          sessionId: SESSION,
          title: 'gh pr diff 7',
          options: [
            { optionId: 'allow_once', name: 'Yes, proceed', kind: 'allow_once' },
            { optionId: 'cancel', name: 'No, and tell the agent what to do differently', kind: 'reject_once' },
          ],
        })
        log(`picked ${chose.outcome.outcome === 'selected' && 'optionId' in chose.outcome ? chose.outcome.optionId : 'cancelled'}`)
        await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled', usage: USAGE })
        return
      }
      if (turn === 'escalate' && messages <= Number(process.env.FAKE_ESCALATIONS ?? '1')) {
        await say({ sessionUpdate: 'agent_message_chunk', messageId: `a${messages}`, content: { type: 'text', text: 'I will check it.' } })
        const chose = await ctx.client.request(acp.methods.client.session.requestPermission, {
          sessionId: SESSION,
          title: 'gh pr diff 7',
          options: [
            { optionId: 'allow_once', name: 'Yes, proceed', kind: 'allow_once' },
            { optionId: 'cancel', name: 'No, and tell the agent what to do differently', kind: 'reject_once' },
          ],
        })
        const picked = chose.outcome.outcome === 'selected' && 'optionId' in chose.outcome ? chose.outcome.optionId : 'cancelled'
        log(`picked ${picked}`)
        if (picked !== 'allow_once') {
          await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled', usage: USAGE })
          if (process.env.FAKE_HOLD_RESPONSE === '1') {
            await say({ sessionUpdate: 'notice', severity: 'info', title: 'holding the response' })
            await once(cancels, 'cancel')
          }
          return
        }
      }
      if (turn === 'ask') {
        const subject = process.env.FAKE_SUBJECT
        if (subject === 'tool_call_other_session')
          await ctx.client.notify(acp.methods.client.session.update, {
            sessionId: 's2',
            update: {
              sessionUpdate: 'tool_call_update',
              toolCallId: 'ask-1',
              title: 'rm -rf build',
              kind: 'execute',
              rawInput: { command: ['rm', '-rf', 'build'] },
              status: 'pending',
            },
          })
        if (subject === 'tool_call_id' || subject === 'tool_call_done')
          await say({
            sessionUpdate: 'tool_call_update',
            toolCallId: 'ask-1',
            title: 'rm -rf build',
            kind: 'execute',
            rawInput: { command: ['rm', '-rf', 'build'] },
            status: subject === 'tool_call_done' ? 'cancelled' : 'pending',
          })
        const chose = await ctx.client.request(acp.methods.client.session.requestPermission, {
          sessionId: SESSION,
          title: 'Run a command',
          ...(subject === 'tool_call_id' || subject === 'tool_call_done' || subject === 'tool_call_other_session'
            ? { subject: { type: 'tool_call', toolCall: { toolCallId: 'ask-1' } } }
            : subject === 'tool_call'
              ? {
                  subject: {
                    type: 'tool_call',
                    toolCall: {
                      toolCallId: 'ask-1',
                      title: 'rm -rf build',
                      kind: 'execute',
                      rawInput: { command: ['rm', '-rf', 'build'] },
                    },
                  },
                }
              : subject === 'command'
                ? { subject: { type: 'command', command: 'rm -rf build', cwd: '/tmp' } }
                : {}),
          options: [
            { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
          ],
        })
        const picked = chose.outcome.outcome === 'selected' && 'optionId' in chose.outcome ? chose.outcome.optionId : 'cancelled'
        await say({ sessionUpdate: 'agent_message_chunk', messageId: 'a1', content: { type: 'text', text: `chose ${picked}` } })
      } else if (turn === 'image')
        await say({ sessionUpdate: 'agent_message', messageId: 'a1', content: [{ type: 'image', mimeType: 'image/png', data: PNG }] })
      else await say({ sessionUpdate: 'agent_message_chunk', messageId: `a${messages}`, content: { type: 'text', text: `echo ${text}` } })
      await say({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: USAGE })
      if (process.env.FAKE_RESEND === '1') await say({ sessionUpdate: 'user_message', messageId, content: [{ type: 'text', text }] })
    }
    if (process.env.FAKE_LATE === '1') {
      await work()
      return { messageId }
    }
    void answered(messageId).then(work)
    return { messageId }
  })
  .connect(watched).closed
