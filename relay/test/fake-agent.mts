import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk/unstable'
import { type HangUp, hangUp } from './support/hang-up.mts'
import { PNG } from './support/png.mts'
import { tether } from './support/tether.mts'

const echo = process.env.FAKE_ECHO === '1'
const log = (what: string) => process.env.FAKE_LOG && appendFileSync(process.env.FAKE_LOG, `${what}\n`)
const relaySettings = Object.keys(process.env).filter((key) => key.startsWith('RELAY_'))
if (process.env.FAKE_LOG_ENV) log(`env ${relaySettings.sort().join(',')}`)
let offered: acp.ClientCapabilities | undefined
const mcp = new acp.McpOverAcpCaller({ clientInfo: { name: 'fake-agent', version: '1' } })
let acpServers: acp.McpServerAcpDeclaration[] = []
const select = (id: string, category: string, currentValue: string, values: readonly string[]): acp.SessionConfigOption => ({
  id,
  name: id,
  category,
  type: 'select' as const,
  currentValue,
  options: values.map((value) => ({ value, name: value })),
})
const ALL_OPTIONS: acp.SessionConfigOption[] = [
  select('model', 'model', 'gpt-6-luna', ['gpt-6-luna', 'gpt-6.1-sol']),
  select('reasoning_effort', 'thought_level', 'medium', ['low', 'medium', 'high', 'xhigh']),
  select('mode', 'mode', 'read-only', ['read-only', 'agent-full-access']),
  select('fast-mode', 'model_config', 'off', ['off', 'on']),
  select('sandbox', 'other', 'on', ['on', 'off']),
]
const OPTIONS = process.env.FAKE_OPTIONS === 'plain' ? ALL_OPTIONS.filter((o) => o.category !== 'model_config') : ALL_OPTIONS
let release: (() => void) | undefined
const CANCELLED_USAGE: acp.Usage = { totalTokens: 5, inputTokens: 3, outputTokens: 2 }
let prompts = 0
const released = async (fifo: string) => {
  const handle = await open(fifo, 'r')
  try {
    await handle.read(Buffer.alloc(1), 0, 1)
  } finally {
    await handle.close()
  }
}
if (process.env.FAKE_INIT) log(`started ${process.pid}`)
const STOPS = ['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled'] as const satisfies readonly acp.StopReason[]
await acp
  .agent()
  .onNotification(acp.methods.agent.mcp.message, mcp.handleNotification)
  .onRequest(acp.methods.agent.initialize, async (ctx) => {
    if (process.env.FAKE_INIT === 'never') await new Promise<never>(() => {})
    if (process.env.FAKE_INIT === 'hold') await released(String(process.env.FAKE_RELEASE))
    offered = ctx.params.clientCapabilities
    const closing = process.env.FAKE_CLOSE === 'resume' ? { close: {}, resume: {} } : process.env.FAKE_CLOSE ? { close: {} } : {}
    const titled = process.env.FAKE_TITLE ? { ...closing, title: {} } : closing
    const forgets = process.env.FAKE_DELETE
    const sessionCapabilities = !forgets
      ? { ...titled, ...(process.env.FAKE_FORK ? { fork: {} } : {}) }
      : forgets === 'archive' || forgets === 'gone'
        ? { ...titled, list: {}, archive: {}, delete: {} }
        : { ...titled, delete: {} }
    return {
      protocolVersion: ctx.params.protocolVersion,
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: echo },
        sessionCapabilities,
        mcpCapabilities: { ...(process.env.FAKE_HTTP ? { http: true } : {}), ...(process.env.FAKE_ACP ? { acp: true } : {}) },
      },
    }
  })
  .onRequest(acp.methods.agent.session.load, async (ctx) => {
    if (process.env.FAKE_LOST === 'code') throw new acp.RequestError(-32002, 'gone away', { sessionId: ctx.params.sessionId })
    if (process.env.FAKE_LOST === 'other') throw new acp.RequestError(-32603, 'disk on fire')
    if (process.env.FAKE_LOST === 'unknown')
      throw new acp.RequestError(-32602, 'Invalid params', `Unknown sessionId: ${ctx.params.sessionId}`)
    if (process.env.FAKE_IMAGE === '1')
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 's1',
        update: { sessionUpdate: 'user_message_chunk', content: { type: 'image', mimeType: 'image/png', data: PNG } },
      })
    return {}
  })
  .onRequest(acp.methods.agent.session.fork, (ctx) => {
    log(`fork ${ctx.params.sessionId}`)
    return { sessionId: 's1' }
  })
  .onRequest(acp.methods.agent.session.new, (ctx) => {
    if (process.env.FAKE_DELETE) log('new')
    if (process.env.FAKE_MCP) log(`mcp ${JSON.stringify(ctx.params.mcpServers)}`)
    acpServers = ctx.params.mcpServers.filter(acp.isMcpServerAcp)
    if (process.env.FAKE_MCP) log(`peer-env ${JSON.stringify({ url: process.env.VIA_PEER_URL, token: process.env.VIA_PEER_TOKEN })}`)
    if (process.env.FAKE_MCP) log(`peer-args ${JSON.stringify(process.argv.slice(2))}`)
    return {
      sessionId: 's1',
      ...(process.env.FAKE_OPTIONS ? { configOptions: OPTIONS } : {}),
      ...(process.env.FAKE_MODES
        ? {
            modes: {
              currentModeId: 'ask',
              availableModes: process.env.FAKE_MODES.split(',').map((id) => ({ id, name: id })),
            },
          }
        : {}),
      ...(process.env.FAKE_BANNER ? { _meta: { piAcp: { startupInfo: process.env.FAKE_BANNER } } } : {}),
    }
  })
  .onRequest(acp.methods.agent.session.delete, (ctx) => {
    log(`delete ${ctx.params.sessionId}`)
    return {}
  })
  .onRequest(acp.methods.agent.session.archive, (ctx) => {
    if (process.env.FAKE_DELETE === 'gone') throw acp.RequestError.resourceNotFound(ctx.params.sessionId)
    log(`archive ${ctx.params.sessionId}`)
    return {}
  })
  .onRequest(acp.methods.agent.session.setMode, (ctx) => {
    if (process.env.FAKE_REFUSE === '1') throw acp.RequestError.invalidParams(`no mode ${ctx.params.modeId} here; try workspace-write`)
    log(`mode ${ctx.params.modeId}`)
    return {}
  })
  .onRequest(acp.methods.agent.session.setConfigOption, (ctx) => {
    if (process.env.FAKE_REFUSE === '1')
      throw acp.RequestError.invalidParams(`no ${ctx.params.configId} ${ctx.params.value} here; try gpt-6-luna`)
    log(`set ${ctx.params.configId}=${ctx.params.value}`)
    return { configOptions: OPTIONS }
  })
  .onRequest(acp.methods.agent.session.setTitle, (ctx) => {
    if (process.env.FAKE_TITLE === 'refuse') throw acp.RequestError.invalidParams('title too long')
    log(`title ${ctx.params.title}`)
    return { title: ctx.params.title }
  })
  .onRequest(acp.methods.agent.session.close, async () => {
    log('close')
    if (process.env.FAKE_CLOSE === 'exit') process.exit(0)
    if (process.env.FAKE_CLOSE === 'fail') throw acp.RequestError.internalError({ details: 'could not close the session' })
    if (process.env.FAKE_CLOSE === 'never') await new Promise<never>(() => {})
    return {}
  })
  .onRequest(acp.methods.agent.session.resume, () => {
    log('resume')
    return {}
  })
  .onNotification(acp.methods.agent.session.cancel, () => {
    log('cancel')
    if (process.env.FAKE_HANG !== 'stubborn') release?.()
  })
  .onRequest(acp.methods.agent.session.prompt, async (ctx) => {
    if (process.env.FAKE_INIT) log(`prompt ${ctx.params.prompt.map((b) => (b.type === 'text' ? b.text : b.type)).join('')}`)
    if (process.env.FAKE_LEFTOVER === '1' || process.env.FAKE_LEFTOVER === 'session') {
      const leftover = spawn('sh', ['-c', 'trap "" TERM; exec sleep 30'], {
        stdio: 'ignore',
        ...(process.env.FAKE_LEFTOVER === 'session' ? { detached: true } : {}),
      })
      if (process.env.FAKE_LEFTOVER === 'session') leftover.unref()
      log(`leftover ${leftover.pid}`)
      for (let attempt = 0; attempt < 1000; attempt++) {
        const ps = spawnSync('ps', ['-o', 'comm=', '-p', String(leftover.pid)], { encoding: 'utf8' })
        if (ps.status !== 0 || ps.stdout.trim() === 'sleep') break
      }
    }
    if (process.env.FAKE_ACP_CALLS) {
      for (const args of JSON.parse(process.env.FAKE_ACP_CALLS) as ({ tool?: string; session?: string } & Record<string, unknown>)[]) {
        const outcome = await mcp.request(
          ctx.client,
          String(acpServers[0]?.serverId),
          'tools/call',
          { name: args.tool ?? 'message', arguments: args.tool === undefined ? { to: args.to, message: args.message } : {} },
          args.session === undefined ? undefined : { sessionId: args.session },
        )
        await ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's1',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `acp ${JSON.stringify(outcome)}` } },
        })
      }
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_HANG) log('prompt')
    if (process.env.FAKE_HANG && (process.env.FAKE_HANG !== 'once' || prompts++ === 0)) {
      if (process.env.FAKE_TETHER) await tether(process.env.FAKE_TETHER)
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 's1',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'holding' } },
      })
      if (process.env.FAKE_HANG_UP) hangUp(process.env.FAKE_HANG_UP as HangUp)
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return { stopReason: 'cancelled', usage: CANCELLED_USAGE }
    }
    if (process.env.FAKE_BANNER) {
      const say = (text: string) =>
        ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's1',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
        })
      await say(process.env.FAKE_BANNER)
      await say('PONG')
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_SUBAGENT === '1') {
      const say = (update: acp.SessionUpdate) => ctx.client.notify(acp.methods.client.session.update, { sessionId: 's1', update })
      await say({ sessionUpdate: 'subagent_update', sessionId: 'c1', title: 'Reviewer', state: { state: 'running' } })
      await say({ sessionUpdate: 'subagent_update', sessionId: 'c1', state: { state: 'idle', stopReason: 'end_turn' } })
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_V1 === '1') {
      const say = (update: acp.SessionUpdate) => ctx.client.notify(acp.methods.client.session.update, { sessionId: 's1', update })
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'one ' } })
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'two' } })
      await say({ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'Read a.ts', kind: 'read', status: 'pending' })
      await say({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed' })
      await say({ sessionUpdate: 'plan', entries: [{ content: 'Read it', priority: 'high', status: 'pending' }] })
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'three' } })
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_IMAGE === 'message') {
      const image = { type: 'image' as const, mimeType: 'image/png', data: PNG }
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 's1',
        update: { sessionUpdate: 'session_message', messageId: 'm1', senderSessionId: 's1', recipientSessionId: 'c1', content: [image] },
      })
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 'c1',
        update: { sessionUpdate: 'session_message_chunk', messageId: 'm2', content: image },
      })
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_IMAGE === '1') {
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 's1',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'image', mimeType: 'image/png', data: PNG } },
      })
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_QUESTION) {
      const withdraw = new AbortController()
      const asking = ctx.client.request(
        acp.methods.client.elicitation.create,
        process.env.FAKE_QUESTION === 'url'
          ? {
              sessionId: 's1',
              mode: 'url',
              message: 'Sign in to continue.',
              url: process.env.FAKE_QUESTION_URL ?? 'https://example.com/login',
              elicitationId: 'e1',
            }
          : {
              sessionId: 's1',
              mode: 'form',
              message: 'Which target?',
              requestedSchema: {
                type: 'object',
                properties: { target: { type: 'string', enum: ['staging', 'production'] } },
                required: ['target'],
              },
            },
        { cancellationSignal: withdraw.signal },
      )
      if (process.env.FAKE_WITHDRAW === '1') withdraw.abort()
      const asked = await asking.catch((error: unknown) => ({ error: (error as { code?: unknown }).code }))
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 's1',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `got ${JSON.stringify(asked)}` } },
      })
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_ASK === '1') {
      if (process.env.FAKE_ASK_STALE === '1')
        await ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's1',
          update: { sessionUpdate: 'tool_call', toolCallId: 'ask-1', title: 'stale title', kind: 'read', status: 'pending' },
        })
      if (process.env.FAKE_ASK_DONE === '1') {
        await ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's1',
          update: { sessionUpdate: 'tool_call', toolCallId: 'ask-1', title: 'rm -rf build', kind: 'execute', status: 'pending' },
        })
        await ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's1',
          update: { sessionUpdate: 'tool_call_update', toolCallId: 'ask-1', status: 'completed' },
        })
      }
      if (process.env.FAKE_ASK_OTHER_SESSION === '1')
        await ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's2',
          update: { sessionUpdate: 'tool_call', toolCallId: 'ask-1', title: 'rm -rf build', kind: 'execute', status: 'pending' },
        })
      if (process.env.FAKE_ASK_ID_ONLY === '1') {
        await ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's1',
          update: { sessionUpdate: 'tool_call', toolCallId: 'ask-1', title: 'rm -rf build', kind: 'execute', status: 'pending' },
        })
        await ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 's1',
          update: { sessionUpdate: 'tool_call_update', toolCallId: 'ask-1', rawInput: { command: 'rm -rf build' } },
        })
      }
      const asked = await ctx.client.request(acp.methods.client.session.requestPermission, {
        sessionId: 's1',
        toolCall:
          process.env.FAKE_ASK_ID_ONLY === '1' || process.env.FAKE_ASK_DONE === '1' || process.env.FAKE_ASK_OTHER_SESSION === '1'
            ? { toolCallId: 'ask-1', status: 'pending' }
            : {
                toolCallId: process.env.FAKE_ASK_CALL_ID ?? 'ask-1',
                title: 'rm -rf build',
                kind: 'execute',
                status: 'pending',
                ...(process.env.FAKE_ASK_MESSAGE
                  ? {
                      rawInput: {
                        ...(process.env.FAKE_ASK_NO_METHOD === '1' ? {} : { method: 'confirm' }),
                        message: process.env.FAKE_ASK_MESSAGE,
                      },
                    }
                  : {}),
              },
        options: [
          { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
          { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
        ],
      })
      const chose = asked.outcome.outcome === 'selected' ? asked.outcome.optionId : 'cancelled'
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 's1',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `chose ${chose}` } },
      })
      return { stopReason: 'end_turn' }
    }
    if (process.env.FAKE_ERROR === 'record')
      throw acp.RequestError.internalError({ details: 'd'.repeat(600), request: { env: { OPENAI_API_KEY: 'sk-SECRET' } } })
    if (!echo) throw acp.RequestError.internalError({ details: "You've hit your usage limit. Try again at 10:04 PM." })
    const blocks = ctx.params.prompt.map((b) => (b.type === 'image' ? `image:${b.mimeType}:${b.data.length}` : b.type))
    const text = JSON.stringify({ offered, blocks })
    await ctx.client.notify(acp.methods.client.session.update, {
      sessionId: 's1',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
    })
    if (process.env.FAKE_STOP === 'future') return { stopReason: 'future' } as unknown as acp.PromptResponse
    const stopReason = STOPS.find((stop) => stop === (process.env.FAKE_STOP || 'end_turn'))
    if (stopReason === undefined) throw new Error(`FAKE_STOP must be one of ${STOPS.join(', ')}`)
    return { stopReason }
  })
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>)).closed
