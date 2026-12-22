import { readFileSync } from 'node:fs'
import * as acp from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { configure } from './client-v2-config.mts'
import { cancelling, type Link, newState, onUpdate, releaseHeld, type State, watchedStream } from './client-v2-state.mts'
import { checkSettled, listenForInbox, send } from './client-v2-turns.mts'
import { closeOutcome } from './ending.mts'
import { env } from './env.mts'
import { currentModel, readTuning, sessionMeta } from './options.mts'
import { mcpV2, peerProvider } from './peer-servers.mts'
import { forgetSession, NO_QUOTA, openSession, pause, reportQuota } from './session.mts'
import type { Answered, AskedCall, Driver, Picked, Shell } from './shell.mts'

const V1_MISMATCH = 'this harness answered ACP v1, but via expected v2'

const pluginVersion = () => {
  try {
    const { version } = JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')) as { version?: unknown }
    return typeof version === 'string' ? version : 'unknown'
  } catch {
    return 'unknown'
  }
}

const asked = (request: acp.RequestPermissionRequest): AskedCall => {
  const subject = request.subject
  if (subject && acp.RequestPermissionSubject.isToolCall(subject))
    return { ...subject.toolCall, sessionId: request.sessionId, title: subject.toolCall.title ?? null, fallbackTitle: request.title }
  if (subject && acp.RequestPermissionSubject.isCommand(subject))
    return { sessionId: request.sessionId, title: request.title, kind: 'execute', rawInput: { command: subject.command } }
  return { sessionId: request.sessionId, title: request.title }
}

type Offered = acp.SessionCapabilities | null | undefined
const announce = async (
  link: Link,
  resume: string | undefined,
  session: { offered: Offered; configOptions: acp.SessionConfigOption[] },
) => {
  const { ctx, shell, id } = link
  shell.out({ relay: 'session', sessionId: id, cwd: shell.cwd })
  const title = env.RELAY_TITLE?.trim()
  if (!resume && title && session.offered?.title)
    await ctx.request(acp.methods.agent.session.setTitle, { sessionId: id, title }).catch(() => {})
  const model = currentModel(session.configOptions.find((o) => o.configId === 'model'))
  if (model !== undefined) shell.out({ relay: 'model', name: model })
}

const initialize = (ctx: acp.ClientContext, shell: Shell, st: State) =>
  ctx
    .request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      info: { name: 'via', version: pluginVersion() },
      capabilities: { elicitation: { form: {}, url: {} } },
    })
    .catch((error: unknown) => {
      if (!st.spokeV1) throw error
      shell.out({ relay: 'error', message: V1_MISMATCH })
      return shell.end(V1_MISMATCH)
    })

const signInOf = (ctx: acp.ClientContext, offered: readonly acp.AuthMethod[] | undefined) => {
  const methodId = env.RELAY_SIGN_IN
  if (!methodId || !env.RELAY_STEER || !offered?.some((method) => method.methodId === methodId)) return undefined
  return () => ctx.request(acp.methods.agent.auth.login, { methodId })
}

const forgetV2 = (ctx: acp.ClientContext, shell: Shell, offered: Offered): Promise<void> => {
  const sessionId = shell.forget as string
  return forgetSession(shell, sessionId, offered, (how) =>
    ctx.request(how === 'archived' ? acp.methods.agent.session.archive : acp.methods.agent.session.delete, { sessionId }),
  )
}

const resultOf = (last: acp.IdleStateUpdate | undefined): Answered => {
  const stopReason = last?.stopReason ?? null
  return { stopReason: typeof stopReason === 'string' ? stopReason : null, failed: stopReason === 'error' }
}

const drive = async (ctx: acp.ClientContext, shell: Shell, st: State): Promise<acp.IdleStateUpdate | undefined> => {
  const { cwd } = shell
  const init = await initialize(ctx, shell, st)
  const offered = init.capabilities?.session
  const opening = { cwd, mcpServers: mcpV2(shell.peer, init, ctx), ...sessionMeta(shell.fail) }
  if (shell.forget) {
    await forgetV2(ctx, shell, offered)
    return undefined
  }
  if (shell.quota) {
    if (init.capabilities?.quota == null) return shell.fail(NO_QUOTA)
    await reportQuota(
      shell,
      () => ctx.request(acp.methods.agent.quota.status, {}),
      () => ctx.request(acp.methods.agent.session.new, opening),
    )
    return undefined
  }
  const resume = env.RELAY_SESSION
  st.sessionId = resume
  const opened = await openSession(shell, resume, {
    resume: (sessionId) => ctx.request(acp.methods.agent.session.resume, { sessionId, ...opening }),
    create: () => ctx.request(acp.methods.agent.session.new, opening),
    signIn: signInOf(ctx, init.authMethods),
  })
  const id = resume ?? (opened as acp.NewSessionResponse).sessionId
  st.sessionId = id
  shell.onCancel(async () => {
    releaseHeld(shell, st)
    cancelling(st)
    await ctx.notify(acp.methods.agent.session.cancel, { sessionId: id })
    await pause(500)
  })
  const closing = {
    run: () => closeOutcome(offered ? () => ctx.request(acp.methods.agent.session.close, { sessionId: id }) : undefined),
  }
  shell.onClose(() => closing.run(), id)

  const link: Link = { ctx, shell, st, id }
  const configOptions = await configure(link, readTuning(shell), opened as { configOptions?: acp.SessionConfigOption[] })
  await announce(link, resume, { offered, configOptions })

  st.images = offered?.prompt?.image != null
  const finished = new Promise<acp.IdleStateUpdate>((resolve) => {
    st.finish = resolve
  })
  st.check = () => checkSettled(link)
  send(link, shell.prompt)
  listenForInbox(link)
  const last = await finished
  shell.answered(resultOf(last))
  const outcome = closing.run()
  const winner = await Promise.race([outcome, pause(2000).then(() => 'timeout' as const)])
  closing.run = () => (winner === 'timeout' ? Promise.resolve('timeout') : outcome)
  return last
}

const deliveredAsync = (meta: acp.CreateElicitationRequest['_meta']): boolean => {
  const key = env.RELAY_ASYNC_ASKS
  const own = key ? meta?.[key] : undefined
  return typeof own === 'object' && own !== null && 'delivery' in own && own.delivery === 'async'
}

const canStartTurn = (st: State, request: acp.CreateElicitationRequest) =>
  'sessionId' in request && request.sessionId === st.sessionId && deliveredAsync(request._meta)

const elicitOpen = async (
  shell: Shell,
  st: State,
  request: acp.CreateElicitationRequest,
  signal: AbortSignal,
): Promise<acp.CreateElicitationResponse> => {
  const reply = shell.elicit(request, signal) as Promise<acp.CreateElicitationResponse> | acp.CreateElicitationResponse
  if (!canStartTurn(st, request)) return reply
  st.openQuestions += 1
  try {
    const answered = await reply
    if (answered.action === 'accept') st.latest = undefined
    return answered
  } finally {
    st.openQuestions -= 1
    setImmediate(() => st.check())
  }
}

const askPermission = async (shell: Shell, st: State, request: acp.RequestPermissionRequest): Promise<Picked> => {
  const call = asked(request)
  const picked = await shell.ask(call, request.options)
  const chosen = picked.outcome.outcome === 'selected' ? picked.outcome.optionId : undefined
  const allowed = request.options.some((option) => option.optionId === chosen && option.kind.startsWith('allow'))
  if (shell.refusesAsks && !allowed && request.sessionId === st.sessionId)
    st.refused.push(call.title || call.fallbackTitle || 'a permission request')
  return picked
}

export const connectV2: Driver = async (shell) => {
  const st = newState()
  const ended = await acp
    .client({ name: 'via' })
    .onConnect(shell.onConnect)
    .onRequest(acp.methods.client.session.requestPermission, (ctx) => askPermission(shell, st, ctx.params))
    .onRequest(acp.methods.client.elicitation.create, (ctx) => elicitOpen(shell, st, ctx.params, ctx.signal))
    .onNotification(acp.methods.client.elicitation.complete, (ctx) => shell.completed(ctx.params.elicitationId))
    .onRequest(acp.methods.client.mcp.message, peerProvider.handleRequest)
    .onNotification(acp.methods.client.session.update, (ctx) => onUpdate(shell, st, ctx.params))
    .connectWith(watchedStream(shell, st), (ctx) => drive(ctx, shell, st))
  return resultOf(ended)
}
