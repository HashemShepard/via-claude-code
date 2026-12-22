import type { EngineInterface } from 'claude-code'
import type { Choice } from '../harness/adapter'

export type AgentRecord = {
  harness: string
  nested?: true
  handback: boolean
  mode: string
  description?: string
  choice?: Choice
  session?: string
  folder?: string
  fork?: string
  cwd?: string
  runningUntil?: number
  report?: string
  handedBack?: boolean
  rebuilt?: true
  forgotten?: true
}

export type Records = {
  records: Map<string, AgentRecord>
  writing?: Promise<void>
  unsaved?: true
  cleared?: true
}

export const KEPT = 50
const TRIES = 3
const REPORT_KEPT = 16_000
const REPORT_START = 4_000
const keyOf = (agentId: string) => `agent:${agentId}`
type Store = Pick<EngineInterface, 'store' | 'ui'>

const isRecord = (value: unknown): value is AgentRecord =>
  typeof value === 'object' && value !== null && typeof (value as AgentRecord).harness === 'string'

function unsaved(world: Records, $: Store, error: unknown): void {
  if (world.unsaved) return
  world.unsaved = true
  try {
    let why = 'unknown error'
    try {
      why = String(error)
    } catch {}
    $.ui.log(
      `via could not read or save its agent records (${why}): an agent resumed after a restart runs in its harness's own default mode, without its last answer.`,
    )
  } catch {}
}

export async function recordOf(world: Records, $: Store, agentId: string): Promise<AgentRecord | undefined> {
  const held = world.records.get(agentId)
  if (held !== undefined) return held
  const stored = await $.store.get(keyOf(agentId)).catch((error: unknown) => unsaved(world, $, error))
  const raced = world.records.get(agentId)
  if (raced !== undefined) return raced
  if (!isRecord(stored)) return undefined
  world.records.set(agentId, stored)
  return stored
}

const isForgotten = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && (value as { forgotten?: unknown }).forgotten === true

export async function forgottenElsewhere(world: Records, $: Store, agentId: string): Promise<boolean> {
  let held: unknown
  try {
    held = await $.store.get(keyOf(agentId))
  } catch (error: unknown) {
    unsaved(world, $, error)
    return false
  }
  return isForgotten(held)
}

export async function storedRecord($: Store, agentId: string): Promise<AgentRecord | 'forgotten' | undefined> {
  const held = await $.store.get(keyOf(agentId))
  if (isForgotten(held)) return 'forgotten'
  return isRecord(held) ? held : undefined
}

function persist(world: Records, $: Store, write: () => Promise<void>): Promise<void> {
  world.writing = (world.writing ?? Promise.resolve()).then(write).catch((error: unknown) => unsaved(world, $, error))
  return world.writing
}

const shortened = (report: string): string =>
  `${report.slice(0, REPORT_START)}…\n[middle part cut; the whole answer is in the transcript]\n…${report.slice(REPORT_START - REPORT_KEPT)}`

function stored(record: AgentRecord): AgentRecord {
  const report = record.report
  const saved = report === undefined || report.length <= REPORT_KEPT ? { ...record } : { ...record, report: shortened(report) }
  delete saved.forgotten
  return saved
}

type At = { key: string; version: number; newest: boolean }

async function landed($: Store, { key, version, newest }: At, value: AgentRecord): Promise<boolean> {
  if (!newest) return (await $.store.set(key, value, { ifVersion: version })).isSet
  if (version !== 0 && !(await $.store.delete(key, { ifVersion: version })).isDeleted) return false
  return (await $.store.set(key, value, { ifVersion: 0 })).isSet
}

async function written($: Store, agentId: string, record: AgentRecord, newest: boolean): Promise<void> {
  const key = keyOf(agentId)
  for (let tries = 0; tries < TRIES; tries += 1) {
    if (record.forgotten) return
    const held = await $.store.get(key, { isVersioned: true })
    if (isForgotten(held.value)) {
      record.forgotten = true
      return
    }
    if (await landed($, { key, version: held.version, newest }, stored(record))) return
  }
  throw new Error(`another session kept changing ${key}`)
}

export function createRecord(world: Records, $: Store, agentId: string, record: AgentRecord): Promise<void> {
  world.records.set(agentId, record)
  return persist(world, $, async () => {
    if (!world.cleared) {
      world.cleared = true
      await $.store.delete('agents').catch(() => undefined)
      await $.store.delete('agent-ids').catch(() => undefined)
      await $.store.delete('forgotten-ids').catch(() => undefined)
    }
    await written($, agentId, record, true)
    if (record.forgotten) return
    const kept = (await $.store.keys()).filter((key) => key.startsWith('agent:'))
    for (const old of kept.splice(0, Math.max(0, kept.length - KEPT))) await $.store.delete(old).catch(() => undefined)
  })
}

export function updateRecord(world: Records, $: Store, agentId: string, change: Partial<AgentRecord>): Promise<void> {
  const held = world.records.get(agentId)
  if (held === undefined) return Promise.resolve()
  Object.assign(held, change)
  if (held.rebuilt || held.forgotten) return Promise.resolve()
  return persist(world, $, () => written($, agentId, held, false))
}

export async function freshRecord(world: Records, $: Store, agentId: string): Promise<AgentRecord | undefined> {
  await world.writing
  const stored = await $.store.get(keyOf(agentId)).catch(() => undefined)
  return isRecord(stored) ? stored : world.records.get(agentId)
}

export function forgetRecord(world: Records, $: Store, agentId: string): Promise<void> {
  world.records.delete(agentId)
  const done = (world.writing ?? Promise.resolve()).then(async () => {
    await $.store.set(keyOf(agentId), { forgotten: true })
  })
  world.writing = done.catch(() => undefined)
  return done
}
