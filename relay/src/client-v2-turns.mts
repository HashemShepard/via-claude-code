import * as acp from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { backgroundOf, cancelling, goesOn, helpersWork, type Link, needsSignIn, releaseHeld } from './client-v2-state.mts'
import { codeOf, notSignedIn, pause, rpcCode } from './session.mts'

const REQUEST_CANCELLED = -32800
const FOLLOW_UP_MS = 5000

const failedPrompt = (link: Link, error: unknown): never => {
  const message = link.shell.reason(error)
  link.shell.out({
    sessionId: link.id,
    update: { sessionUpdate: 'state_update', state: 'idle', stopReason: 'error', error: { code: rpcCode(error), message } },
  })
  return link.shell.end(message)
}

export const send = (link: Link, text: string, steered = true): void => {
  const { ctx, shell, st, id } = link
  if (shell.stopping()) return
  releaseHeld(shell, st)
  if (steered) shell.out({ relay: 'steered' })
  st.refused.length = 0
  st.sentPrompt = true
  if (steered) st.unanswered.push(text)
  const before = st.latest
  st.latest = undefined
  const sent = { cancelled: false }
  st.inFlight.add(sent)
  ctx
    .request(acp.methods.agent.session.prompt, {
      sessionId: id,
      prompt: [{ type: 'text', text }, ...(st.images ? shell.attached(text) : [])],
    })
    .then(
      ({ messageId }) => {
        st.inFlight.delete(sent)
        if (!st.insertedBeforeLatest.has(messageId)) st.latest = undefined
        st.check()
      },
      (error: unknown) => {
        st.inFlight.delete(sent)
        if (shell.stopping() || shell.closed(error)) return
        if (!sent.cancelled || codeOf(error) !== REQUEST_CANCELLED) return failedPrompt(link, error)
        if (!st.working) st.latest ??= before
        st.check()
      },
    )
}

const cancelsOf = (link: Link): Promise<unknown>[] => {
  const { ctx, st, id } = link
  return backgroundOf(st).flatMap((work): Promise<unknown>[] => {
    if (acp.BackgroundWork.isTerminal(work) && st.cancellable.terminal.has(work.terminalId))
      return [ctx.request(acp.methods.agent.terminal.cancel, { sessionId: id, terminalId: work.terminalId })]
    if (acp.BackgroundWork.isToolCall(work) && st.cancellable.toolCall.has(work.toolCallId))
      return [ctx.request(acp.methods.agent.toolCall.cancel, { sessionId: id, toolCallId: work.toolCallId })]
    if (acp.BackgroundWork.isSubagent(work) && st.cancellable.subagent.has(work.sessionId))
      return [ctx.notify(acp.methods.agent.session.cancel, { sessionId: work.sessionId })]
    return []
  })
}

const interruptThenSend = (link: Link): void => {
  const { st } = link
  if (st.settling) return
  st.settling = true
  const cancels = cancelsOf(link)
  void Promise.race([Promise.allSettled(cancels), pause(2000)]).then(() => {
    st.settling = false
    const text = st.interrupt
    st.interrupt = undefined
    if (text === undefined) return
    link.shell.out({ relay: 'interrupted' })
    send(link, text)
  })
}

const goOn = (refused: readonly string[]): string =>
  [
    `Your request to go past your sandbox was refused: ${refused.join('; ')}.`,
    'No one can approve such a request in this run, so each one is refused and ends your turn.',
    'Do not ask for it again. Go on with the task within your sandbox, and give your full final answer; if the task needs what was refused, say so in that answer.',
  ].join(' ')

const awaitsHelpers = (link: Link): boolean => {
  const { st } = link
  if (helpersWork(st)) {
    st.waitedForHelper = true
    return true
  }
  if (st.waitedForHelper) {
    st.waitedForHelper = false
    const linger = {}
    st.lingering = linger
    void pause(FOLLOW_UP_MS).then(() => {
      if (st.lingering !== linger) return
      st.lingering = undefined
      st.check()
    })
  }
  return st.lingering !== undefined
}

const signInThenResend = (link: Link, failed: acp.IdleStateUpdate): void => {
  const { shell, st } = link
  const signIn = st.signIn
  st.signIn = undefined
  st.held = undefined
  st.latest = undefined
  st.signingIn = true
  const interrupted = (): boolean => {
    st.signingIn = false
    if (st.interrupt === undefined) return false
    st.latest = failed
    st.check()
    return true
  }
  signIn?.().then(
    () => interrupted() || send(link, st.unanswered.join('\n\n'), false),
    (error: unknown) =>
      shell.stopping() ||
      interrupted() ||
      notSignedIn(shell, new Error(`${shell.reason('error' in failed ? failed.error : undefined)}: ${shell.reason(error)}`)),
  )
}

export const checkSettled = (link: Link): void => {
  const { st } = link
  if (st.latest === undefined || st.inFlight.size > 0 || st.openQuestions > 0) return
  if (needsSignIn(link.shell, st, st.latest)) {
    signInThenResend(link, st.latest)
    return
  }
  if (st.interrupt === undefined && st.queue.length === 0 && goesOn(link.shell, st, st.latest.stopReason)) st.held = undefined
  else releaseHeld(link.shell, st)
  if (st.interrupt !== undefined) {
    interruptThenSend(link)
    return
  }
  const next = st.queue.shift()
  if (next !== undefined) {
    send(link, next)
    return
  }
  if (goesOn(link.shell, st, st.latest.stopReason)) {
    st.goneOn += 1
    send(link, goOn(st.refused), false)
    return
  }
  if (awaitsHelpers(link)) return
  const last = st.latest
  st.check = () => {}
  st.finishing = true
  st.finish(last)
}

export const listenForInbox = (link: Link): void => {
  const { ctx, st, id } = link
  link.shell.listen({
    steer: (text) => {
      if (st.finishing) return
      if (st.interrupt === undefined && !st.signingIn) send(link, text)
      else st.queue.push(text)
    },
    interrupt: (text) => {
      if (st.finishing) return
      st.interrupt = st.interrupt === undefined ? text : `${st.interrupt}\n\n${text}`
      cancelling(st)
      const isResting = st.latest !== undefined && st.inFlight.size === 0 && st.openQuestions === 0
      if (!isResting) ctx.notify(acp.methods.agent.session.cancel, { sessionId: id }).catch(() => {})
      if (!st.settling) st.check()
    },
  })
}
