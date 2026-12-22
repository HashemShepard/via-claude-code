import type { EngineInterface } from 'claude-code'
import { type AgentRecord, forgottenElsewhere, freshRecord } from '../agents/record'
import { markedRunning } from '../agents/subject'
import type { Adapter, Fork } from '../harness/adapter'
import type { PromptSpec } from '../harness/core/prompt'
import { hostFrom } from '../harness/core/remote'
import type { World } from '../world'

type $ = Pick<EngineInterface, 'agent' | 'store' | 'ui' | 'clock'>
type Forking = { readonly agentId: string; readonly adapter: Adapter; readonly record: AgentRecord; readonly asked: PromptSpec }
type Place = { readonly dest?: string; readonly folder?: string | undefined }

const placeOf = (host: string | undefined, cwd: string | undefined): Place => (host === undefined ? { folder: cwd } : hostFrom(host))

function misplaced(name: string, adapter: Adapter, source: Place, asked: Place): string | undefined {
  if (asked.dest !== source.dest)
    return `${name}'s session is on ${source.dest ?? 'this machine'}, so its fork runs there too: leave out the host line, or start a new agent on ${asked.dest ?? 'this machine'}.`
  if (adapter.forks !== 'in place' || !asked.folder || !source.folder || asked.folder === source.folder) return undefined
  return `${adapter.name} runs a fork in the folder of the agent it copies, ${source.folder}, not ${asked.folder}: start a new agent there without the fork line.`
}

async function sourceOf($: $, world: World, id: string): Promise<AgentRecord | undefined> {
  const source = await freshRecord(world, $, id)
  return source !== undefined && (await forgottenElsewhere(world, $, id)) ? { ...source, forgotten: true } : source
}

async function forkable($: $, world: World, source: AgentRecord | undefined, of: { id: string; name: string; harness: string }) {
  const { id, name, harness } = of
  if (source === undefined) return `via has no record of an agent ${name} to fork.`
  if (source.harness !== harness) return `${name} is a ${source.harness} agent: only a ${source.harness} agent can fork it.`
  if (!source.session || source.nested || source.forgotten) return `${name} has no ${harness} session to fork.`
  if (world.jobs.has(id) || (await markedRunning($, source))) return `${name} is still running: fork it once its run ends.`
  return { session: source.session, readOnly: source.mode === 'plan' || source.choice?.tools === 'read', host: source.choice?.host }
}

export async function forked($: $, world: World, forking: Forking): Promise<{ asked: PromptSpec; fork?: Fork } | string> {
  const { agentId, adapter, record, asked } = forking
  const name = asked.fork
  if (name === undefined) return { asked, ...(record.fork && !record.session ? { fork: record.fork } : {}) }
  if (record.session) return 'This agent already has a session: a fork line only starts a new agent.'
  const agents = await $.agent.list()
  const cwdOf = (id: string) => agents.find((agent) => agent.id === id)?.cwd
  const id = agents.find((agent) => agent.name === name)?.id ?? name
  const source = await sourceOf($, world, id)
  const from = await forkable($, world, source, { id, name, harness: adapter.name })
  if (typeof from === 'string') return from
  const wanted = asked.host ?? record.choice?.host ?? from.host
  const refused = misplaced(name, adapter, placeOf(from.host, cwdOf(id) ?? source?.cwd), placeOf(wanted, cwdOf(agentId) ?? record.cwd))
  if (refused !== undefined) return refused
  const host = wanted !== undefined && hostFrom(wanted).folder ? wanted : from.host
  return { asked: host === undefined ? asked : { ...asked, host }, fork: { session: from.session, readOnly: from.readOnly } }
}
