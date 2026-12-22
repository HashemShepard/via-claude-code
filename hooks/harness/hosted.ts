import type { EngineInterface } from 'claude-code'
import { isRecord } from '../shared/json'

type Store = Pick<EngineInterface, 'store'>
const KEY = 'hosted'

async function hosted($: Store): Promise<Record<string, unknown>> {
  const kept = await $.store.get(KEY).catch(() => undefined)
  return isRecord(kept) ? kept : {}
}

export async function keepHosted($: Store, dest: string, harnesses: readonly string[]): Promise<void> {
  const { [dest]: _, ...others } = await hosted($)
  await $.store.set(KEY, harnesses.length === 0 ? others : { ...others, [dest]: [...harnesses] })
}

export async function hostsOf($: Store): Promise<(harness: string) => string[]> {
  const kept = Object.entries(await hosted($))
  return (harness) => kept.filter(([, names]) => Array.isArray(names) && names.includes(harness)).map(([dest]) => dest)
}
