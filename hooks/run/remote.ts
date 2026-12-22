import type { EngineInterface, ProcessRunResult } from 'claude-code'
import type { Adapter } from '../harness/adapter'
import { npmWhy, PINNED_FILES } from '../harness/core/lock'
import {
  type Host,
  hex,
  hostFrom,
  installCommand,
  onHost,
  placeCommand,
  placedTest,
  RELAY_FILES,
  type RelayRequest,
  ssh,
} from '../harness/core/remote'
import { type Installs, pinOf, relayReady } from '../harness/install'

export type Remotes = { remotes: Map<string, Promise<string>> }
type $ = Pick<EngineInterface, 'fs' | 'plugin' | 'process'>
type Readying = Remotes & Installs & { latest: ReadonlySet<string> }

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

type Install = { readonly package: string; readonly folder: string; readonly entry: string }
type Installing = { readonly host: Host; readonly install: Install; readonly latest: boolean }

async function pinnedFiles($: $, install: Install): Promise<string> {
  const files = await Promise.all(PINNED_FILES.map((name) => $.fs.read(`${$.plugin.root}/${install.folder}/${name}`)))
  return JSON.stringify(Object.fromEntries(PINNED_FILES.map((name, at) => [name, files[at]])))
}

async function installOn($: $, dest: string, install: Install, pin: string | undefined): Promise<string> {
  const name = install.package.split('/').at(-1) as string
  const ran = await $.process
    .run(ssh(dest, pin === undefined ? installCommand('latest', install.package) : installCommand(pin)), {
      ...(pin === undefined ? {} : { stdin: await pinnedFiles($, install) }),
      timeoutMs: 300_000,
    })
    .catch(failedRun)
  const dir = ran.stdout.trim().split('\n').at(-1)
  if (ran.exitCode !== 0 || !dir?.startsWith('/'))
    throw new Error(
      `could not install ${name} on ${dest}: ${npmWhy(ran.stderr) || (ran.exitCode === 0 ? 'the install printed no folder' : `ssh exited with ${ran.exitCode}`)}`,
    )
  return `${dir}/${install.entry}`
}

async function remoteInstalled($: $, world: Remotes, { host, install, latest }: Installing): Promise<string> {
  const name = install.package.split('/').at(-1) as string
  const version = latest ? undefined : await pinOf($, install)
  if (!latest && version === undefined)
    throw new Error(
      `could not install ${name} on ${host.dest}: could not read which version to install from ${install.folder}/package-lock.json; reinstall the via plugin.`,
    )
  const pin = latest ? undefined : `${name}-${version}`
  const key = `${host.dest} ${pin ?? `latest:${install.package}`}`
  const known = world.remotes.get(key)
  if (known) return known
  const installing = installOn($, host.dest, install, pin)
  world.remotes.set(key, installing)
  installing.catch(() => world.remotes.delete(key))
  return installing
}

export function harnessReady(
  $: $ & Pick<EngineInterface, 'env'>,
  world: Readying,
  adapter: Adapter,
  host: string | undefined,
): Promise<{ installed?: string } | string> {
  const latest = world.latest.has(adapter.name)
  if (host === undefined || adapter.install === undefined) return relayReady(world, $, adapter, latest)
  return remoteInstalled($, world, { host: hostFrom(host), install: adapter.install, latest }).then(
    (installed) => ({ installed }),
    (error: unknown) => String((error as { message?: unknown })?.message ?? error),
  )
}
