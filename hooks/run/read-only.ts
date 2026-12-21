import type { EngineInterface } from 'claude-code'
import type { Adapter, Choice } from '../harness/adapter'
import { hostFrom } from '../harness/core/remote'

type Engine = Pick<EngineInterface, 'fs' | 'env' | 'process'>

async function statOf($: Engine, path: string) {
  return $.fs.stat(path, { resolve: true }).catch(() => undefined)
}

async function occupant($: Engine, path: string, harmless: readonly string[], skip?: string): Promise<string | undefined> {
  const found = await statOf($, path)
  const hit = skip !== undefined && found?.realPath === skip ? undefined : found
  if (hit === undefined) return undefined
  if (hit.kind !== 'dir') return hit.realPath ?? path
  const entries = await $.fs.list(path).catch(() => undefined)
  return entries === undefined || entries.some((entry) => !harmless.includes(entry.name)) ? (hit.realPath ?? path) : undefined
}

async function climb($: Engine, prefix: string): Promise<'top' | 'unchecked' | 'up'> {
  const here = await statOf($, prefix || '.')
  const up = await statOf($, `${prefix}..`)
  if (!here?.realPath || !up?.realPath) return 'unchecked'
  return here.realPath === up.realPath ? 'top' : 'up'
}

async function foundAbove(
  $: Engine,
  folder: string,
  harmless: readonly string[],
  skip?: string,
): Promise<string | 'unchecked' | undefined> {
  let prefix = ''
  for (let depth = 0; depth < 64; depth += 1) {
    const found = await occupant($, `${prefix}${folder}`, harmless, skip)
    if (found !== undefined) return found
    const next = await climb($, prefix)
    if (next === 'top') return undefined
    if (next === 'unchecked') return 'unchecked'
    prefix += '../'
  }
  return 'unchecked'
}

export async function readOnlyGuard($: Engine, adapter: Adapter): Promise<Readonly<Record<string, string>> | string | undefined> {
  const guard = adapter.readOnlyGuard
  if (!guard) return undefined
  const listed = await $.process.run(guard.argv, { timeoutMs: 15_000 }).catch(() => undefined)
  return (listed?.exitCode === 0 ? guard.env(listed.stdout) : undefined) ?? guard.why
}

export const ANYWAY =
  'To run it anyway, start a new agent without `tools: read`, outside plan mode; or ask a harness that can enforce read-only.'

export async function unsafeRefusal(adapter: Adapter, $: Engine, chosen: Choice): Promise<string | undefined> {
  if (chosen.tools === 'read' && chosen.host !== undefined && (adapter.unsafeReadOnly || adapter.readOnlyGuard))
    return `${adapter.name} cannot run read-only on ${hostFrom(chosen.host).dest}: via checks what keeps it read-only on this machine, not on that one. ${ANYWAY}`
  const unsafe = chosen.tools === 'read' ? adapter.unsafeReadOnly : undefined
  const ownHome = unsafe?.own ? (await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) : undefined
  const own = ownHome ? (await statOf($, `${ownHome}/${unsafe?.folder}`))?.realPath : undefined
  const found = unsafe ? await foundAbove($, unsafe.folder, unsafe.harmless, own) : undefined
  if (!unsafe || !found) return undefined
  return found === 'unchecked'
    ? `${adapter.name} cannot run read-only here: this folder and those above it could not all be checked for ${unsafe.folder}, and ${unsafe.why}. ${ANYWAY}`
    : `${adapter.name} cannot run read-only here: ${unsafe.why} (${found}). ${ANYWAY}`
}
