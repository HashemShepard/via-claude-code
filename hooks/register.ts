import type { AgentSpawnInput, AgentSpawnResult, EngineInterface, On, Register } from 'claude-code'
import { type AgentRecord, createRecord, KEPT, recordOf, storedRecord, updateRecord } from './agents/record'
import type { Adapter } from './harness/adapter'
import { isModel, promptOf } from './harness/core/prompt'
import { HARNESSES } from './harness/harnesses'
import { woken } from './nested/core/children'
import { steer, typed } from './questions/steer'
import { clearRaised, onChecks, onLifecycle, onRender, onStarting, onTools, onTurnStep, sizeWindow } from './register-handlers'
import { CHILD_CALL } from './run/core/steps'
import type { World } from './world'

const SENT = 'The coordinator sent a message while you were working:\n'
const ADDRESS = '\n\nAddress this before completing your current task.'
function fromCoordinator(text: string): string | undefined {
  if (!text.startsWith(SENT) || !text.endsWith(ADDRESS)) return undefined
  return text.slice(SENT.length, -ADDRESS.length).trim()
}
const OPEN = '<teammate-message'
const CLOSE = '</teammate-message>'
const skipSpace = (text: string, from: number): number => {
  let at = from
  while (at < text.length && /\s/.test(text[at] as string)) at += 1
  return at
}

const quoteAfter = (quote: string, character: string): string => {
  if (quote) return character === quote ? '' : quote
  return character === '"' || character === "'" ? character : ''
}

function tagEnd(text: string, from: number): number {
  let quote = ''
  let end = from
  for (; end < text.length; end += 1) {
    const character = text[end] as string
    if (!quote && character === '>') break
    quote = quoteAfter(quote, character)
  }
  return end
}

const trimmedBody = (body: string): string => body.replace(/^\r?\n/, '').replace(/\r?\n$/, '')

function messageAt(text: string, at: number): { body: string; next: number } | undefined {
  if (!text.startsWith(OPEN, at) || !/[\s>]/.test(text[at + OPEN.length] ?? '')) return undefined
  const end = tagEnd(text, at + OPEN.length)
  const close = text.indexOf(CLOSE, end + 1)
  if (end >= text.length || close < 0) return undefined
  return { body: trimmedBody(text.slice(end + 1, close)), next: close + CLOSE.length }
}

function messagesIn(text: string): string[] | undefined {
  const inner: string[] = []
  let at = skipSpace(text, 0)
  while (at < text.length) {
    const taken = messageAt(text, at)
    if (taken === undefined) return undefined
    inner.push(taken.body)
    at = skipSpace(text, taken.next)
  }
  return inner
}

export function unwrapped(text: string): string {
  const sent = fromCoordinator(text)
  if (sent !== undefined) return sent
  const inner = messagesIn(text)
  return inner !== undefined && inner.length > 0 ? inner.join('\n\n') : text
}

const STEP = 'mcp__plugin_via_step__step'

function choiceOf(world: World, adapter: Adapter, prompt: string): { model?: string } {
  const asked = promptOf(unwrapped(prompt), adapter)
  const fallback = adapter.defaultModel && isModel(world.defaultModel) ? world.defaultModel : undefined
  return { model: asked.model ?? fallback }
}

function handsBack(event: { permissionMode?: string; isTeammate?: boolean; workflow?: unknown; fork?: boolean }): boolean {
  return event.permissionMode === 'auto' && !event.isTeammate && event.workflow === undefined && !event.fork
}

type Spawn = {
  world: World
  e: AgentSpawnInput
  next: (event: AgentSpawnInput) => Promise<AgentSpawnResult>
}

type Host = Pick<EngineInterface, 'plugin' | 'session' | 'store' | 'ui'>

async function spawnedChild({ world, e, next }: Spawn, $: Host, adapter: Adapter, key: string): Promise<AgentSpawnResult> {
  world.spawns.delete(e.tool_use_id)
  if (!e.background) {
    const channel = world.channels.get(key)
    if (channel) channel.read = true
    return { deny: "via shows a harness's subagent only as a background agent, and background tasks are off" }
  }
  const model = world.channels.get(key)?.model
  const started = await next({ ...e, model: model ?? adapter.name, ...(model ? { description: `${e.description} · ${model}` } : {}) })
  if (started.agentId) {
    world.nested.set(started.agentId, key)
    world.background.add(started.agentId)
    await createRecord(world, $, started.agentId, {
      harness: adapter.name,
      nested: true,
      handback: handsBack(e),
      mode: e.permissionMode ?? 'default',
      description: e.description,
    })
  }
  return started
}

async function keepSpawn({ world, e }: Spawn, $: Host, adapter: Adapter, agentId: string): Promise<void> {
  if (e.background) world.background.add(agentId)
  else world.background.delete(agentId)
  const terms = { harness: adapter.name, handback: handsBack(e), mode: e.permissionMode ?? 'default' }
  const cwd = await $.session.cwd().catch(() => undefined)
  const kept = await recordOf(world, $, agentId)
  if (kept !== undefined && !kept.rebuilt)
    await updateRecord(world, $, agentId, { ...terms, description: e.description || kept.description, cwd: kept.cwd ?? cwd })
  else await createRecord(world, $, agentId, { ...terms, description: e.description, cwd })
}

async function resumable(world: World, $: Host, agentId: string, harness: string): Promise<AgentRecord | string> {
  const held = world.records.get(agentId)
  if (held?.session) return held
  await world.writing
  const kept = await storedRecord($, agentId).catch((error: unknown) => String(error))
  if (kept === 'forgotten')
    return `This agent was forgotten in another Claude Code session, so its ${harness} session is gone. Start a new agent.`
  if (typeof kept === 'string')
    return `via can't resume this ${harness} agent: it could not read its record (${kept}). Start a new agent with the same prompt.`
  if (kept === undefined)
    return `via can't resume this ${harness} agent: it keeps only its last ${KEPT} agents, and this one's ${harness} session is gone. Start a new agent with the same prompt.`
  return held && !held.rebuilt && !kept.session ? held : kept
}

async function resumeIn({ world, e }: Spawn, $: Host, adapter: Adapter): Promise<string | undefined> {
  if (e.resume === undefined) return undefined
  const resumed = await resumable(world, $, e.resume.agentId, adapter.name)
  if (typeof resumed === 'string') return resumed
  world.records.set(e.resume.agentId, { ...resumed, mode: e.permissionMode ?? 'default' })
  return undefined
}

async function spawnedOwn(spawn: Spawn, $: Host, adapter: Adapter | undefined): Promise<AgentSpawnResult> {
  const { world, e, next } = spawn
  const choice = adapter && !e.resume ? choiceOf(world, adapter, e.prompt) : undefined
  const shown = choice && !e.workflow ? [choice.model].filter(Boolean).join(' · ') : ''
  const refused = adapter ? await resumeIn(spawn, $, adapter) : undefined
  if (refused !== undefined) return { deny: refused }
  const started = await next(
    adapter && choice ? { ...e, model: choice.model ?? adapter.name, ...(shown ? { description: `${e.description} · ${shown}` } : {}) } : e,
  )
  if (started.agentId && adapter) await keepSpawn(spawn, $, adapter, started.agentId)
  return started
}

async function spawned(spawn: Spawn, $: Host): Promise<AgentSpawnResult> {
  const { world, e } = spawn
  const [plugin, name = ''] = (e.subagentType ?? '').split(':')
  const adapter = plugin === $.plugin.name ? world.adapters.get(name) : undefined
  const key = adapter && e.tool_use_id.startsWith(CHILD_CALL) ? world.spawns.get(e.tool_use_id) : undefined
  if (adapter === undefined) return spawnedOwn(spawn, $, adapter)
  const mode = e.permissionMode ?? 'default'
  world.starting.push(mode)
  try {
    return await (key !== undefined ? spawnedChild(spawn, $, adapter, key) : spawnedOwn(spawn, $, adapter))
  } finally {
    world.starting.splice(world.starting.indexOf(mode), 1)
  }
}

function onAppend(on: On, world: World): void {
  on('session.append', async ($, event, next) => {
    const inbox = event.agentId === undefined ? undefined : world.inboxes.get(event.agentId)
    const theirs = event.origin.kind === 'composer' || event.origin.kind === 'bridge'
    if (inbox !== undefined && theirs && event.message.type === 'attachment' && event.message.name === 'queued_command') {
      const message = typed(event.message.content)
      if (message && (await steer($, inbox, message)) === 'undelivered')
        $.ui.log(`via could not pass your message to ${inbox.name}: it had already finished`)
    }
    return next(event)
  })
}

function onTurnStart(on: On, world: World): void {
  on('turn.start', async ($, event, next) => {
    if (event.agentId === undefined) {
      if (world.raiseContextWindow)
        await $.session
          .model()
          .then((main) => sizeWindow($, main))
          .catch(() => undefined)
      else await clearRaised($).catch(() => undefined)
    } else {
      const rest = woken(event.text, world.nested)
      if (rest === '') {
        world.turns.set(event.turnId, { prompt: '', wake: true })
        return next(event)
      }
      const prompt = unwrapped(rest ?? event.text)
      if (prompt) world.turns.set(event.turnId, { prompt })
    }
    return next(event)
  })
}

export const register: Register = (on, options) => {
  const asked = options.timeoutMinutes
  const world: World = {
    adapters: new Map<string, Adapter>(HARNESSES.map((adapter) => [adapter.name, adapter])),
    defaultModel: typeof options.defaultModel === 'string' ? options.defaultModel.trim() : '',
    latest: new Set(
      (HARNESSES as readonly Adapter[]).flatMap(({ name, relay }) =>
        relay?.install?.latest && options[relay.install.latest] === 'latest' ? [name] : [],
      ),
    ),
    timeoutMinutes: typeof asked === 'number' && Number.isFinite(asked) && asked > 0 ? asked : 30,
    raiseContextWindow: options.raiseContextWindow === true,
    peerMessages: options.peerMessages === true,
    turns: new Map(),
    starting: [],
    records: new Map(),
    installs: new Map(),
    others: new Set(),
    inboxes: new Map(),
    channels: new Map(),
    nested: new Map(),
    parents: new Map(),
    spawns: new Map(),
    tool: STEP,
    jobs: new Map(),
    calls: new Map(),
    handed: new Map(),
    peers: new Map(),
    stdins: new Map(),
    asking: new Map(),
    asked: 0,
    interactive: true,
    background: new Set(),
  }
  onStarting(on, world)
  onChecks(on, world, STEP)
  onAppend(on, world)
  on('agent.spawn', ($, e, next) => spawned({ world, e, next }, $))
  onTurnStart(on, world)
  onLifecycle(on, world)
  onTools(on, world, STEP)
  onRender(on, world)
  onTurnStep(on, world)
}
