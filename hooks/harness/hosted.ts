import type { EngineInterface } from 'claude-code'
import type { Adapter } from './adapter'
import { onPath } from './install'

type Store = Pick<EngineInterface, 'store'>
const PREFIX = 'host:'

export async function keepHosted($: Store, dest: string, harnesses: readonly string[]): Promise<void> {
  if (harnesses.length === 0) await $.store.delete(`${PREFIX}${dest}`)
  else await $.store.set(`${PREFIX}${dest}`, [...harnesses])
}

export async function hostsOf($: Store): Promise<(harness: string) => string[]> {
  const keys = (await $.store.keys().catch(() => [])).filter((key) => key.startsWith(PREFIX))
  const kept = await Promise.all(
    keys.map(async (key) => ({ dest: key.slice(PREFIX.length), names: await $.store.get(key).catch(() => undefined) })),
  )
  return (harness) => kept.filter(({ names }) => Array.isArray(names) && names.includes(harness)).map(({ dest }) => dest)
}

export const hostLines = (hosts: readonly string[]) => hosts.map((dest) => `\`host: ${dest}\``).join(' or ')

export async function hostNeeded($: Store & Pick<EngineInterface, 'env' | 'fs'>, adapter: Adapter): Promise<string | undefined> {
  const hosts = (await hostsOf($))(adapter.name)
  if (hosts.length === 0 || (await onPath($, adapter.bin))) return undefined
  return `${adapter.name} is not on this machine. Start the prompt with ${hostLines(hosts)} to run it there.`
}
