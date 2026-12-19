import assert from 'node:assert/strict'
import { test } from 'node:test'
import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type * as v1 from '@agentclientprotocol/sdk/unstable'
import { type OpenedSession, translator } from '../src/core/v1.mts'

const SESSION = 'session-1'
const CHILD = 'session-2'

const heard = (update: v1.SessionUpdate, sessionId = SESSION): v1.SessionNotification => ({ sessionId, update })
const said = (update: v2.SessionUpdate, sessionId = SESSION): v2.UpdateSessionNotification => ({ sessionId, update })

const text = (value: string): v1.ContentBlock & v2.ContentBlock => ({ type: 'text', text: value })

const both = <T extends v1.SessionUpdate & v2.SessionUpdate>(update: T): v1.SessionUpdate & v2.SessionUpdate => update

const modes: v1.SessionModeState = {
  currentModeId: 'ask',
  availableModes: [
    { id: 'ask', name: 'Ask', description: 'Ask before editing' },
    { id: 'code', name: 'Code' },
  ],
}

const modeOptionAt = (currentValue: string): v2.SessionConfigOption => ({
  configId: 'mode',
  name: 'Session Mode',
  category: 'mode',
  type: 'select',
  currentValue,
  options: [
    { value: 'ask', name: 'Ask', description: 'Ask before editing' },
    { value: 'code', name: 'Code' },
  ],
})

const opened = (session: OpenedSession = { modes }) => {
  const t = translator()
  t.sessionOpened(SESSION, session)
  return t
}

test('a v1 tool_call and its updates become one v2 upsert per toolCallId', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'Read a.ts', kind: 'read', status: 'pending' })),
    ...t.update(heard({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'in_progress' })),
    ...t.update(
      heard({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        content: [{ type: 'content', content: text('done') }],
      }),
    ),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', title: 'Read a.ts', kind: 'read', status: 'pending' }),
    said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'in_progress' }),
    said({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      status: 'completed',
      content: [{ type: 'content', content: text('done') }],
    }),
  ])
})

test('a v1 tool_call keeps its name, locations and raw input', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'tool_call',
      toolCallId: 'call-1',
      title: 'Edit',
      name: 'edit_file',
      locations: [{ path: '/a.ts', line: 3 }],
      rawInput: { path: '/a.ts' },
    }),
  )
  assert.deepEqual(output, [
    said({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      title: 'Edit',
      name: 'edit_file',
      locations: [{ path: '/a.ts', line: 3 }],
      rawInput: { path: '/a.ts' },
    }),
  ])
})

test('a v1 tool call report meta moves to the notification meta, as v2 keeps tool call meta as state', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'Run', _meta: { terminal_output: 'a' } })),
    ...t.update({
      sessionId: SESSION,
      update: { sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed', _meta: { terminal_exit: 0 } },
      _meta: { seen: true },
    }),
  ]
  const expected: v2.UpdateSessionNotification[] = [
    {
      sessionId: SESSION,
      update: { sessionUpdate: 'tool_call_update', toolCallId: 'call-1', title: 'Run' },
      _meta: { terminal_output: 'a' },
    },
    {
      sessionId: SESSION,
      update: { sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed' },
      _meta: { seen: true, terminal_exit: 0 },
    },
  ]
  assert.deepEqual(output, expected)
})

test('a null in a v1 tool call update is omitted, as v1 reads null as unchanged and v2 reads it as clear', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      name: null,
      title: null,
      kind: null,
      status: 'completed',
      content: null,
      locations: null,
    }),
  )
  assert.deepEqual(output, [said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed' })])
})

test('a v1 client terminal in tool call content is dropped, as the relay offers no client terminal', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [
        { type: 'terminal', terminalId: 'term-1' },
        { type: 'content', content: text('kept') },
      ],
    }),
  )
  assert.deepEqual(output, [
    said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', content: [{ type: 'content', content: text('kept') }] }),
  ])
})

test('a v1 tool call keeps a session reference in its content', () => {
  const content: (v1.ToolCallContent & v2.ToolCallContent)[] = [{ type: 'session', sessionId: CHILD }]
  const output = translator().update(heard({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', content }))
  assert.deepEqual(output, [said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', content })])
})

test('a v1 diff with an oldText becomes a v2 modify diff that keeps oldText and newText in meta, with no patch', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [{ type: 'diff', path: '/a.ts', oldText: 'a', newText: 'b' }],
    }),
  )
  assert.deepEqual(output, [
    said({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [
        {
          type: 'diff',
          changes: [{ operation: 'modify', path: '/a.ts', fileType: 'text' }],
          _meta: { 'via/v1Diff': { oldText: 'a', newText: 'b' } },
        },
      ],
    }),
  ])
})

test('a v1 diff with a null or absent oldText becomes a v2 add diff that keeps newText in meta', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [
        { type: 'diff', path: '/new.ts', oldText: null, newText: 'created' },
        { type: 'diff', path: '/other.ts', newText: 'also created' },
      ],
    }),
  )
  assert.deepEqual(output, [
    said({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [
        {
          type: 'diff',
          changes: [{ operation: 'add', path: '/new.ts', fileType: 'text' }],
          _meta: { 'via/v1Diff': { oldText: null, newText: 'created' } },
        },
        {
          type: 'diff',
          changes: [{ operation: 'add', path: '/other.ts', fileType: 'text' }],
          _meta: { 'via/v1Diff': { oldText: null, newText: 'also created' } },
        },
      ],
    }),
  ])
})

test('a v1 diff keeps its own meta keys beside the v1 snippet', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [{ type: 'diff', path: '/a.ts', oldText: '', newText: 'b', _meta: { origin: 'test' } }],
    }),
  )
  assert.deepEqual(output, [
    said({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [
        {
          type: 'diff',
          changes: [{ operation: 'modify', path: '/a.ts', fileType: 'text' }],
          _meta: { origin: 'test', 'via/v1Diff': { oldText: '', newText: 'b' } },
        },
      ],
    }),
  ])
})

test('a tool call whose only content is a v1 diff ends with that one diff, not empty content', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      content: [{ type: 'diff', path: '/a.ts', oldText: 'a', newText: 'b' }],
    }),
  )
  const update = output[0]?.update
  assert.ok(update?.sessionUpdate === 'tool_call_update' && Array.isArray(update.content) && update.content.length === 1)
})

test('chunks without a messageId share one id across other updates until a tool call comes between', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('a') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('b') })),
    ...t.update(heard({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1' })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('c') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('a') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('b') }),
    said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1' }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-2', content: text('c') }),
  ])
})

test('a usage_update, a notice and a thought between message chunks leave one agent message and one thought', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('a') })),
    ...t.update(heard({ sessionUpdate: 'usage_update', used: 1, size: 10 })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('b') })),
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('hm') })),
    ...t.update(heard({ sessionUpdate: 'notice', severity: 'info', title: 'Hi' })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('c') })),
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('hm again') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('a') }),
    said({ sessionUpdate: 'usage_update', used: 1, size: 10 }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('b') }),
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-1', content: text('hm') }),
    said({ sessionUpdate: 'notice', severity: 'info', title: 'Hi' }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('c') }),
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-1', content: text('hm again') }),
  ])
})

test('a tool call ends every open message, and ids count per kind', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('think') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('say') })),
    ...t.update(heard({ sessionUpdate: 'user_message_chunk', content: text('asked') })),
    ...t.update(heard({ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'Run' })),
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('think more') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('say more') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-1', content: text('think') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('say') }),
    said({ sessionUpdate: 'user_message_chunk', messageId: 'user_message-1', content: text('asked') }),
    said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', title: 'Run' }),
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-2', content: text('think more') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-2', content: text('say more') }),
  ])
})

const endings: readonly (readonly [string, (t: ReturnType<typeof translator>) => unknown])[] = [
  ['a prompt start', (t) => t.promptStarted(SESSION)],
  ['a prompt end', (t) => t.promptEnded(SESSION, 'end_turn')],
  ['a prompt failure', (t) => t.promptFailed(SESSION, { code: -32603, message: 'boom' })],
]

for (const [name, end] of endings) {
  test(`${name} ends the open message, so the next chunk has a new id`, () => {
    const t = translator()
    const first = t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('a') }))
    end(t)
    const second = t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('b') }))
    assert.deepEqual(first, [said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('a') })])
    assert.deepEqual(second, [said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-2', content: text('b') })])
  })
}

test('a messageId the agent supplies passes through and ends the open generated message of its kind', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('a') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', messageId: 'theirs', content: text('b') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('c') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('a') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'theirs', content: text('b') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-2', content: text('c') }),
  ])
})

test('text-only turns replayed as user and agent chunks give one user and one agent message per turn', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'user_message_chunk', content: text('q1') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('a1') })),
    ...t.update(heard({ sessionUpdate: 'user_message_chunk', content: text('q2') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('a2') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'user_message_chunk', messageId: 'user_message-1', content: text('q1') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('a1') }),
    said({ sessionUpdate: 'user_message_chunk', messageId: 'user_message-2', content: text('q2') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-2', content: text('a2') }),
  ])
})

test('a user chunk in the middle of an answer starts a new agent message after it, and a thought still does not split one', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('Looking ') })),
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('hm') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('now.') })),
    ...t.update(heard({ sessionUpdate: 'user_message_chunk', content: text('steer') })),
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('hm again') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('Redirected.') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('Looking ') }),
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-1', content: text('hm') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('now.') }),
    said({ sessionUpdate: 'user_message_chunk', messageId: 'user_message-1', content: text('steer') }),
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-2', content: text('hm again') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-2', content: text('Redirected.') }),
  ])
})

test('an agent or thought chunk ends the open user message', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'user_message_chunk', content: text('q1') })),
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('hm') })),
    ...t.update(heard({ sessionUpdate: 'user_message_chunk', content: text('q2') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'user_message_chunk', messageId: 'user_message-1', content: text('q1') }),
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-1', content: text('hm') }),
    said({ sessionUpdate: 'user_message_chunk', messageId: 'user_message-2', content: text('q2') }),
  ])
})

test('a null messageId from the agent is replaced by a generated one', () => {
  const output = translator().update(heard({ sessionUpdate: 'agent_message_chunk', messageId: null, content: text('a') }))
  assert.deepEqual(output, [said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('a') })])
})

test('message ids are counted per session', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('parent') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('child') }, CHILD)),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('parent again') })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('parent') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('child') }, CHILD),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('parent again') }),
  ])
})

test('two translators given the same notifications print the same ids', () => {
  const run = () => {
    const t = translator()
    return [
      ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('a') })),
      ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('b') })),
      ...t.update(heard({ sessionUpdate: 'plan', entries: [] })),
    ]
  }
  assert.deepEqual(run(), run())
})

test('a prompt start becomes a running state_update', () => {
  assert.deepEqual(translator().promptStarted(SESSION), [said({ sessionUpdate: 'state_update', state: 'running' })])
})

test('a prompt end becomes an idle state_update with the stop reason', () => {
  assert.deepEqual(translator().promptEnded(SESSION, 'end_turn'), [
    said({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' }),
  ])
})

test('a prompt end carries the turn usage onto the idle state_update', () => {
  const usage: v1.Usage & v2.Usage = { totalTokens: 30, inputTokens: 10, outputTokens: 20 }
  assert.deepEqual(translator().promptEnded(SESSION, 'max_tokens', usage), [
    said({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'max_tokens', usage }),
  ])
})

test('a prompt end with null usage leaves usage off the idle state_update', () => {
  assert.deepEqual(translator().promptEnded(SESSION, 'cancelled', null), [
    said({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' }),
  ])
})

test('a prompt end with a stop reason v1 does not list keeps it, and its usage, on the idle state_update', () => {
  const usage: v1.Usage & v2.Usage = { totalTokens: 30, inputTokens: 10, outputTokens: 20 }
  const future = 'future' as unknown as v1.StopReason
  assert.deepEqual(
    translator()
      .promptEnded(SESSION, future, usage)
      .map((n) => n.update),
    [{ sessionUpdate: 'state_update', state: 'idle', stopReason: 'future', usage }],
  )
})

test('a failed prompt becomes an idle state_update with the error stop reason and the error', () => {
  const error: v1.Error & v2.Error = { code: -32603, message: 'Internal error', data: { details: 'model overloaded' } }
  assert.deepEqual(translator().promptFailed(SESSION, error), [
    said({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'error', error }),
  ])
})

test('a legacy v1 plan becomes a v2 items plan_update that replaces the one plan-1', () => {
  const t = translator()
  const entries: (v1.PlanEntry & v2.PlanEntry)[] = [{ content: 'Check for syntax errors', priority: 'high', status: 'pending' }]
  const completed: (v1.PlanEntry & v2.PlanEntry)[] = [{ content: 'Check for syntax errors', priority: 'high', status: 'completed' }]
  const output = [...t.update(heard({ sessionUpdate: 'plan', entries })), ...t.update(heard({ sessionUpdate: 'plan', entries: completed }))]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'plan_update', plan: { type: 'items', planId: 'plan-1', entries } }),
    said({ sessionUpdate: 'plan_update', plan: { type: 'items', planId: 'plan-1', entries: completed } }),
  ])
})

test('a v1 plan keeps its meta', () => {
  const output = translator().update(heard({ sessionUpdate: 'plan', entries: [], _meta: { why: 'test' } }))
  assert.deepEqual(output, [
    said({ sessionUpdate: 'plan_update', plan: { type: 'items', planId: 'plan-1', entries: [] }, _meta: { why: 'test' } }),
  ])
})

test('a v1 identified plan_update and plan_removed pass through with their planId', () => {
  const t = translator()
  const output = [
    ...t.update(heard({ sessionUpdate: 'plan_update', plan: { type: 'markdown', planId: 'plan-9', content: '# Plan' } })),
    ...t.update(heard({ sessionUpdate: 'plan_removed', planId: 'plan-9' })),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'plan_update', plan: { type: 'markdown', planId: 'plan-9', content: '# Plan' } }),
    said({ sessionUpdate: 'plan_removed', planId: 'plan-9' }),
  ])
})

test('a v1 current_mode_update becomes a config_option_update with every option and the mode value replaced', () => {
  const t = opened()
  assert.deepEqual(t.update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' })), [
    said({ sessionUpdate: 'config_option_update', configOptions: [modeOptionAt('code')] }),
  ])
})

test('a v1 current_mode_update before sessionOpened is dropped', () => {
  assert.deepEqual(translator().update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' })), [])
})

test('a v1 current_mode_update for a session without modes is dropped', () => {
  assert.deepEqual(opened({}).update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' })), [])
})

test('a v1 current_mode_update for another session than the opened one is dropped', () => {
  assert.deepEqual(opened().update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' }, CHILD)), [])
})

test('successive v1 current_mode_updates each report the full option set', () => {
  const t = opened()
  t.update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' }))
  assert.deepEqual(t.update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'ask' })), [
    said({ sessionUpdate: 'config_option_update', configOptions: [modeOptionAt('ask')] }),
  ])
})

const selectModel = (currentValue: string): v2.SessionConfigOption => ({
  configId: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue,
  options: [{ value: 'fast', name: 'Fast' }],
})

test('sessionOpened keeps the v1 config options beside the mode option, with id renamed to configId', () => {
  const model: v1.SessionConfigOption = {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: 'fast',
    options: [{ value: 'fast', name: 'Fast' }],
  }
  const t = opened({ modes, configOptions: [model] })
  assert.deepEqual(t.update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' })), [
    said({ sessionUpdate: 'config_option_update', configOptions: [selectModel('fast'), modeOptionAt('code')] }),
  ])
})

const permissionAt = (currentValue: string): v2.SessionConfigOption => ({
  configId: 'permission',
  name: 'Permission',
  category: 'mode',
  type: 'select',
  currentValue,
  options: [
    { value: 'ask', name: 'Ask' },
    { value: 'code', name: 'Code' },
  ],
})

test('sessionOpened uses the mode option the agent already lists as a config option, not a second one from modes', () => {
  const listed: v1.SessionConfigOption = {
    id: 'permission',
    name: 'Permission',
    category: 'mode',
    type: 'select',
    currentValue: 'ask',
    options: [
      { value: 'ask', name: 'Ask' },
      { value: 'code', name: 'Code' },
    ],
  }
  const t = opened({ modes, configOptions: [listed] })
  assert.deepEqual(t.update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' })), [
    said({ sessionUpdate: 'config_option_update', configOptions: [permissionAt('code')] }),
  ])
})

const groupedAt = (currentValue: string): v2.SessionConfigOption => ({
  configId: 'mode',
  name: 'Mode',
  category: 'mode',
  type: 'select',
  currentValue,
  options: [
    {
      groupId: 'g1',
      name: 'Group',
      options: [
        { value: 'a', name: 'A' },
        { value: 'b', name: 'B' },
      ],
    },
  ],
})

const verbose: v2.SessionConfigOption = { configId: 'verbose', name: 'Verbose', type: 'boolean', currentValue: false }

test('a v1 config_option_update renames id to configId and group to groupId, and later mode changes build on it', () => {
  const t = opened({})
  const grouped: v1.SessionConfigOption = {
    id: 'mode',
    name: 'Mode',
    category: 'mode',
    type: 'select',
    currentValue: 'a',
    options: [
      {
        group: 'g1',
        name: 'Group',
        options: [
          { value: 'a', name: 'A' },
          { value: 'b', name: 'B' },
        ],
      },
    ],
  }
  const flag: v1.SessionConfigOption = { id: 'verbose', name: 'Verbose', type: 'boolean', currentValue: false }
  assert.deepEqual(t.update(heard({ sessionUpdate: 'config_option_update', configOptions: [grouped, flag] })), [
    said({ sessionUpdate: 'config_option_update', configOptions: [groupedAt('a'), verbose] }),
  ])
  assert.deepEqual(t.update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'b' })), [
    said({ sessionUpdate: 'config_option_update', configOptions: [groupedAt('b'), verbose] }),
  ])
})

test('a v1 available_commands_update gives each command and its input the v2 type tag', () => {
  const output = translator().update(
    heard({
      sessionUpdate: 'available_commands_update',
      availableCommands: [
        { name: 'compact', description: 'Compact the context' },
        { name: 'review', description: 'Review a file', input: { hint: 'path' } },
      ],
    }),
  )
  assert.deepEqual(output, [
    said({
      sessionUpdate: 'available_commands_update',
      availableCommands: [
        { type: 'command', name: 'compact', description: 'Compact the context' },
        { type: 'command', name: 'review', description: 'Review a file', input: { type: 'text', hint: 'path' } },
      ],
    }),
  ])
})

test('a v1 cursor_update, session_rewound and prompt_suggestions_update pass through unchanged', () => {
  const t = translator()
  const cursor = both({ sessionUpdate: 'cursor_update', cursorId: 'cursor-1' })
  const rewound = both({ sessionUpdate: 'session_rewound', cursorId: 'cursor-1' })
  const suggestions = both({ sessionUpdate: 'prompt_suggestions_update', suggestions: [{ prompt: [text('Run the tests')] }] })
  assert.deepEqual(t.update(heard(cursor)), [said(cursor)])
  assert.deepEqual(t.update(heard(rewound)), [said(rewound)])
  assert.deepEqual(t.update(heard(suggestions)), [said(suggestions)])
})

test('a v1 subagent_update passes through, and its state also becomes a state_update on the child session', () => {
  const output = translator().update(
    heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer', state: { state: 'running' } }),
  )
  assert.deepEqual(output, [
    said({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer', state: { state: 'running' } }),
    said({ sessionUpdate: 'state_update', state: 'running' }, CHILD),
  ])
})

test('a v1 subagent_update with an idle state keeps its stop reason on the child state_update', () => {
  const output = translator().update(
    heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, state: { state: 'idle', stopReason: 'end_turn' } }),
  )
  assert.deepEqual(output, [
    said({ sessionUpdate: 'subagent_update', sessionId: CHILD, state: { state: 'idle', stopReason: 'end_turn' } }),
    said({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' }, CHILD),
  ])
})

test('a v1 subagent_update without a state makes no state_update', () => {
  const output = translator().update(heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer' }))
  assert.deepEqual(output, [said({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer' })])
})

const kept: readonly (readonly [string, v1.SessionUpdate & v2.SessionUpdate])[] = [
  ['usage_update', both({ sessionUpdate: 'usage_update', used: 10, size: 100, cost: { amount: 0.5, currency: 'USD' } })],
  ['session_info_update', both({ sessionUpdate: 'session_info_update', title: 'Fix the bug' })],
  ['notice', both({ sessionUpdate: 'notice', severity: 'warning', title: 'Slow down', description: 'Rate limited' })],
  ['compaction_update', both({ sessionUpdate: 'compaction_update', compactionId: 'c-1', status: 'in_progress' })],
  ['compaction_summary_chunk', both({ sessionUpdate: 'compaction_summary_chunk', compactionId: 'c-1', content: text('summary') })],
  [
    'session_message',
    both({
      sessionUpdate: 'session_message',
      messageId: 'm-1',
      senderSessionId: SESSION,
      recipientSessionId: CHILD,
      content: [text('hi')],
    }),
  ],
  ['session_message_chunk', both({ sessionUpdate: 'session_message_chunk', messageId: 'm-1', content: text('hi') })],
]

for (const [kind, update] of kept) {
  test(`a v1 ${kind} passes through unchanged`, () => {
    assert.deepEqual(translator().update(heard(update)), [said(update)])
  })
}

test('the notification meta passes through', () => {
  const output = translator().update({
    sessionId: SESSION,
    update: { sessionUpdate: 'notice', severity: 'info', title: 'Hi' },
    _meta: { n: 1 },
  })
  const expected: v2.UpdateSessionNotification[] = [
    { sessionId: SESSION, update: { sessionUpdate: 'notice', severity: 'info', title: 'Hi' }, _meta: { n: 1 } },
  ]
  assert.deepEqual(output, expected)
})

test('a turn of text, a tool call, a plan and a subagent ends as v2 updates with state around them', () => {
  const t = opened()
  const usage: v1.Usage & v2.Usage = { totalTokens: 12, inputTokens: 5, outputTokens: 7 }
  const output = [
    ...t.promptStarted(SESSION),
    ...t.update(heard({ sessionUpdate: 'agent_thought_chunk', content: text('plan it') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('Looking ') })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('now.') })),
    ...t.update(heard({ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'Read a.ts', kind: 'read', status: 'pending' })),
    ...t.update(heard({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'in_progress' })),
    ...t.update(
      heard({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        content: [{ type: 'content', content: text('contents') }],
      }),
    ),
    ...t.update(heard({ sessionUpdate: 'plan', entries: [{ content: 'Edit a.ts', priority: 'medium', status: 'pending' }] })),
    ...t.update(heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer', state: { state: 'running' } })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('Child done.') }, CHILD)),
    ...t.update(heard({ sessionUpdate: 'current_mode_update', currentModeId: 'code' })),
    ...t.update(heard({ sessionUpdate: 'agent_message_chunk', content: text('Done.') })),
    ...t.promptEnded(SESSION, 'end_turn', usage),
  ]
  assert.deepEqual(output, [
    said({ sessionUpdate: 'state_update', state: 'running' }),
    said({ sessionUpdate: 'agent_thought_chunk', messageId: 'agent_thought-1', content: text('plan it') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('Looking ') }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('now.') }),
    said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', title: 'Read a.ts', kind: 'read', status: 'pending' }),
    said({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'in_progress' }),
    said({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      status: 'completed',
      content: [{ type: 'content', content: text('contents') }],
    }),
    said({
      sessionUpdate: 'plan_update',
      plan: { type: 'items', planId: 'plan-1', entries: [{ content: 'Edit a.ts', priority: 'medium', status: 'pending' }] },
    }),
    said({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer', state: { state: 'running' } }),
    said({ sessionUpdate: 'state_update', state: 'running' }, CHILD),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-1', content: text('Child done.') }, CHILD),
    said({ sessionUpdate: 'config_option_update', configOptions: [modeOptionAt('code')] }),
    said({ sessionUpdate: 'agent_message_chunk', messageId: 'agent_message-2', content: text('Done.') }),
    said({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage }),
  ])
})
