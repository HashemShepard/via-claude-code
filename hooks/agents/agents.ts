import type { AgentInfo } from 'claude-code'
import type { Adapter } from '../harness/adapter'
import { type Host, hostFrom, quote, ssh, sshOpen } from '../harness/core/remote'
import { HARNESSES } from '../harness/harnesses'
import type { World } from '../world'
import { check } from './check'
import { forget } from './forget'
import { type AgentRecord, forgottenElsewhere, freshRecord } from './record'
import { type Engine, failed, listed, live, markedRunning, type Outcome, type Subject } from './subject'
import { usage } from './usage'

const AGENTS_TOOL = 'agents'
const ALL: readonly Adapter[] = HARNESSES
const NAMES = listed(ALL.map((harness) => harness.name))
const REPORTING = listed(ALL.filter((harness) => harness.usage !== undefined).map((harness) => harness.name))

export const AGENTS_SPEC = {
  name: AGENTS_TOOL,
  description: [
    `This session's via agents (${NAMES} runs from Agent calls with a via: type), newest first. For an agent of an older session, use the harness's own resume or delete.`,
    "- list: the running and recent agents in this session, each agent: harness, title, whether it is running, and the shell command that opens its session in the harness's own UI (or why it cannot be opened now). An earlier agent is opened or forgotten by its id.",
    '- open (agent): that command alone. Run it in a terminal pane for the person to watch or take over; via opens nothing.',
    "- forget (agent): deletes the agent's harness session and via's record of it, once the person says yes in a dialog. The agent can no longer be resumed.",
    `- usage (harness, optional): what each installed harness reports is used of the person's plan, as pools of meters (percent used, when it resets). ${REPORTING} report it; the others say why not. Check it before a large run, to pick a harness with room.`,
    '- check (host): whether a `host:` line for that machine would work: ssh, node, npm, the folder and which harnesses it has. Use it before the first run on a machine, or when one fails.',
  ].join('\n'),
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['list', 'open', 'forget', 'usage', 'check'] },
      agent: { type: 'string', description: 'The agent id from list (open and forget).' },
      harness: { type: 'string', description: 'One harness by name, such as codex (usage). Omit for all installed.' },
      host: { type: 'string', description: 'machine[:folder], as in a `host:` line (check).' },
    },
    required: ['action'],
    additionalProperties: false,
  },
}

type OursEntry = Subject & { id: string; startTime: number }

type Seen = Pick<AgentInfo, 'id' | 'type' | 'description' | 'taskStatus' | 'startTime' | 'parentId'> & { cwd?: string }

async function dropped($: Engine, world: World, held: readonly Seen[]): Promise<Seen[]> {
  const session = await $.session.id().catch(() => undefined)
  const ids = new Set(held.map((info) => info.id))
  return [...world.started].flatMap(([id, started]): Seen[] => {
    const record = world.records.get(id)
    if (record === undefined || started.session !== session || ids.has(id)) return []
    const { description = '', cwd } = record
    return [{ id, type: '', description, taskStatus: 'completed', startTime: started.at, ...(cwd ? { cwd } : {}) }]
  })
}

async function ours($: Engine, world: World): Promise<OursEntry[]> {
  type Provisional = OursEntry & { parentId?: string }
  const provisional: Provisional[] = []
  const held = await $.agent.list()
  for (const info of [...held, ...(await dropped($, world, held))]) {
    const record = await freshRecord(world, $, info.id)
    if (record?.forgotten === true || (await forgottenElsewhere(world, $, info.id))) continue
    const [plugin, name = ''] = info.type.split(':')
    const harness = plugin === $.plugin.name && world.adapters.has(name) ? name : record?.harness
    if (harness === undefined) continue
    provisional.push({
      id: info.id,
      harness,
      nested: record?.nested === true,
      title: info.description,
      cwd: record?.cwd ?? info.cwd,
      running: live(info.taskStatus) || (await markedRunning($, record)),
      record,
      startTime: info.startTime,
      parentId: info.parentId,
    })
  }
  const viaIds = new Set(provisional.map((entry) => entry.id))
  return provisional
    .map(({ parentId, ...entry }) => ({
      ...entry,
      nested: entry.record !== undefined ? entry.nested : parentId !== undefined && parentId !== entry.id && viaIds.has(parentId),
    }))
    .sort((a, b) => b.startTime - a.startTime)
}

type Opening = { command: string; note?: string } | { why: string }

type Services = Map<string, Promise<boolean>>

type Reopen = NonNullable<Adapter['reopen']>
type Service = NonNullable<Reopen['service']>
type OpeningArgs = {
  w: World
  agentId: string
  harness: string
  nested: boolean
  cwd?: string
  running: boolean
  record: AgentRecord | undefined
  services?: Services
}

async function checkService($: Engine, service: Service, host: Host | undefined): Promise<boolean> {
  const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))
  const argv = host ? ssh(host.dest, service.argv.map(quote).join(' ')) : [...service.argv]
  const status = await $.process.run(argv, { ...(home ? { cwd: home } : {}), timeoutMs: 15_000 }).catch(() => undefined)
  return status !== undefined && status.exitCode === 0 && service.running(status.stdout)
}

async function serviceUp($: Engine, services: Services, service: Service, on: { name: string; host?: Host }): Promise<boolean> {
  const key = `${on.name}@${on.host?.dest ?? ''}`
  if (!services.has(key)) services.set(key, checkService($, service, on.host))
  return (await services.get(key)) ?? false
}

function commandOf(cwd: string | undefined, reopen: Reopen, session: string, host: Host | undefined): Opening {
  if (host) return { command: sshOpen(host, reopen.argv(session)), ...(reopen.note ? { note: reopen.note } : {}) }
  const argv = reopen.argv(session).map(quote).join(' ')
  return {
    command: cwd ? `cd ${quote(cwd)} && ${argv}` : argv,
    ...(reopen.note || !cwd
      ? {
          note: [reopen.note, cwd ? '' : 'Run it in the folder the agent worked in: via did not record it.'].filter(Boolean).join(' '),
        }
      : {}),
  }
}

async function opening($: Engine, args: OpeningArgs): Promise<Opening> {
  const { w, agentId, record } = args
  const services = args.services ?? new Map<string, Promise<boolean>>()
  const adapter = w.adapters.get(args.harness)
  if (adapter === undefined) return { why: `via no longer drives ${args.harness}.` }
  if (args.nested) return { why: `a subagent of a ${adapter.name} run: open its parent instead.` }
  const session = record?.session
  if (!session) return { why: `it has no ${adapter.name} session yet.` }
  const reopen = adapter.reopen
  if (reopen === undefined) return { why: `${adapter.name} has no way to open a session in its own UI.` }
  if (!reopen.midRun && (w.jobs.has(agentId) || args.running))
    return { why: `it is running: open it once its run ends, as a second ${adapter.name} on a session that is being written is unsafe.` }
  const host = record?.choice?.host === undefined ? undefined : hostFrom(record.choice.host)
  const service = reopen.service
  if (service && !(await serviceUp($, services, service, { name: adapter.name, ...(host ? { host } : {}) }))) return { why: service.why }
  return commandOf(args.cwd, reopen, session, host)
}

async function list($: Engine, world: World): Promise<string> {
  const agents = []
  const services: Services = new Map()
  for (const entry of await ours($, world)) {
    if (entry.nested) continue
    const open = await opening($, {
      w: world,
      agentId: entry.id,
      harness: entry.harness,
      nested: entry.nested,
      cwd: entry.cwd,
      running: entry.running,
      record: entry.record,
      services,
    })
    agents.push({
      agent: entry.id,
      harness: entry.harness,
      title: entry.title,
      running: world.jobs.has(entry.id) || entry.running,
      ...open,
    })
  }
  return agents.length === 0
    ? "via has no running or recent agents in this session. open and forget still take an earlier agent's id."
    : JSON.stringify(agents, null, 1)
}

async function subjectOf($: Engine, world: World, agentId: string): Promise<Subject | Outcome> {
  const entry = (await ours($, world)).find((candidate) => candidate.id === agentId)
  const record = entry !== undefined ? entry.record : await freshRecord(world, $, agentId)
  if (record?.forgotten === true || (await forgottenElsewhere(world, $, agentId))) return { result: `${agentId} was already forgotten.` }
  if (record === undefined && entry === undefined) return failed(`via has no record of agent ${agentId}.`)
  return {
    harness: record?.harness ?? entry?.harness ?? '',
    nested: entry?.nested ?? record?.nested === true,
    title: entry?.title ?? record?.description ?? '',
    cwd: record?.cwd ?? entry?.cwd,
    running: entry?.running ?? (await markedRunning($, record)),
    record,
  }
}

export async function agentsCall(
  $: Engine,
  world: World,
  input: { action?: unknown; agent?: unknown; harness?: unknown; host?: unknown },
): Promise<Outcome> {
  if (input.action === 'check') return check($, input.host)
  if (input.action === 'list') return { result: await list($, world) }
  if (input.action === 'usage')
    return usage($, world, typeof input.harness === 'string' && input.harness.trim() ? input.harness.trim() : undefined)
  if (input.action !== 'open' && input.action !== 'forget') return failed('action must be list, open, forget, usage or check.')
  const agentId = typeof input.agent === 'string' ? input.agent.trim() : ''
  if (!agentId) return failed(`${input.action} needs an agent: an id from list.`)
  const subject = await subjectOf($, world, agentId)
  if ('result' in subject) return subject
  if (input.action === 'forget') return forget($, world, agentId, subject)
  const open = await opening($, {
    w: world,
    agentId,
    harness: subject.harness,
    nested: subject.nested,
    cwd: subject.cwd,
    running: subject.running,
    record: subject.record,
  })
  if ('why' in open) return failed(`${agentId} can't be opened now: ${open.why}`)
  return { result: open.note ? `${open.command}\n\n${open.note}` : open.command }
}
