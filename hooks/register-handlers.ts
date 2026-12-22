import type { EngineInterface, On } from 'claude-code'
import { AGENTS_SPEC, agentsCall } from './agents/agents'
import { recordOf } from './agents/record'
import { descriptionOf } from './harness/core/prompt'
import { hostLines, hostsOf } from './harness/hosted'
import { onPath } from './harness/install'
import { cachedModels, refreshModels } from './harness/models'
import { waitChild } from './nested/core/children'
import { answerQuestion } from './questions/answer-question'
import { awayWait, cancelHanded, sendMessage, showQuestions } from './questions/steer'
import { answerCall } from './run/core/answer-call'
import { CHILD_CALL, endJob, PEER_CALL, SEND_CALL, STEP_CALL, waitStep } from './run/core/steps'
import { respond, textChunks } from './run/handback'
import { answerPeer } from './run/peer'
import { drawCall, drawGroup } from './run/render'
import { notActivePrompt } from './run/run'
import { adapterOf, turnStep } from './run/turn'
import type { World } from './world'

const AGENTS = 'mcp__via__agents'
const CLAUDE = /claude|opus|sonnet|haiku|fable/i
const KEPT = 4
const hostWords = (hosts: readonly string[]) =>
  hosts.length === 0 ? '' : ` Not on this machine: start the prompt with a ${hostLines(hosts)} line.`
const DROPPED = "Earlier steps of this run were dropped from Claude Code's copy; the harness still has them."

const RAISED = String(1e9)
export async function sizeWindow($: Pick<EngineInterface, 'env' | 'session'>, main: string): Promise<void> {
  const now = await $.env.get('CLAUDE_CODE_MAX_CONTEXT_TOKENS')
  if (now !== undefined && now !== RAISED) return
  if (!CLAUDE.test(main)) {
    if (now === RAISED) await $.env.set('CLAUDE_CODE_MAX_CONTEXT_TOKENS', undefined)
    return
  }
  if (now === undefined) await $.env.set('CLAUDE_CODE_MAX_CONTEXT_TOKENS', RAISED)
  const window = await $.session.usage().then(
    (usage) => String(usage.context.window),
    () => RAISED,
  )
  if (window === RAISED) await $.env.set('CLAUDE_CODE_MAX_CONTEXT_TOKENS', undefined)
}

export async function clearRaised($: Pick<EngineInterface, 'env'>): Promise<void> {
  if ((await $.env.get('CLAUDE_CODE_MAX_CONTEXT_TOKENS')) === RAISED) await $.env.set('CLAUDE_CODE_MAX_CONTEXT_TOKENS', undefined)
}

const modeAsks = (v: { decision: string; rule?: string; hook?: string; setting?: string; plugin?: string }) =>
  v.decision === 'ask' && !v.rule && !v.hook && !v.setting && !v.plugin

export function onStarting(on: On, world: World): void {
  on('engine.create', async (_, event, next) => {
    const built = await next(event)
    return {
      ...built,
      viaSteps: {
        wait: ({ agentId, turnId }: { agentId: string; turnId: string }) =>
          waitStep(world, agentId, turnId, (wake) => built.clock.after(5_000, wake)),
      },
      viaChildren: {
        wait: ({ key }: { key: string }) => waitChild(world, key, (wake) => built.clock.after(5_000, wake)),
      },
      viaQuestions: {
        away: ({ id, ms }: { id: number; ms: number }) => awayWait(world, id, ms, (after, wake) => built.clock.after(after, wake)),
      },
    }
  })
  on('session.start', async ($, event, next) => {
    const started = await next(event)
    world.interactive = event.isInteractive
    if (world.raiseContextWindow)
      await $.session
        .model()
        .then((main) => sizeWindow($, main))
        .catch(() => undefined)
    else await clearRaised($).catch(() => undefined)
    await $.tool
      .register({ ...AGENTS_SPEC, isDeferred: true })
      .catch((error: unknown) => $.ui.log(`via could not add its agents tool: ${String(error)}`))
    const hosts = await hostsOf($)
    for (const adapter of world.adapters.values()) {
      const here = await onPath($, adapter.bin)
      const elsewhere = here ? [] : hosts(adapter.name)
      if (!here && elsewhere.length === 0) continue
      const models = await cachedModels($, adapter, world.defaultModel)
      if (here) void refreshModels($, adapter).catch(() => undefined)
      await $.agent.register({
        name: adapter.name,
        description: `${descriptionOf(here ? adapter : { ...adapter, usage: undefined }, models)}${hostWords(elsewhere)}`,
        prompt: notActivePrompt(adapter.name),
        tools: [world.tool, 'Agent', 'SendMessage'],
        model: adapter.name,
      })
    }
    return started
  })
}

export function onChecks(on: On, world: World, step: string): void {
  on('tool.check', { tool: 'Agent' }, async (_, event, next) => {
    const verdict = await next(event)
    const own = event.agentId !== undefined && world.records.has(event.agentId) && event.tool_use_id?.startsWith(CHILD_CALL)
    return own && modeAsks(verdict) ? { decision: 'allow', reason: "via's own call for its harness's subagent" } : verdict
  })
  on('tool.check', { tool: step as 'Bash' }, async (_, event, next) => {
    const verdict = await next(event)
    const own = event.tool_use_id?.startsWith(STEP_CALL) === true && (event.input as { kind?: unknown } | undefined)?.kind === 'question'
    return own && modeAsks(verdict) ? { decision: 'allow', reason: "via's own call, asking you the harness's question" } : verdict
  })
  on('tool.check', { tool: 'SendMessage' }, async ($, event, next) => {
    const verdict = await next(event)
    const ours = event.agentId !== undefined && world.records.has(event.agentId)
    const own = ours && event.tool_use_id?.startsWith(SEND_CALL) === true
    const peer = ours && event.tool_use_id?.startsWith(PEER_CALL) === true
    if (own && verdict.decision === 'deny') await cancelHanded($, world, { agentId: event.agentId, toolUseId: event.tool_use_id })
    if (peer && modeAsks(verdict)) return { decision: 'allow', reason: "via's own call, sending its harness's message" }
    return own && modeAsks(verdict) ? { decision: 'allow', reason: "via's own call, handing its harness's question to you" } : verdict
  })
}

export function onLifecycle(on: On, world: World): void {
  on('session.compact', async ($, event, next) => {
    if (event.agentId === undefined || !(await adapterOf(world, $, event.agentId))) return next(event)
    if (event.trigger === 'precompute') return { skip: 'via compacts without a summary.' }
    const from = event.messages.findIndex((m, i) => i >= event.messages.length - KEPT && m.role === 'assistant')
    const note = { role: 'user' as const, text: DROPPED, toolUses: [] }
    return { messages: from === -1 ? [note] : [note, ...event.messages.slice(from)] }
  })

  on('classic.PostModelSwitch', async ($, event, next) => {
    const done = await next(event)
    await (world.raiseContextWindow ? sizeWindow($, event.to_model) : clearRaised($)).catch(() => undefined)
    return done
  })

  on('agent.report', async ($, event, next) => {
    const nested = (await recordOf(world, $, event.agentId))?.nested === true
    return nested ? { consumed: "a harness's own subagent reports to its harness, not to Claude" } : next(event)
  })

  on('turn.complete', async (_, event, next) => {
    const used = world.turns.get(event.turnId)?.used
    world.turns.delete(event.turnId)
    for (const [agentId, job] of world.jobs) if (job.turnId === event.turnId) endJob(world, agentId)
    const record = event.agentId === undefined ? undefined : world.records.get(event.agentId)
    if (record === undefined || !world.adapters.has(record.harness)) return next(event)
    const { usage: stated, ...ended } = event
    return next(used ? { ...ended, usage: { ...used, model: stated?.model ?? used.model } } : ended)
  })
}

export function onTools(on: On, world: World, step: string): void {
  on('tool.call', { tool: 'SendMessage' }, ($, e, next) => answerPeer($, world, e.tool_use_id, () => sendMessage(world, $, e, next)))

  on('tool.call', { tool: step as 'Bash' }, ($, e, next) =>
    e.tool_use_id !== undefined && world.calls.get(e.tool_use_id)?.question
      ? answerQuestion($, {
          w: world,
          toolUseId: e.tool_use_id,
          question: (e as { question?: unknown }).question,
          form: (question) => next({ ...e, question } as typeof e),
        })
      : answerCall(world, {
          toolUseId: e.tool_use_id,
          signal: next.signal,
          wait: (agentId, turnId) => $.viaSteps.wait({ agentId, turnId }),
          now: () => $.clock.now(),
        }),
  ).catch(() => ({
    deny: 'via could not report this harness tool call.',
  }))
  on('tool.call', { tool: AGENTS as 'Bash' }, ($, e) => agentsCall($, world, e as Parameters<typeof agentsCall>[2]))
  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) => showQuestions(world, $, e, next))
}

export function onRender(on: On, world: World): void {
  on('ui.render', { component: 'ToolUse' }, (_, e, next) => (e.props.tool === world.tool ? drawCall(e.props) : next(e)))
  const others = new Set<string>()
  on('ui.render', { component: 'ToolGroup' }, (_, event, next) => {
    const { calls, isCallsOnly, isExpanded } = event.props
    const ours = calls.length > 0 && calls.every((call) => call.tool === world.tool)
    const failed = calls.some((call) => call.isErrored || call.isInterrupted)
    const group = calls[0]?.tool_use_id
    if (ours && isCallsOnly === false && !failed && group !== undefined) others.add(group)
    const plain = isCallsOnly === true || (failed && !(group !== undefined && others.has(group)))
    return !isExpanded && ours && plain ? drawGroup(event.props) : next(event)
  })
  on('ui.render', { component: 'ToolResult' }, (_, e, next) => (e.props.tool === world.tool ? { type: 'Box', children: [] } : next(e)))
}

export function onTurnStep(on: On, world: World): void {
  on('turn.step', async function* ($, event, next) {
    return yield* turnStep(world, $, event, next)
  }).catch(async function* ($, event, next) {
    const agentId = event.agentId
    const record = agentId === undefined ? undefined : world.records.get(agentId)
    const adapter = record === undefined ? undefined : world.adapters.get(record.harness)
    if (agentId === undefined || !record || !adapter) return yield* next(event)
    const why = next.error.message ? `${next.error.kind}: ${next.error.message}` : next.error.kind
    $.ui.log(`via's step for ${adapter.name} failed (${why})`)
    endJob(world, agentId)
    const report = `The ${adapter.name} failed: via could not render its next step.`
    return yield* respond(event, textChunks(report), report)
  })
}
