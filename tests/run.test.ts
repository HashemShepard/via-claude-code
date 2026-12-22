import type { AgentInfo, TurnStepChunk, TurnStepResult } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { pi } from '../hooks/harness/adapters/pi'
import { answerCall } from '../hooks/run/core/answer-call'
import { CHILD_CALL, PEER_CALL, pump, startJob, waitStep } from '../hooks/run/core/steps'
import { turnStep } from '../hooks/run/turn'
import type { World } from '../hooks/world'
import { child, heldProcess } from './child'
import {
  agentInfo,
  agentStore,
  arrange,
  bottom,
  DATA,
  ENV,
  expectPiSpawn,
  hang,
  lines,
  NODE,
  node,
  pinned,
  pluginData,
  ROOT,
  run,
  runTurn,
  type Spawn,
  STEP,
  split,
  type TestOn,
  testWorld,
} from './helpers'

const say = (messageId: string, text: string) => ({
  sessionId: 'pi-a1',
  update: { content: { type: 'text', text }, messageId, sessionUpdate: 'agent_message_chunk' },
})
const used = (amount: number) => ({ sessionId: 'pi-a1', update: { sessionUpdate: 'usage_update', used: amount, size: 200_000 } })
const stopped = (stopReason: string, usage: Record<string, number>, error?: string) => ({
  sessionId: 'pi-a1',
  update: { sessionUpdate: 'state_update', state: 'idle', stopReason, ...(error ? { error: { message: error } } : {}), usage },
})

test('a pi run past the default 30 minutes is stopped with its partial answer, unsigned', async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const pending = runTurn($)
  await clock.settle()
  await clock.advance(30 * 60 * 1000)
  const { chunks, result } = await pending
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.input).toBe('go')
  expect(result.answer).toContain('half an answer')
  expect(result.answer).toContain('pi ran past 30 minutes and was stopped.')
  expect(result.answer).not.toContain('answered by pi')
  expect(result.usage).toEqual({
    model: 'openrouter/kimi',
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  })
  expect(chunks.some((chunk) => chunk.kind === 'text' && chunk.text.includes('pi ran past 30 minutes and was stopped.'))).toBe(true)
})

test('a timeoutMinutes setting stops a silent pi at its own limit', { options: { timeoutMinutes: 5 } }, async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  hang(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  let finished = false
  const pending = runTurn($).then((outcome) => {
    finished = true
    return outcome
  })
  await clock.settle()
  await clock.advance(4 * 60 * 1000)
  expect(finished).toBe(false)
  expect(spawns).toHaveLength(1)
  await clock.advance(60 * 1000)
  const { result } = await pending
  expect(result.answer).toContain('half an answer')
  expect(result.answer).toContain('pi ran past 5 minutes and was stopped.')
  expect(result.answer).not.toContain('answered by pi')
})

test('a pi that finishes before the limit is unaffected', { options: { timeoutMinutes: 1 } }, async ($, on) => {
  const clock = mock.clock(on)
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  await clock.advance(60 * 60 * 1000)
  expect(result.answer.endsWith('all done\n\n— answered by pi, openrouter/kimi')).toBe(true)
  expect(result.answer).not.toContain('pi ran past')
})

test('a pi agent streams the relay lines, names its model and reports usage even when pieces split lines', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-model: openrouter/kimi\nlist files' })
  const { chunks, result } = await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi' })
  expect(spawns[0]?.input).toBe('list files')
  expect(result.answer.endsWith('all done\n\n— answered by pi, openrouter/kimi')).toBe(true)
  expect(chunks.at(-1)).toEqual({
    kind: 'stop',
    stopReason: 'end_turn',
    usage: { model: 'openrouter/kimi', input_tokens: 3, output_tokens: 4, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  })
})

test(
  'a defaultModel setting supplies the model when the prompt has no pi-model line',
  { options: { defaultModel: 'openrouter/kimi' } },
  async ($, on) => {
    const spawns: Spawn[] = []
    arrange(on, spawns, split(lines))
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    await run($)
    expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi' })
    expect(spawns[0]?.input).toBe('go')
  },
)

test('a pi-model line overrides the defaultModel setting', { options: { defaultModel: 'openrouter/kimi' } }, async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-model: other/x\ngo' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'other/x' })
  expect(spawns[0]?.input).toBe('go')
})

test('an empty defaultModel setting passes no model', { options: { defaultModel: '' } }, async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.input).toBe('go')
})

test('an invalid defaultModel setting answers without spawning pi', { options: { defaultModel: 'a b' } }, async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toBe('The via plugin\'s defaultModel setting "a b" is not a pi --model pattern.')
})

test('a choice stored before a reload still applies to a follow-up', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines), 0, [], undefined, NODE.stdout, 'high')

  store.seed('a1', { harness: 'pi', choice: { model: 'openrouter/kimi', tools: 'read' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi', tools: 'read', thinking: 'high' })
  expect(spawns[0]?.input).toBe('go')
})

test('a continued turn, which carries no text, never replays the spawn prompt', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await $.agent.spawn({
    tool_use_id: 'toolu_pi_spawn',
    subagentType: 'via:pi',
    prompt: 'from the spawn',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: '' })
  const { result } = await run($)
  expect(spawns).toHaveLength(0)
  expect(result.answer).toContain('Send the task again')
})

test('a spawn teaches the harness before agent.list catches up', async ($, on) => {
  const spawns: Spawn[] = []
  mock.env(on, { TMPDIR: '/tmp', HOME: '/home/u' })
  on('agent.list', () => ({ value: [] }))
  node(on)
  on('fs.write', () => ({ value: undefined }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    yield* split(lines)
    return { value: { code: 0, signal: null } }
  })
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await $.agent.spawn({
    tool_use_id: 'toolu_pi_spawn',
    subagentType: 'via:pi',
    prompt: 'from the spawn',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'from the spawn' })
  const { result } = await run($)
  expect(spawns[0]?.input).toBe('from the spawn')
  expect(result.answer.endsWith('— answered by pi, openrouter/kimi')).toBe(true)
})

test('a task that names SubagentHandback, in a session that asked for no hand-back, is answered as text', async ($, on) => {
  const task = 'Reply with the word SubagentHandback'
  arrange(on, [], split(lines), 0, [{ role: 'user', text: task, toolUses: [] }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: task })
  const { result } = await run($)
  expect(result.stopReason).toBe('end_turn')
  expect(result.toolUses).toEqual([])
})

async function spawnPi(
  $: Parameters<typeof run>[0],
  permissionMode: string,
  fork = false,
  agent: { isTeammate?: true; workflow?: { runId: string; agentIndex: number } } = {},
) {
  await $.agent.spawn({
    tool_use_id: 'toolu_pi_spawn',
    subagentType: 'via:pi',
    prompt: 'go',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    permissionMode,
    background: true,
    fork,
    ...agent,
  })
}

test('an auto-mode spawned agent hands back on its first step even without a session reminder', async ($, on) => {
  const store = arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await spawnPi($, 'auto')
  expect(store.record('a1')).toMatchObject({ harness: 'pi', handback: true, mode: 'auto' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.stopReason).toBe('tool_use')
  expect(result.toolUses[0]?.name).toBe('SubagentHandback')
})

test('an auto-mode agent hands back what via says before running it, once', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await spawnPi($, 'auto')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: two words\ngo' })
  const { result } = await run($)
  expect(result.answer).toContain('Invalid pi prompt line "model: two words"')
  expect(result.toolUses).toEqual([{ name: 'SubagentHandback', input: { message: result.answer } }])
  const again = await run($)
  expect(again.result.answer).toBe(result.answer)
  expect(again.result.toolUses).toEqual([])
  expect(spawns).toEqual([])
})

test('a default-mode spawned agent answers in plain text', async ($, on) => {
  arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await spawnPi($, 'default')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.stopReason).toBe('end_turn')
  expect(result.toolUses).toEqual([])
  expect(result.answer.endsWith('— answered by pi, openrouter/kimi')).toBe(true)
})

test('a fork in auto mode answers in plain text', async ($, on) => {
  arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await spawnPi($, 'auto', true)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.stopReason).toBe('end_turn')
  expect(result.toolUses).toEqual([])
  expect(result.answer.endsWith('— answered by pi, openrouter/kimi')).toBe(true)
})

test('a fresh world hands back from the persisted decision alone', async ($, on) => {
  const store = arrange(on, [], split(lines))

  store.seed('a1', { harness: 'pi', handback: true })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.stopReason).toBe('tool_use')
  expect(result.toolUses[0]?.name).toBe('SubagentHandback')
})

test('a step that never saw turn.start answers with the last signed report, not the stub', async ($, on) => {
  arrange(on, [], split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const first = await run($)
  const again = await run($, { ...STEP, turnId: 't2' })
  expect(again.result.answer).toBe(first.result.answer)
  expect(again.result.answer).not.toContain('did not run this task')
})

test('a step with no turn after a handback repeats the report as text, never a second handback', async ($, on) => {
  arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await spawnPi($, 'auto')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const first = await run($)
  expect(first.result.toolUses[0]?.name).toBe('SubagentHandback')
  const again = await run($, { ...STEP, turnId: 't2' })
  expect(again.result.toolUses).toEqual([])
  expect(again.result.answer).toBe(first.result.answer)
})

test('a step with no turn hands back a saved report that was never delivered', async ($, on) => {
  const store = arrange(on, [], split(lines))

  store.seed('a1', { harness: 'pi', handback: true, report: 'the report', handedBack: false })
  const first = await run($, { ...STEP, turnId: 't2' })
  expect(first.result.toolUses[0]).toEqual({ name: 'SubagentHandback', input: { message: 'the report' } })
  expect(store.record('a1')?.handedBack).toBe(true)
  const again = await run($, { ...STEP, turnId: 't3' })
  expect(again.result.answer).toBe('the report')
  expect(again.result.toolUses).toEqual([])
})

test('a step with no turn and no saved report says the run was cut off, not that via is missing', async ($, on) => {
  arrange(on, [], split(lines))
  const { result } = await run($, { ...STEP, turnId: 't3' })
  expect(result.answer).toContain('pi run was cut off before it answered')
  expect(result.answer).not.toContain('did not run this task')
})

test('a spawn keeps its harness in the store, and parallel spawns keep each other', async ($, on) => {
  const store = agentStore(on)
  on('agent.spawn', (_, e) => ({ model: 'haiku', agentId: e.prompt === 'two' ? 'a2' : 'a1' }))
  const spawn = (prompt: string) =>
    $.agent.spawn({
      tool_use_id: `toolu_${prompt}`,
      subagentType: 'via:pi',
      prompt,
      description: 'd',
      provider: { plugin: 'engine', tier: 'core' },
      parentModel: 'haiku',
      background: true,
      fork: false,
    })
  await Promise.all([spawn('one'), spawn('two')])
  expect(store.record('a1')).toMatchObject({ harness: 'pi', handback: false })
  expect(store.record('a2')).toMatchObject({ harness: 'pi', handback: false })
  expect(store.held.has('agent-ids')).toBe(false)
})

test("a step from an agent the old process spawned is still via's, not passed to Claude", async ($, on) => {
  mock.env(on, ENV)
  node(on)
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'x', type: 'general-purpose' })] }))
  agentStore(on, { a1: { harness: 'pi', handback: true } })
  on('session.messages', () => ({ value: [] }))
  let passed = false
  // biome-ignore lint/correctness/useYield: a streaming hook must be an async generator, even one that answers at once
  on('turn.step', async function* (_, e) {
    passed = true
    return { turnId: e.turnId, index: e.index, answer: 'from Claude', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  const { result } = await run($)
  expect(passed).toBe(false)
  expect(result.toolUses[0]?.name).toBe('SubagentHandback')
  expect(JSON.stringify(result.toolUses[0]?.input)).toContain('pi run was cut off before it answered')
  const after = await run($, { ...STEP, index: 1 })
  expect(after.result.toolUses).toEqual([])
  expect(after.result.answer).toContain('pi run was cut off before it answered')
})

async function drain(stream: AsyncGenerator<TurnStepChunk, TurnStepResult>): Promise<{ chunks: TurnStepChunk[]; result: TurnStepResult }> {
  const chunks: TurnStepChunk[] = []
  for (;;) {
    const next = await stream.next()
    if (next.done) return { chunks, result: next.value }
    chunks.push(next.value)
  }
}

function fakeWorld(): World {
  const world = testWorld({
    adapters: new Map([['pi', pi]]),
    records: new Map([['a1', { harness: 'pi', handback: false, mode: 'default' }]]),
  })
  return world
}

test('an aborted follow-up leaves no report for a step with no turn to repeat', async () => {
  const world = fakeWorld()
  const state = new Map<string, unknown>()
  const stop = new AbortController()
  let started!: () => void
  const spawned = new Promise<void>((resolve) => {
    started = resolve
  })
  let runs = 0
  const $ = {
    env: { get: async (name: string) => (name === 'HOME' ? ENV.HOME : undefined) },
    fs: {
      write: async () => undefined,
      read: async () => JSON.stringify({ packages: { 'node_modules/pi-acp': { version: '0.0.36' } } }),
      stat: async () => ({ kind: 'file', size: 1, mtimeMs: 0, isLink: false }),
    },
    clock: { after: () => ({ cancel: () => {} }) },
    viaSteps: {
      wait: ({ agentId, turnId }: { agentId: string; turnId: string }) => waitStep(world, agentId, turnId, () => ({ cancel: () => {} })),
    },
    process: {
      hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: DATA }),
      run: async () => NODE,
      ...heldProcess(async function* () {
        runs += 1
        if (runs === 1) {
          yield { stream: 'stdout' as const, text: lines }
          return
        }
        started()
        await new Promise<void>((resolve) => {
          if (stop.signal.aborted) resolve()
          else stop.signal.addEventListener('abort', () => resolve(), { once: true })
        })
      }),
    },
    plugin: { root: '/' },
    agent: { list: async () => [agentInfo({ id: 'a1', description: 'x', type: 'via:pi' })] },
    session: { messages: async () => [] },
    store: { get: async () => undefined, set: async () => {}, keys: async () => [] },
    state: {
      get: async (ref: { key: string; id: string }) => ({ value: state.get(`${ref.key}:${ref.id}`), version: 1 }),
      set: async (ref: { key: string; id: string }, value: unknown) => {
        state.set(`${ref.key}:${ref.id}`, value)
        return { value: true, version: 1 }
      },
    },
  } as unknown as Parameters<typeof turnStep>[1]
  const next = { signal: stop.signal } as Parameters<typeof turnStep>[3]
  const e = { ...STEP, agentId: 'a1' }

  world.turns.set('t1', { prompt: 'go' })
  const first = await drain(turnStep(world, $, { ...e, turnId: 't1' }, next))
  expect(first.result.answer).toContain('all done')
  expect(world.records.get('a1')?.report).toBe(first.result.answer)

  world.turns.set('t2', { prompt: 'go' })
  const pending = drain(turnStep(world, $, { ...e, turnId: 't2' }, next))
  await spawned
  stop.abort()
  const second = await pending
  expect(second.result.answer).toBe('')
  expect(world.records.get('a1')?.report).toBe('')

  const third = await drain(turnStep(world, $, { ...e, turnId: 't3' }, next))
  expect(third.result.answer).toContain('was cut off before it answered')
  expect(third.result.answer).not.toContain('all done')
})

test("a second turn's run clears the first turn's report before spawning", async ($, on) => {
  const order: string[] = []
  const store = bottom(on)
  on('session.messages', () => ({ value: [] }))
  child(on, async function* () {
    order.push(`spawn with report=${store.record('a1')?.report ?? 'none'}`)
    yield* split(lines)
    return { value: { code: 0, signal: null } }
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  expect(store.record('a1')?.report).toContain('all done')
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'go' })
  await run($, { ...STEP, turnId: 't2' })
  expect(order).toEqual(['spawn with report=', 'spawn with report='])
})

test('an auto-mode teammate answers in plain text', async ($, on) => {
  arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await spawnPi($, 'auto', false, { isTeammate: true })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.stopReason).toBe('end_turn')
  expect(result.toolUses).toEqual([])
})

test('an auto-mode workflow agent answers in plain text', async ($, on) => {
  arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'a1' }))
  await spawnPi($, 'auto', false, { workflow: { runId: 'wf_1', agentIndex: 0 } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.stopReason).toBe('end_turn')
  expect(result.toolUses).toEqual([])
})

test('a pi that is missing answers in text, never as a Claude model', async ($, on) => {
  mock.clock(on)
  bottom(on)
  on('session.messages', () => ({ value: [] }))
  on('process.open', () => {
    throw new Error('spawn pi ENOENT')
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.answer).toContain('pi could not run')
})

test('a model call pi reports as failed is named in the answer', async ($, on) => {
  const failed = [
    { relay: 'session', sessionId: 'pi-a1' },
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    stopped('error', { outputTokens: 0 }, '402: more credits needed'),
  ]
  arrange(on, [], [{ stream: 'stdout', text: `${failed.map((e) => JSON.stringify(e)).join('\n')}\n` }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.answer).toContain("pi's model call failed: 402: more credits needed")
})

test('a retry that recovers does not read as a failed model call', async ($, on) => {
  const recovered = [
    { relay: 'session', sessionId: 'pi-a1' },
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    stopped('error', { outputTokens: 0 }, '429 retry'),
    { relay: 'steered' },
    say('msg_2', 'recovered'),
    used(3),
    stopped('end_turn', { outputTokens: 4 }),
  ]
  arrange(on, [], [{ stream: 'stdout', text: `${recovered.map((e) => JSON.stringify(e)).join('\n')}\n` }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.answer).toContain('recovered')
  expect(result.answer).not.toContain('model call failed')
})

test('a pi that exits non-zero reports its stderr', async ($, on) => {
  arrange(on, [], [{ stream: 'stderr', text: '\u001b[31mno key\u001b[0m' }], 1)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.answer).toContain('pi exited with 1.\nno key')
})

test('only the last assistant message is the answer', async ($, on) => {
  const two = [
    { relay: 'session', sessionId: 'pi-a1' },
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    say('msg_1', 'first'),
    used(1),
    { relay: 'model', name: 'openrouter/kimi-2' },
    say('msg_2', 'second'),
    used(2),
    stopped('end_turn', { outputTokens: 2 }),
  ]
  arrange(on, [], [{ stream: 'stdout', text: `${two.map((e) => JSON.stringify(e)).join('\n')}\n` }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { chunks, result } = await run($)
  expect(result.answer).toBe('second\n\n— answered by pi, openrouter/kimi-2')
  expect(result.answer).not.toContain('first')
  const blocks = chunks.filter((c) => c.kind === 'text').map((c) => c.index)
  expect(new Set(blocks).size).toBe(2)
  expect(result.usage).toEqual({
    model: 'openrouter/kimi-2',
    input_tokens: 2,
    output_tokens: 2,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  })
})

test('an answer finished before a message was read is in the last text block, which is all Claude Code hands on', async ($, on) => {
  const both = [
    { relay: 'session', sessionId: 'pi-a1' },
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    say('msg_1', 'FIND'),
    { relay: 'steered' },
    say('msg_1', 'INGS'),
    used(1),
    say('msg_1', 'FOUR'),
    used(2),
    stopped('end_turn', { outputTokens: 2 }),
  ]
  arrange(on, [], [{ stream: 'stdout', text: `${both.map((e) => JSON.stringify(e)).join('\n')}\n` }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { chunks, result } = await run($)
  const whole = 'FOUR\n\nWritten before your last message:\n\nFINDINGS\n\n— answered by pi, openrouter/kimi'
  const texts = chunks.filter((c) => c.kind === 'text')
  const last = texts.filter((c) => c.index === texts.at(-1)?.index)
  expect(last.map((c) => c.text).join('')).toBe(whole)
  expect(result.answer).toBe(whole)
})

test('two usage events report only the last model call', async ($, on) => {
  const two = [
    { relay: 'session', sessionId: 'pi-a1' },
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    say('msg_1', 'first'),
    used(10),
    stopped('end_turn', { outputTokens: 20 }),
    { relay: 'steered' },
    say('msg_2', 'second'),
    used(1),
    stopped('end_turn', { outputTokens: 2 }),
  ]
  arrange(on, [], [{ stream: 'stdout', text: `${two.map((e) => JSON.stringify(e)).join('\n')}\n` }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.usage).toEqual({
    model: 'openrouter/kimi',
    input_tokens: 1,
    output_tokens: 2,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  })
})

test("a choice line is kept in the agent's record", async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))

  store.seed('a1', { harness: 'pi' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: openrouter/kimi\ngo' })
  await run($)
  expect(store.record('a1')?.choice).toEqual({ model: 'openrouter/kimi' })
})

test('a model line never signs for pi: a stream that names no model says so', async ($, on) => {
  const spawns: Spawn[] = []
  const unnamed = [
    { relay: 'session', sessionId: 'pi-a1' },
    { relay: 'steered' },
    say('msg_1', 'all done'),
    used(3),
    stopped('end_turn', { outputTokens: 4 }),
  ]
  arrange(on, spawns, [{ stream: 'stdout', text: `${unnamed.map((e) => JSON.stringify(e)).join('\n')}\n` }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: openrouter/*kimi*\ngo' })
  const { result } = await run($)
  expect(result.answer).toBe('all done\n\n— answered by pi, model not reported')
  expect(result.answer).not.toContain('kimi')
  expect(result.usage).toBeNull()
})

test('an agent that is not a via agent is looked up once, not on every step', async ($, on) => {
  let lists = 0
  on('agent.list', () => {
    lists += 1
    return { value: [agentInfo({ id: 'x1', description: 'x', type: 'Explore' })] }
  })
  // biome-ignore lint/correctness/useYield: a streaming hook must be an async generator, even one that answers at once
  on('turn.step', async function* () {
    return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  await run($, { ...STEP, agentId: 'x1' })
  await run($, { ...STEP, agentId: 'x1' })
  expect(lists).toBe(1)
})

test('plan mode runs pi through the wrapper with only its reading tools, so the project .pi extensions are skipped', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))

  store.seed('a1', { harness: 'pi', mode: 'plan' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'look around' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { tools: 'read,grep,find,ls' })
})

test('plan mode overrides a pi tools line that could write, so pi still gets only its reading tools', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))

  store.seed('a1', { harness: 'pi', mode: 'plan' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'tools: bash,edit\nlook around' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { tools: 'read,grep,find,ls' })
  expect(spawns[0]?.env?.VIA_PI_TOOLS).not.toContain('bash,edit')
})

test('an Esc that finds the run parked between steps ends the run, so its harness stops, not only the wait', async () => {
  let cleaned = false
  const gen = (async function* () {
    try {
      yield { kind: 'call-start' as const, id: 'c1', input: { kind: 'execute', title: 'sleep 60' }, usage: null }
      yield { kind: 'call-start' as const, id: 'c2', input: { kind: 'execute', title: 'never' }, usage: null }
    } finally {
      cleaned = true
    }
    return { stopReason: 'end_turn' } as never
  })()
  await gen.next()
  const job = startJob('t1', () => gen)
  const w = {
    tool: 'mcp__plugin_via_step__step',
    jobs: new Map([['a1', job]]),
    calls: new Map([['toolu_1', { agentId: 'a1', id: 'c1' }]]),
    spawns: new Map(),
    handed: new Map(),
    peers: new Map(),
  }
  const esc = new AbortController()
  esc.abort()
  expect(
    await answerCall(w, {
      toolUseId: 'toolu_1',
      signal: esc.signal,
      wait: () => new Promise<void>(() => {}),
      now: () => Promise.resolve(0),
    }),
  ).toEqual({
    result: 'The harness run ended before this call finished.',
  })
  await Promise.resolve()
  expect(cleaned).toBe(true)
  const next = pump(w, {
    job,
    e: { turnId: 't1', index: 1, agentId: 'a1' },
    signal: new AbortController().signal,
    wait: () => new Promise(() => {}),
  })
  let r = await next.next()
  while (!r.done) r = await next.next()
  expect(r.value.stopReason).toBe('end_turn')
})

test('a child-call id via never issued is an ordinary via spawn, whose step runs its harness', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  on('agent.spawn', () => ({ model: 'gpt-6-luna', agentId: 'n1' }))
  await $.agent.spawn({
    tool_use_id: `${CHILD_CALL}t1_1`,
    subagentType: 'via:pi',
    prompt: 'List acp',
    description: 'List acp',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'pi',
    parentAgentId: 'a1',
    background: true,
    fork: false,
  })
  await $.turn.start({ turnId: 't1', agentId: 'n1', text: 'List acp' })
  await run($, { ...STEP, agentId: 'n1' })
  expect(spawns).toHaveLength(1)
})

test("via settles only the mode's ask on its own Agent call: a deny or a rule's ask still stands", async ($, on) => {
  arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'pi', agentId: 'a1' }))
  let verdict: { decision: 'allow' | 'ask' | 'deny'; rule?: string } = { decision: 'ask' }
  on('tool.check', () => verdict)
  await spawnPi($, 'auto')
  const check = (tool_use_id: string, agentId = 'a1') => $.tool.check({ tool: 'Agent', input: {}, tool_use_id, agentId })
  expect((await check(`${CHILD_CALL}t1_1`)).decision).toBe('allow')
  expect((await check('toolu_model_1')).decision).toBe('ask')
  expect((await check(`${CHILD_CALL}t1_1`, 'x1')).decision).toBe('ask')
  verdict = { decision: 'deny' }
  expect((await check(`${CHILD_CALL}t1_1`)).decision).toBe('deny')
  verdict = { decision: 'ask', rule: 'Agent(*)' }
  expect((await check(`${CHILD_CALL}t1_1`)).decision).toBe('ask')
})

test("via settles only the mode's ask on its own peer SendMessage: a deny or a rule's ask still stands", async ($, on) => {
  arrange(on, [], split(lines))
  on('agent.spawn', () => ({ model: 'pi', agentId: 'a1' }))
  let verdict: { decision: 'allow' | 'ask' | 'deny'; rule?: string } = { decision: 'ask' }
  on('tool.check', () => verdict)
  await spawnPi($, 'auto')
  const check = (tool_use_id: string, agentId = 'a1') =>
    $.tool.check({ tool: 'SendMessage', input: { to: 'main', message: 'hi' }, tool_use_id, agentId })
  expect((await check(`${PEER_CALL}t1_1`)).decision).toBe('allow')
  expect((await check('toolu_model_1')).decision).toBe('ask')
  expect((await check(`${PEER_CALL}t1_1`, 'x1')).decision).toBe('ask')
  verdict = { decision: 'deny' }
  expect((await check(`${PEER_CALL}t1_1`)).decision).toBe('deny')
  verdict = { decision: 'ask', rule: 'SendMessage' }
  expect((await check(`${PEER_CALL}t1_1`)).decision).toBe('ask')
})

const relayLines = (events: unknown[]) => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`

test("an answer said before the run's last call is said again in the last step", async ($, on) => {
  const spawns: Spawn[] = []
  const events = [
    { relay: 'session', sessionId: 'pi-a1' },
    { relay: 'model', name: 'openrouter/kimi' },
    { relay: 'steered' },
    say('msg_1', 'I need access to rex.'),
    {
      sessionId: 'pi-a1',
      update: { sessionUpdate: 'tool_call_update', toolCallId: 'c1', title: 'rex whoami', kind: 'execute', status: 'in_progress' },
    },
    {
      sessionId: 'pi-a1',
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'c1',
        title: 'rex whoami',
        kind: 'execute',
        status: 'failed',
        content: [{ type: 'content', content: { type: 'text', text: 'denied' } }],
      },
    },
    used(3),
    stopped('end_turn', { outputTokens: 4 }),
  ]
  arrange(on, spawns, [{ stream: 'stdout', text: relayLines(events) }])
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { chunks, result } = await runTurn($)
  expect(result.answer).toBe('I need access to rex.\n\n— answered by pi, openrouter/kimi')
  const lastCall = chunks.findLastIndex((c) => c.kind === 'tool')
  const after = chunks.slice(lastCall + 1).map((c) => (c.kind === 'text' ? c.text : ''))
  expect(after.join('')).toBe('I need access to rex.\n\n— answered by pi, openrouter/kimi')
})

function noRecord(on: TestOn, spawns: Spawn[], listing?: { reached: () => void; held: Promise<void> }, effort?: AgentInfo['effort']) {
  mock.env(on, ENV)
  node(on)
  const store = agentStore(on)
  on('agent.list', async () => {
    listing?.reached()
    await listing?.held
    return { value: [agentInfo({ id: 'a1', description: 'x', type: 'via:pi', ...(effort === undefined ? {} : { effort }) })] }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.messages', () => ({ value: [] }))
  on('fs.write', () => ({ value: undefined }))
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], input: e.input, env: e.env })
    yield* split(lines)
    return { value: { code: 0, signal: null } }
  })
  return store
}

test("an AgentInfo effort 'low' runs pi with thought_level low", async ($, on) => {
  const spawns: Spawn[] = []
  noRecord(on, spawns, undefined, 'low')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { thinking: 'low' })
})

test('an AgentInfo without effort runs with no thinking config even when turn.step carries effort high', async ($, on) => {
  const spawns: Spawn[] = []
  noRecord(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($, { ...STEP, effort: 'high' })
  expectPiSpawn(spawns[0], ROOT)
})

test("an AgentInfo effort 'max' goes to pi as it is, for the relay to check against the model's levels", async ($, on) => {
  const spawns: Spawn[] = []
  noRecord(on, spawns, undefined, 'max')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { thinking: 'max' })
})

test('a numeric AgentInfo effort is refused, naming the levels, and pi does not run', async ($, on) => {
  const spawns: Spawn[] = []
  noRecord(on, spawns, undefined, 2000)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain('effort must be a level (low, medium, high, xhigh, max); got 2000.')
})

test('a thinking: line is refused without spawning pi', async ($, on) => {
  const spawns: Spawn[] = []
  noRecord(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'thinking: high\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain("thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max).")
})

test("an agent via has no record of runs in the harness's own default, and its made-up record is never stored", async ($, on) => {
  const spawns: Spawn[] = []
  const store = noRecord(on, spawns)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'look around' })
  const { result } = await run($)
  expectPiSpawn(spawns[0], ROOT)
  expect(result.answer).toContain('all done')
  expect(store.record('a1')).toBeUndefined()
})

test('a follow-up runs its first step in the mode it was sent in, even before its spawn returns', async ($, on) => {
  const spawns: Spawn[] = []
  const store = noRecord(on, spawns)
  let calls = 0
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let entered!: () => void
  const entering = new Promise<void>((resolve) => {
    entered = resolve
  })
  on('agent.spawn', async () => {
    calls += 1
    if (calls === 2) {
      entered()
      await held
    }
    return { model: 'pi', agentId: 'a1' }
  })
  const base = {
    subagentType: 'via:pi',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
  } as const
  await $.agent.spawn({ ...base, tool_use_id: 'toolu_first', prompt: 'look around', permissionMode: 'bypassPermissions' })
  expect(store.record('a1')?.mode).toBe('bypassPermissions')
  const resuming = $.agent.spawn({
    ...base,
    tool_use_id: 'toolu_again',
    prompt: 'and again',
    permissionMode: 'plan',
    resume: { agentId: 'a1' },
  })
  await entering
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'and again' })
  await run($)
  release()
  await resuming
  expect(spawns[0]?.env).toMatchObject({ RELAY_POLICY: 'deny', VIA_PI_TOOLS: 'read,grep,find,ls' })
})

test('a follow-up after a restart runs its first step in the mode it was sent in, not the stored one', async ($, on) => {
  const spawns: Spawn[] = []
  const store = noRecord(on, spawns)
  store.seed('a1', { harness: 'pi', mode: 'bypassPermissions', description: 'd' })
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let entered!: () => void
  const entering = new Promise<void>((resolve) => {
    entered = resolve
  })
  on('agent.spawn', async () => {
    entered()
    await held
    return { model: 'pi', agentId: 'a1' }
  })
  const resuming = $.agent.spawn({
    tool_use_id: 'toolu_again',
    subagentType: 'via:pi',
    prompt: 'and again',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
    permissionMode: 'plan',
    resume: { agentId: 'a1' },
  })
  await entering
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'and again' })
  await run($)
  release()
  await resuming
  expect(spawns[0]?.env).toMatchObject({ RELAY_POLICY: 'deny', VIA_PI_TOOLS: 'read,grep,find,ls' })
})

for (const [modes, policy] of [
  [['bypassPermissions'], 'allow'],
  [['default', 'bypassPermissions'], 'ask'],
] as const)
  test(`an agent via has no record of runs in the strictest mode of the via spawns still starting: ${modes.join(' and ')} give ${policy}`, async ($, on) => {
    const spawns: Spawn[] = []
    noRecord(on, spawns)
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered = 0
    let allEntered!: () => void
    const entering = new Promise<void>((resolve) => {
      allEntered = resolve
    })
    on('agent.spawn', async (_, e) => {
      entered += 1
      if (entered === modes.length) allEntered()
      await held
      return { model: 'pi', agentId: e.tool_use_id === 'toolu_0' ? 'a1' : 'a2' }
    })
    const launching = modes.map((permissionMode, i) =>
      $.agent.spawn({
        tool_use_id: `toolu_${i}`,
        subagentType: 'via:pi',
        prompt: 'look around',
        description: 'd',
        provider: { plugin: 'engine', tier: 'core' },
        parentModel: 'haiku',
        background: true,
        fork: false,
        permissionMode,
      }),
    )
    await entering
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'look around' })
    await run($)
    release()
    await Promise.all(launching)
    expect(spawns[0]?.env?.RELAY_POLICY).toBe(policy)
  })

for (const [modes, other, handsBack, how] of [
  [['auto'], 'pi', true, 'hands its answer back'],
  [['auto', 'default'], 'pi', false, 'answers as text while another pi spawn that owes no hand-back is starting'],
  [['auto', 'default'], 'codex', true, 'hands its answer back whatever a codex spawn starting beside it owes'],
] as const)
  test(`in auto mode an agent whose first step runs before its spawn returns ${how}`, async ($, on) => {
    noRecord(on, [])
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered = 0
    let allEntered!: () => void
    const entering = new Promise<void>((resolve) => {
      allEntered = resolve
    })
    on('agent.spawn', async (_, e) => {
      entered += 1
      if (entered === modes.length) allEntered()
      await held
      return { model: 'pi', agentId: e.tool_use_id === 'toolu_0' ? 'a1' : 'a2' }
    })
    const launching = modes.map((permissionMode, i) =>
      $.agent.spawn({
        tool_use_id: `toolu_${i}`,
        subagentType: i === 0 ? 'via:pi' : `via:${other}`,
        prompt: 'via-help',
        description: 'd',
        provider: { plugin: 'engine', tier: 'core' },
        parentModel: 'haiku',
        background: true,
        fork: false,
        permissionMode,
      }),
    )
    await entering
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'via-help' })
    const { chunks } = await run($)
    release()
    await Promise.all(launching)
    expect(chunks.some((chunk) => chunk.kind === 'tool' && chunk.name === 'SubagentHandback')).toBe(handsBack)
  })

test('an agent via has no record of runs in the strictest mode of the via spawns still starting, so a plan-mode spawn never runs looser', async ($, on) => {
  const spawns: Spawn[] = []
  noRecord(on, spawns)
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let entered!: () => void
  const entering = new Promise<void>((resolve) => {
    entered = resolve
  })
  on('agent.spawn', async () => {
    entered()
    await held
    return { model: 'pi', agentId: 'a1' }
  })
  const launching = $.agent.spawn({
    tool_use_id: 'toolu_pi_spawn',
    subagentType: 'via:pi',
    prompt: 'look around',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
    permissionMode: 'plan',
  })
  await entering
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'look around' })
  await run($)
  release()
  await launching
  expectPiSpawn(spawns[0], ROOT, { tools: 'read,grep,find,ls' })
})

test('a spawn that saves its record while the first step reads the roster keeps its record, and its mode', async ($, on) => {
  const spawns: Spawn[] = []
  let reached!: () => void
  const reaching = new Promise<void>((resolve) => {
    reached = resolve
  })
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const store = noRecord(on, spawns, { reached, held })
  on('agent.spawn', () => ({ model: 'pi', agentId: 'a1' }))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'look around' })
  const first = run($)
  await reaching
  await $.agent.spawn({
    tool_use_id: 'toolu_pi_spawn',
    subagentType: 'via:pi',
    prompt: 'look around',
    description: 'd',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'haiku',
    background: true,
    fork: false,
    permissionMode: 'plan',
  })
  release()
  await first
  expect(spawns[0]?.env).toMatchObject({ RELAY_POLICY: 'deny', VIA_PI_TOOLS: 'read,grep,find,ls', RELAY_TITLE: 'via: d' })
  expect(store.record('a1')?.mode).toBe('plan')
})

test("a via agent's plan is a row each time it changes, its entries the row's output", async ($, on) => {
  mock.env(on, { HOME: '/home/u' })
  agentStore(on, { a1: { harness: 'codex' } })
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'parent', type: 'via:codex' })] }))
  on('session.messages', () => ({ value: [] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }))
  pinned(on)
  pluginData(on)
  on('fs.write', () => ({ value: undefined }))
  on('process.run', () => ({ value: NODE }))
  const plan = (status: string) => ({
    sessionId: 's',
    update: {
      sessionUpdate: 'plan_update',
      plan: { type: 'items', planId: 'plan-1', entries: [{ content: 'Read the code', status, priority: 'medium' }] },
    },
  })
  const events = [
    { relay: 'session', sessionId: 's', cwd: '/repo' },
    { relay: 'steered' },
    plan('in_progress'),
    plan('in_progress'),
    plan('completed'),
    { sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'Done.' } } },
    { relay: 'done', stopReason: 'end_turn' },
  ]
  child(on, async function* () {
    yield { stream: 'stdout' as const, text: relayLines(events) }
    return { value: { code: 0, signal: null } }
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { chunks, calls, result } = await runTurn($)
  const rows = chunks.flatMap((c) => (c.kind === 'input' ? [JSON.parse(c.json)] : []))
  expect(rows).toEqual([
    { kind: 'plan', title: 'Plan' },
    { kind: 'plan', title: 'Plan' },
  ])
  expect(calls).toEqual([{ result: '◐ Read the code' }, { result: '☑ Read the code' }])
  expect(result.answer).toMatch(/^Done\.\n\n— answered by codex/)
})
