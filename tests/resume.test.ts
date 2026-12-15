import { expect, test } from 'claude-code/testing'
import { arrange, lines, run, type Spawn, STEP, split } from './helpers'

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
