import type { Adapter } from '../harness/adapter'
import type { QuotaPool } from '../harness/core/wire-relay'
import { onPath, relayReady } from '../harness/install'
import type { World } from '../world'
import { failureWhy, relayLines } from './forget'
import { type Engine, failed, type Outcome } from './subject'

type Report = { harness: string; pools: readonly QuotaPool[] } | { harness: string; why: string }

async function report($: Engine, world: World, adapter: Adapter): Promise<Report> {
  const harness = adapter.name
  const usage = adapter.usage
  if (usage === undefined) return { harness, why: `${harness} reports no usage to via.` }
  const ready = adapter.relay?.install ? await relayReady(world, $, adapter, world.latest.has(harness)) : {}
  if (typeof ready === 'string') return { harness, why: ready }
  const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))
  const request = usage.request({ root: $.plugin.root, installed: ready.installed })
  const ran = await $.process
    .run([...request.argv], { env: request.env, stdin: '', ...(home ? { cwd: home } : {}), timeoutMs: 60_000 })
    .catch((error: unknown) => ({ exitCode: -1, stdout: '', stderr: String(error) }))
  if (ran.exitCode !== 0)
    return { harness, why: `${harness} did not report its usage: ${String(failureWhy(relayLines(ran.stdout), ran))}.` }
  const pools = usage.pools(ran.stdout)
  if (pools === undefined) return { harness, why: `${harness} did not report its usage: via could not read what it printed.` }
  if (pools.length === 0) return { harness, why: `${harness} reported no usage data.` }
  return { harness, pools }
}

const named = (names: readonly string[]) => `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`

export async function usage($: Engine, world: World, harness: string | undefined): Promise<Outcome> {
  const one = harness === undefined ? undefined : world.adapters.get(harness)
  if (harness !== undefined && one === undefined)
    return failed(`via drives no harness named ${harness}: ${named([...world.adapters.keys()])}.`)
  if (one !== undefined && !(await onPath($, one.bin))) return failed(`${one.name} is not installed: via found no ${one.bin} on PATH.`)
  const asked: Adapter[] = []
  for (const adapter of one === undefined ? world.adapters.values() : [one])
    if (one !== undefined || (await onPath($, adapter.bin))) asked.push(adapter)
  return { result: JSON.stringify(await Promise.all(asked.map((adapter) => report($, world, adapter))), null, 1) }
}
