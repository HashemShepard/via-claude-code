import * as acp from '@agentclientprotocol/sdk/unstable'
import { configure } from './client-v1-config.mts'
import { type Base, type Chat, type Link, type Opened, onUpdate, type Run } from './client-v1-state.mts'
import { converse, listenForInbox } from './client-v1-turns.mts'
import { translator } from './core/v1.mts'
import { closer } from './ending.mts'
import { env } from './env.mts'
import { readTuning } from './options.mts'
import { mcpV1, peerProvider } from './peer-servers.mts'
import { announce, forgetSession, forkOf, NO_QUOTA, noteBanner, openSession, pause } from './session.mts'
import type { Answered, Driver } from './shell.mts'

const CAPABILITIES: acp.ClientCapabilities = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
  session: { compaction: {}, notices: {} },
  subagents: {},
  elicitation: { form: {}, url: {} },
  _meta: { terminal_output_delta: true },
}

const forgetV1 = (run: Run, init: acp.InitializeResponse): Promise<void> => {
  const { ctx, shell } = run
  const sessionId = shell.forget as string
  return forgetSession(shell, sessionId, init.agentCapabilities?.sessionCapabilities, (how) =>
    ctx.request(how === 'archived' ? acp.methods.agent.session.archive : acp.methods.agent.session.delete, { sessionId }),
  )
}

const resultOf = (last: acp.PromptResponse | undefined): Answered => ({ stopReason: last?.stopReason ?? null })

const drive = async (run: Run): Promise<acp.PromptResponse | undefined> => {
  const { ctx, shell } = run
  const { cwd } = shell
  const init = await ctx.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: CAPABILITIES })
  if (shell.forget) {
    await forgetV1(run, init)
    return undefined
  }
  if (shell.quota) return shell.fail(NO_QUOTA)
  const resume = env.RELAY_SESSION
  const caps = init.agentCapabilities?.sessionCapabilities
  const fork = forkOf(shell, caps)
  const mcpServers = mcpV1(shell.peer, init, ctx)
  const opened = await openSession(shell, resume, {
    resume: (sessionId) => ctx.request(acp.methods.agent.session.load, { sessionId, cwd, mcpServers }),
    create: () =>
      fork
        ? ctx.request(acp.methods.agent.session.fork, { sessionId: fork, cwd, mcpServers })
        : ctx.request(acp.methods.agent.session.new, { cwd, mcpServers }),
  })
  const sessionId = resume ?? (opened as acp.NewSessionResponse).sessionId
  noteBanner(run.banners, sessionId, opened)
  run.toV2.sessionOpened(sessionId, opened)
  shell.onCancel(async () => {
    await ctx.notify(acp.methods.agent.session.cancel, { sessionId })
    await pause(500)
  })
  const close = closer(shell, sessionId, caps?.close ? () => ctx.request(acp.methods.agent.session.close, { sessionId }) : undefined)

  const link: Link = { ctx, shell, sessionId }
  const tuning = readTuning(shell)
  const configOptions = await configure(link, tuning, { opened: opened as Opened, first: true })
  const titled = !resume && (caps as { title?: unknown } | undefined)?.title
  await announce(shell, {
    sessionId,
    setTitle: titled ? (title) => ctx.request(acp.methods.agent.session.setTitle, { sessionId, title }) : undefined,
    model: configOptions.find((o) => o.id === 'model'),
  })
  const chat: Chat = {
    run,
    link,
    tuning,
    images: init.agentCapabilities?.promptCapabilities?.image === true,
    reopens: caps?.close != null && caps?.resume != null,
    mcpServers,
    queue: [shell.prompt],
    steering: new Set(),
    interrupt: undefined,
    last: undefined,
    extensionSteers: Promise.resolve(),
  }
  listenForInbox(chat)
  await converse(chat)
  shell.answered(resultOf(chat.last))
  await close()
  return chat.last
}

export const connectV1: Driver = async (shell) => {
  const base: Base = { shell, toV2: translator(), turn: { busy: false, sentPrompt: false, spokeIdle: false }, banners: new Map() }
  const last = await acp
    .client({ name: 'via' })
    .onConnect(shell.onConnect)
    .onRequest(acp.methods.client.session.requestPermission, (ctx) =>
      shell.ask({ ...ctx.params.toolCall, sessionId: ctx.params.sessionId }, ctx.params.options),
    )
    .onRequest(
      acp.methods.client.elicitation.create,
      (ctx) => shell.elicit(ctx.params, ctx.signal) as Promise<acp.CreateElicitationResponse> | acp.CreateElicitationResponse,
    )
    .onRequest(acp.methods.client.mcp.message, peerProvider.handleRequest)
    .onNotification(acp.methods.client.session.update, (ctx) => onUpdate(base, ctx.params))
    .connectWith(acp.ndJsonStream(shell.output, shell.input), (ctx) => drive({ ...base, ctx }))
  return resultOf(last)
}
