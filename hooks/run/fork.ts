import type { EngineInterface } from 'claude-code'
import { type AgentRecord, forgottenElsewhere, freshRecord } from '../agents/record'
import { markedRunning } from '../agents/subject'
import type { Adapter, Fork } from '../harness/adapter'
import type { PromptSpec } from '../harness/core/prompt'
import { hostFrom } from '../harness/core/remote'
import type { World } from '../world'

type $ = Pick<EngineInterface, 'agent' | 'store' | 'ui' | 'clock'>
type Forking = { readonly adapter: Adapter; readonly record: AgentRecord; readonly asked: PromptSpec }
async function sourceOf($: $, world: World, id: string): Promise<AgentRecord | undefined> {
  const source = await freshRecord(world, $, id)
  return source !== undefined && (await forgottenElsewhere(world, $, id)) ? { ...source, forgotten: true } : source
}

async function forkable($: $, world: World, source: AgentRecord | undefined, of: { id: string; name: string; adapter: Adapter }) {
  const { id, name, adapter } = of
  const harness = adapter.name
  if (source === undefined) return `via has no record of an agent ${name} to fork.`
  if (source.harness !== harness) return `${name} is a ${source.harness} agent: only a ${source.harness} agent can fork it.`
  if (!source.session || source.nested || source.forgotten) return `${name} has no ${harness} session to fork.`
  if (world.jobs.has(id) || (await markedRunning($, source))) return `${name} is still running: fork it once its run ends.`
  const fork: Fork = {
    session: source.session,
    readOnly: source.mode === 'plan' || source.choice?.tools === 'read',
    ...(adapter.forks === 'in place' && source.folder ? { folder: source.folder } : {}),
  }
  return { fork, host: source.choice?.host }
}

type Forked = { readonly asked: PromptSpec; readonly fork?: Fork; readonly source?: string }

export async function forked($: $, world: World, { adapter, record, asked }: Forking): Promise<Forked | string> {
  if (record.session) return asked.fork === undefined ? { asked } : 'This agent already has a session: a fork line only starts a new agent.'
  const name = asked.fork ?? record.fork
  if (name === undefined) return { asked }
  const id = (await $.agent.list()).find((agent) => agent.name === name)?.id ?? name
  const from = await forkable($, world, await sourceOf($, world, id), { id, name, adapter })
  if (typeof from === 'string') return from
  const wanted = asked.host ?? record.choice?.host ?? from.host
  const [there, here] = [from.host, wanted].map((host) => (host === undefined ? undefined : hostFrom(host)))
  if (there?.dest !== here?.dest)
    return `${name}'s session is on ${there?.dest ?? 'this machine'}, so its fork runs there too: leave out the host line, or start a new agent on ${here?.dest ?? 'this machine'}.`
  const host = here?.folder ? wanted : from.host
  return { asked: host === undefined ? asked : { ...asked, host }, fork: from.fork, source: id }
}
