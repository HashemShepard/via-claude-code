import { spawnSync } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'
import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { descendantsOf, parsePairs } from './core/processes.mts'
import { platform } from './platform.mts'
import type { Closed, Shell } from './shell.mts'

export type Print = (event: v2.UpdateSessionNotification) => void

const notice = (print: Print, sessionId: string | undefined, title: string | undefined): void => {
  if (sessionId === undefined || title === undefined) return
  print({ sessionId, update: { sessionUpdate: 'notice', severity: 'warning', title } })
}

const closeOutcome = async (sendClose: (() => Promise<unknown>) | undefined): Promise<Closed> => {
  if (sendClose === undefined) return 'unoffered'
  try {
    await sendClose()
    return 'closed'
  } catch {
    return 'failed'
  }
}

export const closer = (shell: Shell, sessionId: string, sendClose: (() => Promise<unknown>) | undefined) => {
  let run = () => closeOutcome(sendClose)
  shell.onClose(() => run(), sessionId)
  return async (): Promise<void> => {
    const outcome = run()
    const winner = await Promise.race([outcome, pause(2000).then(() => 'timeout' as const)])
    run = () => (winner === 'timeout' ? Promise.resolve('timeout') : outcome)
  }
}

export const warnClose = (print: Print, sessionId: string | undefined, closed: Closed | undefined): void => {
  const title =
    closed === 'timeout'
      ? 'The harness took more than 2 s to close its session, so processes it started may still be running.'
      : closed === 'failed'
        ? "The harness didn't close its session, so processes it started may still be running."
        : undefined
  notice(print, sessionId, title)
}

export const descendants = (pid: number): number[] => {
  if (platform.listsPidAndParent === undefined) return []
  const { command, args } = platform.listsPidAndParent
  const listing = spawnSync(command, args, { encoding: 'utf8', timeout: 10_000, windowsHide: true })
  if (listing.status !== 0) return []
  return descendantsOf(parsePairs(listing.stdout), pid)
}

export const warnSurvivor = async (
  print: Print,
  sessionId: string | undefined,
  pid: number | undefined,
  listed: readonly number[],
): Promise<void> => {
  if (pid === undefined || sessionId === undefined) return
  let pids: number[] = []
  let group = false
  for (let waited = 0; ; waited += 50) {
    pids = platform.stillRunning(listed)
    group = platform.treeAlive(pid)
    if (!group && pids.length === 0) return
    if (waited >= 3000) break
    await pause(50)
  }
  notice(
    print,
    sessionId,
    pids.length > 0
      ? `A process the harness started was still running 3 s after the run ended (pid ${pids.join(', ')}).`
      : group
        ? `A process the harness started was still running 3 s after the run ended (process group ${pid}).`
        : undefined,
  )
}

export const flushStdout = async (): Promise<void> => {
  await new Promise((resolve) => process.stdout.write('', resolve))
}
