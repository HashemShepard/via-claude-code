import { isRecord } from '../../shared/json'
import type { QuotaMeter, QuotaPool } from './wire-relay'

export const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
export const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
export const present = <T extends object>(fields: T): T =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T

function meterOf(value: unknown): QuotaMeter[] {
  if (!isRecord(value)) return []
  const meterId = text(value.meterId)
  if (meterId === undefined) return []
  return [
    present({
      meterId,
      label: text(value.label),
      usedPercent: amount(value.usedPercent),
      used: amount(value.used),
      limit: amount(value.limit),
      remaining: amount(value.remaining),
      unit: text(value.unit),
      window: text(value.window),
      resetsAt: text(value.resetsAt),
      status: text(value.status),
    }),
  ]
}

function poolOf(value: unknown): QuotaPool[] {
  if (!isRecord(value)) return []
  const poolId = text(value.poolId)
  if (poolId === undefined || !Array.isArray(value.meters)) return []
  return [
    present({
      poolId,
      label: text(value.label),
      description: text(value.description),
      state: text(value.state),
      meters: value.meters.flatMap(meterOf),
    }),
  ]
}

export function relayPools(stdout: string): readonly QuotaPool[] | undefined {
  for (const line of stdout.split('\n')) {
    if (!line.includes('"quota"')) continue
    try {
      const said: unknown = JSON.parse(line)
      if (isRecord(said) && said.relay === 'quota' && Array.isArray(said.pools)) {
        const pools = said.pools.flatMap(poolOf)
        return pools.length === 0 && said.pools.length > 0 ? undefined : pools
      }
    } catch {}
  }
  return undefined
}
