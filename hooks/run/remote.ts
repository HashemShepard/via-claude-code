import type { EngineInterface, ProcessRunResult } from 'claude-code'
import { type Host, hex, onHost, placeCommand, placedTest, RELAY_FILES, type RelayRequest, ssh } from '../harness/core/remote'

export type Remotes = { remotes: Map<string, Promise<string>> }
type $ = Pick<EngineInterface, 'fs' | 'plugin' | 'process'>

const failedRun = (error: unknown): ProcessRunResult => ({
  exitCode: -1,
  stdout: '',
  stderr: String(error),
  isStdoutTruncated: false,
  isStderrTruncated: false,
})

async function place($: $, dest: string): Promise<string> {
  const files = await Promise.all(RELAY_FILES.map((name) => $.fs.read(`${$.plugin.root}/relay/${name}`)))
  const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(files.join('\0')))).slice(0, 16)
  const tested = await $.process.run(ssh(dest, placedTest(hash)), { timeoutMs: 30_000 }).catch(failedRun)
  if (tested.exitCode === 0) return hash
  const placed =
    tested.exitCode === 1
      ? await $.process
          .run(ssh(dest, placeCommand(hash)), {
            stdin: JSON.stringify(Object.fromEntries(RELAY_FILES.map((name, at) => [name, files[at]]))),
            timeoutMs: 60_000,
          })
          .catch(failedRun)
      : tested
  if (placed.exitCode !== 0)
    throw new Error(
      `could not put the relay on ${dest}: ${placed.stderr.trim().split('\n').slice(-3).join(' ') || `ssh exited with ${placed.exitCode}`}`,
    )
  return hash
}

function placed($: $, world: Remotes, dest: string): Promise<string> {
  const known = world.remotes.get(dest)
  if (known) return known
  const placing = place($, dest)
  world.remotes.set(dest, placing)
  placing.catch(() => world.remotes.delete(dest))
  return placing
}

export async function remoteRequest($: $, world: Remotes, host: Host, request: RelayRequest): Promise<{ argv: string[] }> {
  const wrapped = onHost(request, host, await placed($, world, host.dest))
  if (typeof wrapped === 'string') throw new Error(`could not run on ${host.dest}: ${wrapped}`)
  return wrapped
}
