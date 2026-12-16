import type * as acp from '@agentclientprotocol/sdk/unstable'
import type { RelayLineOf } from '../../hooks/harness/core/wire-relay.ts'
import type { Shell } from './shell.mts'

type Banner = { readonly text: string; seen: string }
export type Banners = Map<string, Banner>

const startupInfoOf = (opened: unknown): string | undefined => {
  if (typeof opened !== 'object' || opened === null) return undefined
  const meta = (opened as { _meta?: unknown })._meta
  if (typeof meta !== 'object' || meta === null) return undefined
  const piAcp = (meta as { piAcp?: unknown }).piAcp
  if (typeof piAcp !== 'object' || piAcp === null) return undefined
  const startupInfo = (piAcp as { startupInfo?: unknown }).startupInfo
  return typeof startupInfo === 'string' && startupInfo ? startupInfo : undefined
}

export const noteBanner = (banners: Banners, sessionId: string, opened: unknown): void => {
  const startupInfo = startupInfoOf(opened)
  if (startupInfo) banners.set(sessionId, { text: startupInfo, seen: '' })
}

export const dropBanner = (banners: Banners, notification: acp.SessionNotification): boolean => {
  const banner = banners.get(notification.sessionId)
  const update = notification.update
  if (!banner || update.sessionUpdate !== 'agent_message_chunk' || update.content.type !== 'text') return false
  const seen = banner.seen + update.content.text
  if (!banner.text.startsWith(seen)) {
    banners.delete(notification.sessionId)
    return false
  }
  if (seen === banner.text) banners.delete(notification.sessionId)
  else banner.seen = seen
  return true
}

const JSON_RPC_INTERNAL_ERROR = -32603
const SESSION_NOT_FOUND = -32002
const AUTH_REQUIRED = -32000
type Offers = { readonly archive?: unknown; readonly delete?: unknown } | null | undefined

export { setTimeout as pause } from 'node:timers/promises'

export const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null | undefined)?.code

export const rpcCode = (error: unknown): number => {
  const code = codeOf(error)
  return typeof code === 'number' ? code : JSON_RPC_INTERNAL_ERROR
}

const howToForget = (offered: Offers): 'archived' | 'deleted' | undefined => {
  if (offered?.archive) return 'archived'
  return offered?.delete ? 'deleted' : undefined
}

export const forgetSession = async (
  shell: Shell,
  sessionId: string,
  offered: Offers,
  call: (how: 'archived' | 'deleted') => Promise<unknown>,
): Promise<void> => {
  const how = howToForget(offered)
  if (how === undefined) return shell.fail('the agent offers no way to delete or archive a session')
  const gone = await call(how).then(
    () => false,
    (error: unknown) => {
      if (codeOf(error) === SESSION_NOT_FOUND) return true
      return shell.fail(`could not ${how === 'archived' ? 'archive' : 'delete'} the session: ${shell.reason(error)}`)
    },
  )
  shell.out({ relay: 'forgotten', sessionId, how: gone ? 'gone' : how })
  return shell.stop(0)
}

export const NO_QUOTA = 'the agent reports no quota over ACP'

export const reportQuota = async (
  shell: Shell,
  ask: () => Promise<{ pools: RelayLineOf<'quota'>['pools'] }>,
  open: () => Promise<unknown>,
): Promise<void> => {
  const read = () => ask().catch((error: unknown) => shell.fail(`could not read the quota: ${shell.reason(error)}`))
  let { pools } = await read()
  if (pools.length === 0 && shell.quota === 'session') {
    await openSession(shell, undefined, open, open)
    ;({ pools } = await read())
  }
  shell.out({ relay: 'quota', pools })
  return shell.stop(0)
}

const lostSession = (shell: Shell, error: unknown): never => {
  const message = shell.reason(error)
  const rawData = (error as { data?: unknown } | null | undefined)?.data
  const data = typeof rawData === 'string' ? rawData : JSON.stringify(rawData ?? '')
  const heard = `${message} ${data}`
  const lost = codeOf(error) === SESSION_NOT_FOUND || /not found/i.test(heard) || heard.includes('Unknown sessionId')
  if (!lost) return shell.fail(`could not resume the session: ${message}`)
  shell.out({ relay: 'session_lost', message })
  return process.exit(1)
}

export const openSession = async <Resumed, Created>(
  shell: Shell,
  resume: string | undefined,
  resumeIt: (sessionId: string) => Promise<Resumed>,
  create: () => Promise<Created>,
): Promise<Resumed | Created> =>
  resume
    ? await resumeIt(resume).catch((error: unknown) => (signedOut(error) ? notSignedIn(shell, error) : lostSession(shell, error)))
    : await create().catch((error: unknown) =>
        signedOut(error) ? notSignedIn(shell, error) : shell.fail(`could not start a session: ${shell.reason(error)}`),
      )

const signedOut = (error: unknown) =>
  codeOf(error) === AUTH_REQUIRED && /auth/i.test(String((error as { message?: unknown } | null | undefined)?.message ?? ''))

const notSignedIn = (shell: Shell, error: unknown): never =>
  shell.fail(`the agent is not signed in (${shell.reason(error)}): sign in with the harness's own CLI, then try again.`)
