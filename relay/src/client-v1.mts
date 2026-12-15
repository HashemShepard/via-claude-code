import * as acp from '@agentclientprotocol/sdk/unstable'
import { closeOutcome } from './ending.mts'
import { env } from './env.mts'
import {
  checkSelect,
  currentModel,
  envObject,
  isReserved,
  modelSuffix,
  noOption,
  refusedOption,
  type Surface,
  tune,
  type Wanted,
} from './options.mts'
import { type Banners, dropBanner, forgetSession, noteBanner, openSession, pause, rpcCode } from './session.mts'
import type { Closed, Driver, Shell } from './shell.mts'
import { type Translator, translator } from './v1.mts'

const CAPABILITIES: acp.ClientCapabilities = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
  session: { compaction: {}, notices: {} },
  subagents: {},
  elicitation: { form: {}, url: {} },
  _meta: { terminal_output_delta: true },
}

type Turn = { busy: boolean; sentPrompt: boolean; spokeIdle: boolean }
type Base = { readonly shell: Shell; readonly toV2: Translator; readonly turn: Turn; readonly banners: Banners }
type Run = Base & { readonly ctx: acp.ClientContext }
type Link = { readonly ctx: acp.ClientContext; readonly shell: Shell; readonly sessionId: string }
type Opened = { configOptions?: acp.SessionConfigOption[] | null }
type Tuned = { configOptions: acp.SessionConfigOption[] }
type Tuning = { readonly modeId: string | undefined; readonly options: Record<string, unknown>; readonly extra: Record<string, unknown> }
type Chat = {
  readonly run: Run
  readonly link: Link
  readonly tuning: Tuning
  readonly images: boolean
  readonly reopens: boolean
  readonly queue: string[]
  readonly steering: Set<Promise<void>>
  readonly closing: { run: () => Promise<Closed> }
  interrupt: string | undefined
  last: acp.PromptResponse | undefined
  extensionSteers: Promise<void>
}

const failedPrompt = (run: Base, sessionId: string, error: unknown): never => {
  const message = run.shell.reason(error)
  for (const notification of run.toV2.promptFailed(sessionId, { code: rpcCode(error), message })) run.shell.out(notification)
  return run.shell.end(message)
}

const printEnded = (run: Base, sessionId: string, response: acp.PromptResponse): void => {
  for (const notification of run.toV2.promptEnded(sessionId, response.stopReason, response.usage)) run.shell.out(notification)
}

const onUpdate = (run: Base, params: acp.SessionNotification): void => {
  const { shell, turn } = run
  const heard = params.update
  if (dropBanner(run.banners, params)) return
  if (heard.sessionUpdate === 'tool_call' || heard.sessionUpdate === 'tool_call_update') shell.rememberToolCall(params.sessionId, heard)
  if (!turn.busy && heard.sessionUpdate === 'agent_message_chunk') turn.spokeIdle = true
  for (const notification of run.toV2.update(params))
    shell.out(turn.sentPrompt ? { ...notification, update: shell.savedUpdate(notification.update) } : notification)
}

const applyMode = (link: Link, modeId: string) =>
  link.ctx
    .request(acp.methods.agent.session.setMode, { sessionId: link.sessionId, modeId })
    .catch((error: unknown) => link.shell.fail(`the agent refused mode ${modeId}: ${link.shell.reason(error)}`))

const sendOption = async (link: Link, tuned: Tuned, wanted: Wanted): Promise<void> => {
  const set = await link.ctx
    .request(acp.methods.agent.session.setConfigOption, {
      sessionId: link.sessionId,
      configId: wanted.configId,
      value: wanted.value as string,
    })
    .catch((error: unknown) => link.shell.fail(refusedOption(wanted, link.shell.reason(error))))
  tuned.configOptions = set.configOptions ?? tuned.configOptions
}

const setOption = async (link: Link, tuned: Tuned, wanted: Wanted): Promise<void> => {
  const { configId, value, forModel } = wanted
  if (typeof value !== 'string') link.shell.fail(`${configId} must be a string`)
  const option = tuned.configOptions.find((o) => o.id === configId)
  if (option === undefined) link.shell.fail(noOption(configId, forModel))
  if (option?.type === 'select') checkSelect(link.shell.fail, wanted, option.options)
  await sendOption(link, tuned, wanted)
}

const surfaceOf = (link: Link, tuned: Tuned, wanted: { forModel: string; first: boolean }): Surface => ({
  fail: link.shell.fail,
  forModel: wanted.forModel,
  find: (configId) => {
    const option = tuned.configOptions.find((o) => o.id === configId)
    return option && { reserved: isReserved(option.id, option.category) }
  },
  settable: () => tuned.configOptions.filter((o) => !isReserved(o.id, o.category)).map((o) => o.id),
  warn: (title) => {
    if (wanted.first) link.shell.out({ sessionId: link.sessionId, update: { sessionUpdate: 'notice', severity: 'warning', title } })
  },
  set: (configId, value) => setOption(link, tuned, { configId, value, forModel: wanted.forModel }),
})

const configure = async (link: Link, tuning: Tuning, session: { opened: Opened; first: boolean }): Promise<acp.SessionConfigOption[]> => {
  const { modeId, options, extra } = tuning
  if (modeId) await applyMode(link, modeId)
  const tuned: Tuned = { configOptions: session.opened.configOptions ?? [] }
  const model = env.RELAY_MODEL
  if (model) await sendOption(link, tuned, { configId: 'model', value: model, forModel: '' })
  const forModel = modelSuffix(tuned.configOptions.find((o) => o.id === 'model'))
  await tune(surfaceOf(link, tuned, { forModel, first: session.first }), options, extra)
  if (modeId && Object.keys(options).length > 0) await applyMode(link, modeId)
  return tuned.configOptions
}

const readTuning = (shell: Shell): Tuning => {
  const modeId = env.RELAY_AGENT_MODE
  const extra = envObject('RELAY_CONFIG', shell.fail)
  const options = envObject('RELAY_OPTIONS', shell.fail)
  return { modeId, options, extra }
}

const prompted = (chat: Chat, text: string): acp.PromptRequest => ({
  sessionId: chat.link.sessionId,
  prompt: [{ type: 'text', text }, ...(chat.images ? chat.run.shell.attached(text) : [])],
})

const refused = (chat: Chat, text: string, error: unknown): void => {
  process.stderr.write(`acp relay: steer refused, queued: ${chat.run.shell.reason(error)}\n`)
  chat.queue.push(text)
}

const extensionSteer = async (chat: Chat, text: string): Promise<void> => {
  const { ctx, shell } = chat.run
  if (!chat.run.turn.busy || chat.interrupt !== undefined) return void chat.queue.push(text)
  const reply = await ctx
    .request<{ outcome?: string }>('_session/steering', prompted(chat, text))
    .catch((error: unknown) => refused(chat, text, error))
  if (reply === undefined) return
  if (reply.outcome === 'injected') return void shell.out({ relay: 'steered' })
  if (reply.outcome === 'startedNewTurn')
    await ctx.notify(acp.methods.agent.session.cancel, { sessionId: chat.link.sessionId }).catch(() => {})
  chat.queue.push(text)
}

const steerByExtension = (chat: Chat, text: string): Promise<void> =>
  (chat.extensionSteers = chat.extensionSteers.then(() => extensionSteer(chat, text)))

const steerByPrompt = async (chat: Chat, text: string): Promise<void> => {
  const { ctx, shell, turn } = chat.run
  const response = await ctx
    .request(acp.methods.agent.session.prompt, prompted(chat, text))
    .catch((error: unknown) => refused(chat, text, error))
  if (response === undefined || response.stopReason === 'cancelled') return
  shell.out({ relay: 'steered' })
  if (turn.spokeIdle) {
    chat.last = response
    printEnded(chat.run, chat.link.sessionId, response)
  }
}

const steer = (chat: Chat, text: string): void => {
  const done: Promise<void> = (env.RELAY_STEER === 'steering' ? steerByExtension(chat, text) : steerByPrompt(chat, text)).finally(() =>
    chat.steering.delete(done),
  )
  chat.steering.add(done)
}

const listenForInbox = (chat: Chat): void => {
  chat.run.shell.listen({
    steer: (text) => {
      if (chat.run.turn.busy && chat.interrupt === undefined && env.RELAY_STEER) steer(chat, text)
      else chat.queue.push(text)
    },
    interrupt: (text) => {
      chat.interrupt = chat.interrupt === undefined ? text : `${chat.interrupt}\n\n${text}`
      void chat.run.ctx.notify(acp.methods.agent.session.cancel, { sessionId: chat.link.sessionId })
    },
  })
}

const reopen = async (chat: Chat): Promise<void> => {
  const { ctx, shell } = chat.run
  const { sessionId } = chat.link
  await ctx
    .request(acp.methods.agent.session.close, { sessionId })
    .catch((error: unknown) => shell.fail(`could not stop the interrupted step: ${shell.reason(error)}`))
  const reopened = await ctx
    .request(acp.methods.agent.session.resume, { sessionId, cwd: shell.cwd, mcpServers: [] })
    .catch((error: unknown) => shell.fail(`could not reopen the session after an interrupt: ${shell.reason(error)}`))
  chat.run.toV2.sessionOpened(sessionId, reopened)
  await configure(chat.link, chat.tuning, { opened: reopened as Opened, first: false })
}

const afterInterrupt = async (chat: Chat): Promise<void> => {
  chat.run.shell.out({ relay: 'interrupted' })
  if (chat.reopens) await reopen(chat)
  chat.queue.unshift(chat.interrupt as string)
  chat.interrupt = undefined
}

const promptOnce = async (chat: Chat, text: string): Promise<void> => {
  const { ctx, shell, toV2, turn } = chat.run
  const { sessionId } = chat.link
  shell.out({ relay: 'steered' })
  for (const notification of toV2.promptStarted(sessionId)) shell.out(notification)
  turn.busy = true
  turn.sentPrompt = true
  turn.spokeIdle = false
  const response = await ctx
    .request(acp.methods.agent.session.prompt, prompted(chat, text))
    .catch((error: unknown) => failedPrompt(chat.run, sessionId, error))
  turn.busy = false
  chat.last = response
  printEnded(chat.run, sessionId, response)
  if (chat.interrupt !== undefined) await afterInterrupt(chat)
}

const converse = async (chat: Chat): Promise<void> => {
  while (chat.queue.length > 0 || chat.steering.size > 0) {
    if (chat.queue.length === 0) {
      await Promise.all(chat.steering)
      continue
    }
    await promptOnce(chat, chat.queue.shift() as string)
  }
}

const announce = async (
  link: Link,
  resume: string | undefined,
  session: { init: acp.InitializeResponse; configOptions: acp.SessionConfigOption[] },
) => {
  const { ctx, shell, sessionId } = link
  shell.out({ relay: 'session', sessionId, cwd: shell.cwd })
  const title = env.RELAY_TITLE?.trim()
  const offered = session.init.agentCapabilities?.sessionCapabilities as { title?: unknown } | undefined
  if (!resume && title && offered?.title) await ctx.request(acp.methods.agent.session.setTitle, { sessionId, title }).catch(() => {})
  const model = currentModel(session.configOptions.find((o) => o.id === 'model'))
  if (model !== undefined) shell.out({ relay: 'model', name: model })
}

const forgetV1 = (run: Run, init: acp.InitializeResponse): Promise<void> => {
  const { ctx, shell } = run
  const sessionId = shell.forget as string
  return forgetSession(shell, sessionId, init.agentCapabilities?.sessionCapabilities, (how) =>
    ctx.request(how === 'archived' ? acp.methods.agent.session.archive : acp.methods.agent.session.delete, { sessionId }),
  )
}

const settle = async (chat: Chat): Promise<acp.PromptResponse | undefined> => {
  const outcome = chat.closing.run()
  const winner = await Promise.race([outcome, pause(2000).then(() => 'timeout' as const)])
  chat.closing.run = () => (winner === 'timeout' ? Promise.resolve('timeout') : outcome)
  return chat.last
}

const drive = async (run: Run): Promise<acp.PromptResponse | undefined> => {
  const { ctx, shell } = run
  const { cwd } = shell
  const init = await ctx.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: CAPABILITIES })
  if (shell.forget) {
    await forgetV1(run, init)
    return undefined
  }
  const resume = env.RELAY_SESSION
  const opened = await openSession(
    shell,
    resume,
    (sessionId) => ctx.request(acp.methods.agent.session.load, { sessionId, cwd, mcpServers: [] }),
    () => ctx.request(acp.methods.agent.session.new, { cwd, mcpServers: [] }),
  )
  const sessionId = resume ?? (opened as acp.NewSessionResponse).sessionId
  noteBanner(run.banners, sessionId, opened)
  run.toV2.sessionOpened(sessionId, opened)
  shell.onCancel(async () => {
    await ctx.notify(acp.methods.agent.session.cancel, { sessionId })
    await pause(500)
  })
  const caps = init.agentCapabilities?.sessionCapabilities
  const closing = {
    run: () => closeOutcome(caps?.close ? () => ctx.request(acp.methods.agent.session.close, { sessionId }) : undefined),
  }
  shell.onClose(() => closing.run(), sessionId)

  const link: Link = { ctx, shell, sessionId }
  const tuning = readTuning(shell)
  const configOptions = await configure(link, tuning, { opened: opened as Opened, first: true })
  await announce(link, resume, { init, configOptions })
  const chat: Chat = {
    run,
    link,
    tuning,
    images: init.agentCapabilities?.promptCapabilities?.image === true,
    reopens: caps?.close != null && caps?.resume != null,
    queue: [shell.prompt],
    steering: new Set(),
    closing,
    interrupt: undefined,
    last: undefined,
    extensionSteers: Promise.resolve(),
  }
  listenForInbox(chat)
  await converse(chat)
  return settle(chat)
}

export const connectV1: Driver = async (shell) => {
  const base: Base = { shell, toV2: translator(), turn: { busy: false, sentPrompt: false, spokeIdle: false }, banners: new Map() }
  const last = await acp
    .client({ name: 'via' })
    .onRequest(acp.methods.client.session.requestPermission, (ctx) =>
      shell.ask({ ...ctx.params.toolCall, sessionId: ctx.params.sessionId }, ctx.params.options),
    )
    .onRequest(
      acp.methods.client.elicitation.create,
      (ctx) => shell.elicit(ctx.params, ctx.signal) as Promise<acp.CreateElicitationResponse> | acp.CreateElicitationResponse,
    )
    .onNotification(acp.methods.client.session.update, (ctx) => onUpdate(base, ctx.params))
    .connectWith(acp.ndJsonStream(shell.output, shell.input), (ctx) => drive({ ...base, ctx }))
  return { stopReason: last?.stopReason ?? null }
}
