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

function forking(
  on: Parameters<TestBody>[1],
  source?: Partial<AgentRecord>,
  own: Partial<AgentRecord> = {},
  at: { a1?: string; a2?: string } = {},
) {
  mock.env(on, ENV)
  mock.clock(on)
  const events = [...DONE] as unknown[]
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
      { ...agentInfo({ id: 'a1', description: 'r', type: 'via:opencode', ...(at.a1 ? { cwd: at.a1 } : {}) }), name: 'reader' },
      agentInfo({ id: 'a2', description: 'f', type: 'via:opencode', ...(at.a2 ? { cwd: at.a2 } : {}) }),
    ],
  }))
  child(on, async function* (_, e) {
    spawns.push({ argv: [...e.argv], env: e.env ?? {}, input: e.input })
    yield { stream: 'stdout' as const, text: `${events.map((event) => JSON.stringify(event)).join('\n')}\n` }
    return { value: { code: events.length > 1 ? 0 : 1, signal: null } }
  })
  const send = async ($: Parameters<TestBody>[0], text: string, turnId = 't1', agentId = 'a2') => {
    await $.turn.start({ turnId, agentId, text })
    return (await runTurn($, { ...STEP, turnId, agentId })).result.answer
  }
  return { spawns, store, send, events }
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
  ['whose session was lost', { session: '' }, 'fork: a1\ngo', 'a1 has no opencode session to fork.'],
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
  [
    'of OpenCode in another folder on its host',
    { session: 's', choice: { host: 'box:/srv/app' } },
    'fork: a1\nhost: box:/srv/other\ngo',
    'opencode runs a fork in the folder of the agent it copies, /srv/app, not /srv/other: start a new agent there without the fork line.',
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

test('a host line that names only the machine keeps the folder the session is in', async ($, on) => {
  const { store, send } = forking(on, { session: 's', choice: { host: 'box:/srv/app' } })
  await send($, 'fork: a1\nhost: box\ngo')
  expect(store.record('a2')?.choice?.host).toBe('box:/srv/app')
})

test('a host the agent holds from a message that failed does not move the fork of an agent on this machine', async ($, on) => {
  const { spawns, send } = forking(on, { session: 's' }, { choice: { host: 'box' } })
  expect(await send($, 'fork: a1\ngo')).toContain("a1's session is on this machine")
  expect(spawns).toEqual([])
})

test('an OpenCode fork from another worktree is refused, as it would edit the one its source is in', async ($, on) => {
  const { spawns, send } = forking(on, { session: 's' }, {}, { a1: '/repo', a2: '/repo-wt' })
  expect(await send($, 'fork: a1\ngo')).toContain('opencode runs a fork in the folder of the agent it copies, /repo, not /repo-wt')
  expect(spawns).toEqual([])
})

test('an agent forgotten in another Claude Code session cannot be forked here', async ($, on) => {
  const { spawns, store, send } = forking(on, { session: 's' })
  await send($, 'go', 't0', 'a1')
  store.held.set('agent:a1', { forgotten: true })
  spawns.length = 0
  expect(await send($, 'fork: a1\ngo')).toContain('a1 has no opencode session to fork.')
  expect(spawns).toEqual([])
})

test('a fork whose first run fails before it has a session is still a fork at the next message, and only until it has one', async ($, on) => {
  const { spawns, send, events } = forking(on, { session: 'ses_source' })
  events.splice(0, events.length, { relay: 'error', message: 'no such model' })
  await send($, 'fork: a1\nmodel: typo\ngo')
  events.splice(0, events.length, ...DONE)
  await send($, 'model: right\ngo on', 't2')
  await send($, 'and more', 't3')
  expect(spawns.map(({ env }) => [env.RELAY_FORK, env.RELAY_SESSION])).toEqual([
    ['ses_source', undefined],
    ['ses_source', undefined],
    [undefined, FORKED],
  ])
})

for (const [how, source] of [
  ['read-only', { choice: { tools: 'read' } }],
  ['plan-mode', { mode: 'plan' }],
] as const)
  for (const [own, line, config] of [
    ['goes back to the mode that can edit', '', '{"mode":"build"}'],
    ['stays read-only with a tools: read line', 'tools: read\n', '{"mode":"via-read-a2"}'],
  ] as const)
    test(`an OpenCode fork of a ${how} agent ${own}`, async ($, on) => {
      const { spawns, send } = forking(on, { session: 's', ...source })
      await send($, `fork: a1\n${line}go`)
      expect(spawns[0]?.env.RELAY_CONFIG).toBe(config)
    })

test('a harness that cannot fork refuses the line and leaves it out of its help', () => {
  expect(promptOf('fork: a1\ngo', pi).error).toContain('fork is not supported: pi offers no way to fork a session.')
  expect(helpOf(pi, [])).not.toContain('fork:')
  expect(helpOf(opencode, [])).toContain('fork: <agent>')
})
