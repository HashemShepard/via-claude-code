import type { EngineInterface, StreamHook, TurnStepChunk, TurnStepResult } from 'claude-code'
import { type AgentRecord, forgottenElsewhere, recordOf, updateRecord } from '../agents/record'
import type { Adapter, Choice, Mode } from '../harness/adapter'
import { strictest } from '../harness/core/norm'
import { effortThinking, helpOf, isModel, type PromptSpec, promptOf } from '../harness/core/prompt'
import { hostFrom } from '../harness/core/remote'
import { relayReady } from '../harness/install'
import { cachedModels } from '../harness/models'
import { childRun } from '../nested/children'
import { cancelRefused } from '../questions/refused'
import { openInbox } from '../questions/steer'
import type { Turn, World } from '../world'
import { differs, mergedOf, moved } from './choice'
import type { Job, Mark } from './core/jobs'
import { added } from './core/report'
import { endJob, jobResult, pump, startJob } from './core/steps'
import { deliver, HANDBACK_TOOL, handbackAsked, respond, textChunks } from './handback'
import { ANYWAY, readOnlyGuard, unsafeRefusal } from './read-only'
import { remoteReady } from './remote'
import { cutOff, type RunResult, run } from './run'

const NOTHING_RAN = 'Nothing ran. Fix that line and send the task again; a prompt of just `via-help` lists every option.'

type StepHook = StreamHook<'turn.step'>
type Engine = Parameters<StepHook>[0]
type Step = Parameters<StepHook>[1]

export async function adapterOf(world: World, $: Engine, agentId: string): Promise<Adapter | undefined> {
  if (world.others.has(agentId)) return undefined
  const record = await recordOf(world, $, agentId)
  const known = record ? world.adapters.get(record.harness) : undefined
  if (known) return known
  const agent = (await $.agent.list()).find((a) => a.id === agentId)
  const raced = world.records.get(agentId)
  const racedAdapter = raced && world.adapters.get(raced.harness)
  if (racedAdapter) return racedAdapter
  if (agent === undefined) return undefined
  const [plugin, name = ''] = agent.type.split(':')
  const adapter = plugin === $.plugin.name ? world.adapters.get(name) : undefined
  if (adapter)
    world.records.set(agentId, { harness: adapter.name, handback: false, mode: strictest(world.starting) ?? 'default', rebuilt: true })
  else world.others.add(agentId)
  return adapter
}

async function handbackOf($: Engine, agentId: string, record: AgentRecord): Promise<boolean> {
  return record.handback || (await handbackAsked($, agentId))
}

type Turned = { w: World; e: Step; agentId: string; adapter: Adapter; record: AgentRecord }

async function* replay(turned: Turned, $: Engine, force = false): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  const { w, e, agentId, adapter, record } = turned
  const said = record.report || cutOff(adapter.name)
  if (!record.handedBack && (force || (await handbackOf($, agentId, record).catch(() => record.handback)))) {
    await updateRecord(w, $, agentId, { handedBack: true })
    return yield* deliver(adapter.name, { e, block: 0, report: said, usage: null })
  }
  return yield* respond(e, textChunks(said), said)
}

async function* nestedStep(turned: Turned, $: Engine, signal: AbortSignal): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  const { w, e, agentId, adapter, record } = turned
  let job = w.jobs.get(agentId)
  if (job === undefined) {
    if (record.report !== undefined) return yield* replay(turned, $)
    const handback = await handbackOf($, agentId, record)
    job = startJob(e.turnId, (signal) =>
      childRun(w, { agentId, name: adapter.name, e, signal, handback, wait: (key) => $.viaChildren.wait({ key }) }),
    )
    w.jobs.set(agentId, job)
  }
  const result = yield* pump(w, { job, e, signal, wait: joining($, agentId, job.turnId), now: nowOf($) })
  const final = jobResult(job)
  if (final?.answer) {
    const handedBack = final.toolUses.some((use) => use.name === HANDBACK_TOOL)
    await updateRecord(w, $, agentId, { report: final.answer, handedBack })
  }
  return result
}

function joining($: Engine, agentId: string, turnId: string): () => Promise<void> {
  return () => $.viaSteps.wait({ agentId, turnId })
}

function nowOf($: Engine): () => Promise<number> {
  return () => Promise.resolve($.clock.now())
}

export async function* turnStep(world: World, $: Engine, event: Step, next: Parameters<StepHook>[2]) {
  const agentId = event.agentId
  if (agentId === undefined) return yield* next(event)
  const adapter = await adapterOf(world, $, agentId)
  const record = world.records.get(agentId)
  if (adapter === undefined || record === undefined) return yield* next(event)
  const turned: Turned = { w: world, e: event, agentId, adapter, record }
  if (record.nested) {
    if (!world.nested.has(agentId)) return yield* replay(turned, $)
    return yield* nestedStep(turned, $, next.signal)
  }
  const turn = world.turns.get(event.turnId)
  if (turn?.wake) return yield* respond(event, textChunks(record.report ?? ''), record.report ?? '')
  const job = world.jobs.get(agentId)
  if (job !== undefined) {
    if (job.turnId === event.turnId) {
      await cancelRefused($, world, agentId)
      return yield* pump(world, { job, e: event, signal: next.signal, wait: joining($, agentId, event.turnId), now: nowOf($) })
    }
    endJob(world, agentId)
  }
  if (turn === undefined) return yield* replay(turned, $)
  if (turn.done) return yield* replay(turned, $, true)
  const started = yield* begin(turned, $, turn)
  if ('answer' in started) return started
  world.jobs.set(agentId, started)
  return yield* pump(world, { job: started, e: event, signal: next.signal, wait: joining($, agentId, event.turnId), now: nowOf($) })
}

async function* finish(turned: Turned, $: Engine, turn: Turn, text: string): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  const { w, e, agentId, adapter, record } = turned
  const handback = await handbackOf($, agentId, record).catch(() => record.handback)
  turn.done = true
  await updateRecord(w, $, agentId, { report: text, handedBack: handback })
  if (handback) return yield* deliver(adapter.name, { e, block: 0, report: text, usage: null })
  return yield* respond(e, textChunks(text), text)
}

async function askedOf(turned: Turned, $: Engine, turn: Turn, defaultModel: string): Promise<PromptSpec | string> {
  const { w, adapter } = turned
  if (defaultModel && !isModel(defaultModel)) {
    return `The via plugin's defaultModel setting ${JSON.stringify(defaultModel)} is not a ${adapter.name} --model pattern.`
  }
  const asked = promptOf(turn.prompt, adapter)
  if (asked.help) return helpOf(adapter, await cachedModels($, adapter, w.defaultModel))
  if (asked.error !== undefined) return `${asked.error}\n\n${NOTHING_RAN}`
  return asked
}

async function mergedChoice(turned: Turned, $: Engine, asked: PromptSpec): Promise<Choice | string> {
  const { w, agentId, adapter, record } = turned
  const effort = effortThinking(adapter, (await $.agent.list()).find((a) => a.id === agentId)?.effort)
  if (effort.refused) return effort.refused
  const refused = moved(record, asked, adapter.name)
  if (refused) return refused
  const merged = mergedOf(record.choice, asked, effort.thinking)
  if (merged.config && ((record.mode === 'plan' && adapter.plan !== 'native') || merged.tools === 'read')) {
    return `A read-only ${adapter.name} run takes no config lines: an option could loosen what read-only enforces. Start a new agent without \`tools: read\`, outside plan mode, to use them.`
  }
  if (differs(merged, record.choice)) await updateRecord(w, $, agentId, { choice: merged })
  return merged
}

function chosenOf(turned: Turned, merged: Choice, defaultModel: string): Choice | string {
  const { adapter, record } = turned
  const withModel: Choice = merged.model ? merged : { ...merged, ...(defaultModel ? { model: defaultModel } : {}) }
  if (record.mode !== 'plan' || adapter.plan === 'native') return withModel
  if (adapter.readOnly === 'none') {
    return `${adapter.name} cannot run in plan mode: it has no read-only mode that via can enforce. Leave plan mode to run it, or ask a harness that can enforce read-only.`
  }
  return { ...withModel, tools: adapter.tools?.[0] ?? 'read,grep,find,ls' }
}

function readied(turned: Turned, $: Engine, host: string | undefined): Promise<{ installed?: string } | string> {
  const { w, adapter } = turned
  const install = adapter.relay?.install
  const latest = w.latest.has(adapter.name)
  return host === undefined || install === undefined
    ? relayReady(w, $, adapter, latest)
    : remoteReady($, w, { host: hostFrom(host), install, latest })
}

async function* begin(turned: Turned, $: Engine, turn: Turn): AsyncGenerator<TurnStepChunk, TurnStepResult | Job> {
  const { w, e, agentId, adapter, record } = turned
  const forgottenText = `This agent was forgotten in another Claude Code session, so its ${adapter.name} session is gone. Start a new agent.`
  if (record.session && !record.forgotten && (await forgottenElsewhere(w, $, agentId))) record.forgotten = true
  if (record.forgotten) return yield* finish(turned, $, turn, forgottenText)
  const defaultModel = adapter.defaultModel ? w.defaultModel : ''
  const asked = await askedOf(turned, $, turn, defaultModel)
  if (typeof asked === 'string') return yield* finish(turned, $, turn, asked)
  const merged = await mergedChoice(turned, $, asked)
  if (typeof merged === 'string') return yield* finish(turned, $, turn, merged)
  const chosen = chosenOf(turned, merged, defaultModel)
  if (typeof chosen === 'string') return yield* finish(turned, $, turn, chosen)
  const unsafe = await unsafeRefusal(adapter, $, chosen)
  if (unsafe !== undefined) return yield* finish(turned, $, turn, unsafe)
  const guard = chosen.tools === 'read' ? await readOnlyGuard($, adapter) : undefined
  if (typeof guard === 'string') {
    return yield* finish(turned, $, turn, `${adapter.name} cannot run read-only here: ${guard}. ${ANYWAY}`)
  }
  const ready = await readied(turned, $, chosen.host)
  if (typeof ready === 'string') return yield* finish(turned, $, turn, ready)
  await updateRecord(w, $, agentId, { report: '', handedBack: false })
  if (record.forgotten) return yield* finish(turned, $, turn, forgottenText)
  const mode = record.mode as Mode
  return startJob(e.turnId, (signal) =>
    drive(w, $, { adapter, e, turn, agentId, record, prompt: asked.prompt, chosen, mode, installed: ready.installed, guard, signal }),
  )
}

type Drive = {
  adapter: Adapter
  e: { turnId: string; index: number }
  turn: Turn
  agentId: string
  record: AgentRecord
  prompt: string
  chosen: Choice
  mode: Mode
  installed: string | undefined
  guard: Readonly<Record<string, string>> | undefined
  signal: AbortSignal
}

async function holdUntil(world: World, $: EngineInterface, agentId: string): Promise<void> {
  const now = await Promise.resolve()
    .then(() => $.clock.now())
    .catch(() => undefined)
  if (now !== undefined) await updateRecord(world, $, agentId, { runningUntil: now + (world.timeoutMinutes + 1) * 60_000 })
}

async function* drive(world: World, $: EngineInterface, drive: Drive): AsyncGenerator<TurnStepChunk | Mark, TurnStepResult> {
  await holdUntil(world, $, drive.agentId)
  try {
    return yield* driveRun(world, $, drive)
  } finally {
    const job = world.jobs.get(drive.agentId)
    if (job === undefined || job.abort.signal === drive.signal)
      await updateRecord(world, $, drive.agentId, { runningUntil: undefined }).catch(() => undefined)
  }
}

async function* driveRun(world: World, $: EngineInterface, drive: Drive): AsyncGenerator<TurnStepChunk | Mark, TurnStepResult> {
  const { adapter, e, turn, agentId, record, chosen, mode, installed, guard, signal } = drive
  let prompt = drive.prompt
  let block = 0
  let result: RunResult
  const models = chosen.model ? await cachedModels($, adapter, world.defaultModel) : []
  for (;;) {
    const session = record.session
    const inbox = adapter.steer ? await openInbox($, adapter.name, agentId, world.inboxes) : undefined
    result = yield* run(world, adapter, $, {
      agentId,
      choice: chosen,
      prompt,
      signal,
      inbox,
      session,
      mode,
      installed,
      models,
      block,
      guard,
      used: (usage) => {
        turn.used = added(turn.used, usage)
      },
      save: async (id) => {
        if (id !== session) await updateRecord(world, $, agentId, { session: id })
      },
    })
    if (result.next === undefined) break
    if (signal.aborted) return yield* respond(e, [{ kind: 'stop', stopReason: 'end_turn', usage: null }], '')
    prompt = result.next
    block = result.block
    await holdUntil(world, $, agentId)
  }
  if (result.aborted) return yield* respond(e, [{ kind: 'stop', stopReason: 'end_turn', usage: null }], '')
  const handback = await handbackOf($, agentId, record).catch(() => record.handback)
  turn.done = true
  await updateRecord(world, $, agentId, { report: result.signed, handedBack: handback })
  if (handback) return yield* deliver(adapter.name, { e, block: result.block, report: result.signed, usage: result.usage })
  return yield* respond(e, [{ kind: 'stop', stopReason: 'end_turn', usage: result.usage }], result.signed)
}
