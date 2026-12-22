import * as acp from '@agentclientprotocol/sdk/unstable'
import { configure } from './client-v1-config.mts'
import { type Chat, failedPrompt, type Opened, printEnded } from './client-v1-state.mts'
import { env } from './env.mts'

const prompted = (chat: Chat, text: string): acp.PromptRequest => ({
  sessionId: chat.link.sessionId,
  prompt: [{ type: 'text', text }, ...(chat.images ? chat.run.shell.attached(text) : [])],
})

const refused = async (chat: Chat, text: string, error: unknown): Promise<void> => {
  if (chat.run.shell.closed(error)) await new Promise<never>(() => {})
  process.stderr.write(`acp relay: steer refused, queued: ${chat.run.shell.reason(error)}\n`)
  chat.queue.push(text)
}

const extensionSteer = async (chat: Chat, text: string): Promise<void> => {
  const { ctx, shell } = chat.run
  if (shell.stopping() || !chat.run.turn.busy || chat.interrupt !== undefined) return void chat.queue.push(text)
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
  if (shell.stopping()) return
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

export const listenForInbox = (chat: Chat): void => {
  chat.run.shell.listen({
    steer: (text) => {
      if (chat.run.turn.busy && chat.interrupt === undefined && env.RELAY_STEER) steer(chat, text)
      else chat.queue.push(text)
    },
    interrupt: (text) => {
      chat.interrupt = chat.interrupt === undefined ? text : `${chat.interrupt}\n\n${text}`
      chat.run.ctx.notify(acp.methods.agent.session.cancel, { sessionId: chat.link.sessionId }).catch(() => {})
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
    .request(acp.methods.agent.session.resume, { sessionId, cwd: shell.cwd, mcpServers: chat.mcpServers })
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
    .catch((error: unknown) =>
      shell.stopping() || shell.closed(error) ? new Promise<never>(() => {}) : failedPrompt(chat.run, sessionId, error),
    )
  turn.busy = false
  chat.last = response
  printEnded(chat.run, sessionId, response)
  if (chat.interrupt !== undefined && !shell.stopping()) await afterInterrupt(chat)
}

export const converse = async (chat: Chat): Promise<void> => {
  while (!chat.run.shell.stopping() && (chat.queue.length > 0 || chat.steering.size > 0)) {
    if (chat.queue.length === 0) {
      await Promise.all(chat.steering)
      continue
    }
    await promptOnce(chat, chat.queue.shift() as string)
  }
}
