import { isRecord } from '../../shared/json'
import type { QuotaMeter, QuotaPool } from './wire-relay'

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
const present = <T extends object>(fields: T): T =>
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

const AGY_WINDOWS: Readonly<Record<string, string>> = { weekly: 'P7D' }

function agyMeter(bucket: unknown): QuotaMeter[] {
  const meterId = isRecord(bucket) ? text(bucket.id) : undefined
  const left = isRecord(bucket) ? amount(bucket.remaining_fraction) : undefined
  if (!isRecord(bucket) || meterId === undefined || left === undefined) return []
  const window = text(bucket.window)
  return [
    present({
      meterId,
      label: window === undefined ? undefined : `${window} limit`,
      usedPercent: Math.round((1 - Math.min(1, Math.max(0, left))) * 1000) / 10,
      window: window === undefined ? undefined : AGY_WINDOWS[window],
      resetsAt: text(bucket.reset_time),
    }),
  ]
}

export function agyPools(stdout: string): readonly QuotaPool[] | undefined {
  const said = ((): unknown => {
    try {
      return JSON.parse(stdout)
    } catch {
      return undefined
    }
  })()
  const command = isRecord(said) ? said.command : undefined
  const data = isRecord(command) ? command.data : undefined
  const groups = isRecord(data) ? data.groups : undefined
  if (!Array.isArray(groups)) return undefined
  const pools = groups.flatMap((group): QuotaPool[] => {
    const name = isRecord(group) ? text(group.name) : undefined
    if (!isRecord(group) || name === undefined || !Array.isArray(group.buckets)) return []
    const meters = group.buckets.flatMap(agyMeter)
    return meters.length === 0 ? [] : [present({ poolId: name, label: name, description: text(group.description), meters })]
  })
  return pools.length === 0 && groups.length > 0 ? undefined : pools
}
