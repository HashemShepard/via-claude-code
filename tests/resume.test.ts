import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { arrange, hang, lines, run, runTurn, type Spawn, STEP, split } from './helpers'

const BASE = {
  subagentType: 'via:pi',
  description: 'd',
  provider: { plugin: 'engine', tier: 'core' },
  parentModel: 'haiku',
  background: true,
  fork: false,
} as const

const GONE =
  "via can't resume this pi agent: it keeps only its last 50 agents, and this one's pi session is gone. Start a new agent with the same prompt."
const ANSWER = 'all done\n\n— answered by pi, openrouter/kimi'

test('a resumed agent whose record via dropped is refused with the reason, and no harness starts', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))
  store.held.delete('agent:a1')
  let started = 0
  on('agent.spawn', () => {
    started += 1
    return { model: 'pi', agentId: 'a1' }
  })
  const resumed = await $.agent.spawn({ ...BASE, tool_use_id: 'toolu_again', prompt: 'and again', resume: { agentId: 'a1' } })
  expect(resumed).toEqual({ deny: GONE })
  expect(started).toBe(0)
  expect(spawns).toHaveLength(0)
  expect(store.held.has('agent:a1')).toBe(false)
})

test('a resumed agent forgotten in another session, that this session never held, is refused as forgotten', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))
  store.held.set('agent:a1', { forgotten: true })
  on('agent.spawn', () => ({ model: 'pi', agentId: 'a1' }))
  const resumed = await $.agent.spawn({ ...BASE, tool_use_id: 'toolu_again', prompt: 'and again', resume: { agentId: 'a1' } })
  expect(resumed).toEqual({
    deny: 'This agent was forgotten in another Claude Code session, so its pi session is gone. Start a new agent.',
  })
  expect(spawns).toHaveLength(0)
  expect(store.held.get('agent:a1')).toEqual({ forgotten: true })
})

test('a new agent whose first step runs before its record is stored still runs', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))
  store.held.delete('agent:a1')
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
  const launching = $.agent.spawn({ ...BASE, tool_use_id: 'toolu_first', prompt: 'go' })
  await entering
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  release()
  const started = await launching
  expect(started.deny).toBeUndefined()
  expect(started.agentId).toBe('a1')
  expect(spawns).toHaveLength(1)
  expect(result.answer.endsWith(ANSWER)).toBe(true)
})

test('a resumed agent whose stored record was dropped while this session holds its harness session resumes that session', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))
  on('agent.spawn', () => ({ model: 'pi', agentId: 'a1' }))
  await $.agent.spawn({ ...BASE, tool_use_id: 'toolu_first', prompt: 'go' })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  store.held.delete('agent:a1')
  const resumed = await $.agent.spawn({ ...BASE, tool_use_id: 'toolu_again', prompt: 'again', resume: { agentId: 'a1' } })
  expect(resumed.deny).toBeUndefined()
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'again' })
  const { result } = await run($, { ...STEP, turnId: 't2', messageCount: 2 })
  expect(spawns).toHaveLength(2)
  expect(spawns[1]?.env?.RELAY_SESSION).toBe('pi-a1')
  expect(spawns[1]?.input).toBe('again')
  expect(store.record('a1')?.session).toBe('pi-a1')
  expect(result.answer.endsWith(ANSWER)).toBe(true)
})

function heldSpawn(on: Parameters<TestBody>[1]) {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let entered!: () => void
  const entering = new Promise<void>((resolve) => {
    entered = resolve
  })
  on('agent.spawn', async (_, e) => {
    if (e.resume === undefined) {
      entered()
      await held
    }
    return { model: 'pi', agentId: 'a1' }
  })
  return { release, entering }
}

test('a first turn that ends before its spawn returns keeps its session and answer, and a follow-up resumes that session', async ($, on) => {
  const spawns: Spawn[] = []
  const store = arrange(on, spawns, split(lines))
  store.held.delete('agent:a1')
  const { release, entering } = heldSpawn(on)
  const launching = $.agent.spawn({ ...BASE, tool_use_id: 'toolu_first', prompt: 'go' })
  await entering
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  release()
  await launching
  expect(store.record('a1')).toEqual({
    harness: 'pi',
    handback: false,
    mode: 'default',
    description: 'd',
    session: 'pi-a1',
    folder: '/repo',
    report: ANSWER,
    handedBack: false,
  })
  const resumed = await $.agent.spawn({ ...BASE, tool_use_id: 'toolu_again', prompt: 'again', resume: { agentId: 'a1' } })
  expect(resumed.deny).toBeUndefined()
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'again' })
  await run($, { ...STEP, turnId: 't2', messageCount: 2 })
  expect(spawns[1]?.env?.RELAY_SESSION).toBe('pi-a1')
})

test(
  'a first turn still running when its spawn returns keeps its session and running mark, and hands back as the spawn asks',
  { options: { timeoutMinutes: 1 } },
  async ($, on) => {
    const clock = mock.clock(on)
    const store = hang(on, [])
    store.held.delete('agent:a1')
    const { release, entering } = heldSpawn(on)
    const launching = $.agent.spawn({ ...BASE, tool_use_id: 'toolu_first', prompt: 'go', permissionMode: 'auto' })
    await entering
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
    const pending = runTurn($)
    await clock.settle()
    release()
    await launching
    expect(store.record('a1')).toMatchObject({ mode: 'auto', handback: true, session: 'pi-a1', runningUntil: 120_000 })
    await clock.advance(60_000)
    const { chunks } = await pending
    expect(chunks.flatMap((c) => (c.kind === 'tool' ? [c.name] : [])).at(-1)).toBe('SubagentHandback')
    expect(store.record('a1')?.runningUntil).toBeUndefined()
  },
)
