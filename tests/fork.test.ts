import { expect, mock, type TestBody, test } from 'claude-code/testing'
import type { AgentRecord } from '../hooks/agents/record'
import { opencode } from '../hooks/harness/adapters/opencode'
import { pi } from '../hooks/harness/adapters/pi'
import { helpOf, promptOf } from '../hooks/harness/core/prompt'
import { child } from './child'
import { agentInfo, agentStore, ENV, idle, NODE, pluginData, runTurn, STEP } from './helpers'

const FORKED = 'ses_fork'
const DONE = [
  { relay: 'session', sessionId: FORKED },
  { relay: 'steered' },
  { sessionId: FORKED, update: { content: { text: 'DONE', type: 'text' }, messageId: 'm1', sessionUpdate: 'agent_message_chunk' } },
  idle(FORKED, 'end_turn', { inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  { relay: 'done', stopReason: 'end_turn' },
]

function forking(on: Parameters<TestBody>[1], source?: Partial<AgentRecord>, own: Partial<AgentRecord> = {}) {
  mock.env(on, ENV)
  mock.clock(on)
  const spawns: { argv: string[]; env: Record<string, string>; input: string | undefined }[] = []
  pluginData(on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  on('session.messages', () => ({ value: [] }))
  on('fs.read', (_, e) => ({ value: `contents of ${e.path}` }))
  on('process.run', () => ({ value: NODE }))
  const store = agentStore(on, {
    a2: { harness: 'opencode', ...own },
    ...(source ? { a1: { harness: 'opencode', ...source } } : {}),
  })
  on('agent.list', () => ({
    value: [
      { ...agentInfo({ id: 'a1', description: 'r', type: 'via:opencode' }), name: 'reader' },
      agentInfo({ id: 'a2', description: 'f', type: 'via:opencode' }),
    ],
  }))
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], env: e.env ?? {}, input: e.input })
    yield { stream: 'stdout' as const, text: `${DONE.map((event) => JSON.stringify(event)).join('\n')}\n` }
    return { value: { code: 0, signal: null } }
  })
  const send = async ($: Parameters<TestBody>[0], text: string) => {
    await $.turn.start({ turnId: 't1', agentId: 'a2', text })
    return (await runTurn($, { ...STEP, agentId: 'a2' })).result.answer
  }
  return { spawns, store, send }
}

for (const named of ['a1', 'reader'])
  test(`\`fork: ${named}\` starts an agent from a copy of that agent's session, and leaves that agent its own`, async ($, on) => {
    const { spawns, store, send } = forking(on, { session: 'ses_source' })
    expect(await send($, `fork: ${named}\nnow write the tests`)).toContain('DONE')
    expect(spawns[0]?.env.RELAY_FORK).toBe('ses_source')
    expect(spawns[0]?.env.RELAY_SESSION).toBeUndefined()
    expect(spawns[0]?.input).toBe('now write the tests')
    expect(store.record('a2')?.session).toBe(FORKED)
    expect(store.record('a1')?.session).toBe('ses_source')
  })

test("a fork runs on its source's host, as the session is there", async ($, on) => {
  const { spawns, store, send } = forking(on, { session: 'ses_source', choice: { host: 'box:/srv/app' } })
  await send($, 'fork: a1\ngo')
  expect(spawns[0]?.argv.slice(0, 6)).toEqual(['ssh', '-T', '-o', 'BatchMode=yes', '--', 'box'])
  expect(store.record('a2')?.choice?.host).toBe('box:/srv/app')
})

for (const [why, source, text, said] of [
  ['via has no record of', undefined, 'fork: gone\ngo', 'via has no record of an agent gone to fork.'],
  ['of another harness', { harness: 'codex', session: 's' }, 'fork: a1\ngo', 'a1 is a codex agent: only a codex agent can fork it.'],
  ['with no session', {}, 'fork: a1\ngo', 'a1 has no opencode session to fork.'],
  ["that is a harness's own subagent", { nested: true, session: 's' }, 'fork: a1\ngo', 'a1 has no opencode session to fork.'],
  [
    'still running',
    { session: 's', runningUntil: Number.MAX_SAFE_INTEGER },
    'fork: a1\ngo',
    'a1 is still running: fork it once its run ends.',
  ],
  [
    'on another machine than the host line',
    { session: 's' },
    'fork: a1\nhost: box\ngo',
    "a1's session is on this machine, so its fork runs there too: leave out the host line, or start a new agent on box.",
  ],
] as const)
  test(`forking an agent ${why} is refused, and nothing runs`, async ($, on) => {
    const { spawns, send } = forking(on, source)
    expect(await send($, text)).toContain(said)
    expect(spawns).toEqual([])
  })

test('a fork line in a follow-up is refused: the agent has a session', async ($, on) => {
  const { spawns, send } = forking(on, { session: 's' }, { session: 'mine' })
  expect(await send($, 'fork: a1\ngo')).toContain('This agent already has a session: a fork line only starts a new agent.')
  expect(spawns).toEqual([])
})

test('a harness that cannot fork refuses the line and leaves it out of its help', () => {
  expect(promptOf('fork: a1\ngo', pi).error).toContain('fork is not supported: pi offers no way to fork a session.')
  expect(helpOf(pi, [])).not.toContain('fork:')
  expect(helpOf(opencode, [])).toContain('fork: <agent>')
})
