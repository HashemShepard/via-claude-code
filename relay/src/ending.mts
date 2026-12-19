import { spawnSync } from 'node:child_process'
import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import { descendantsOf, parsePairs } from './core/processes.mts'
import { platform } from './platform.mts'
import type { Closed } from './shell.mts'

export type Print = (event: v2.UpdateSessionNotification) => void

const notice = (print: Print, sessionId: string | undefined, title: string | undefined): void => {
  if (sessionId === undefined || title === undefined) return
  print({ sessionId, update: { sessionUpdate: 'notice', severity: 'warning', title } })
}

export const closeOutcome = async (sendClose: (() => Promise<unknown>) | undefined): Promise<Closed> => {
  if (sendClose === undefined) return 'unoffered'
  try {
    await sendClose()
    return 'closed'
  } catch {
    return 'failed'
  }
}

export const warnClose = (print: Print, sessionId: string | undefined, closed: Closed | undefined, timedOut: boolean): void => {
  const title =
    timedOut || closed === 'timeout'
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

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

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
    await wait(50)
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
