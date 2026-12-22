import type { EngineInterface } from 'claude-code'
import { type AgentRecord, freshRecord } from '../agents/record'
import { markedRunning } from '../agents/subject'
import type { PromptSpec } from '../harness/core/prompt'
import type { World } from '../world'

type $ = Pick<EngineInterface, 'agent' | 'store' | 'ui' | 'clock'>
type Forking = { readonly harness: string; readonly record: AgentRecord; readonly asked: PromptSpec }
export type Forked = { readonly asked: PromptSpec; readonly fork?: string }

const machineOf = (host: string | undefined) => host?.split(':')[0]

export async function forked($: $, world: World, { harness, record, asked }: Forking): Promise<Forked | string> {
  if (asked.fork === undefined) return { asked }
  if (record.session !== undefined) return 'This agent already has a session: a fork line only starts a new agent.'
  const id = (await $.agent.list()).find((agent) => agent.name === asked.fork)?.id ?? asked.fork
  const source = await freshRecord(world, $, id)
  if (source === undefined) return `via has no record of an agent ${asked.fork} to fork.`
  if (source.harness !== harness) return `${asked.fork} is a ${source.harness} agent: only a ${source.harness} agent can fork it.`
  if (source.session === undefined || source.nested || source.forgotten) return `${asked.fork} has no ${harness} session to fork.`
  if (world.jobs.has(id) || (await markedRunning($, source))) return `${asked.fork} is still running: fork it once its run ends.`
  const host = source.choice?.host
  if (asked.host !== undefined && machineOf(asked.host) !== machineOf(host))
    return `${asked.fork}'s session is on ${machineOf(host) ?? 'this machine'}, so its fork runs there too: leave out the host line, or start a new agent on ${machineOf(asked.host)}.`
  return { asked: { ...asked, ...((asked.host ?? host) ? { host: asked.host ?? host } : {}) }, fork: source.session }
}
