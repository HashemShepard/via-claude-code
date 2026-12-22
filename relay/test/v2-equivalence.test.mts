import assert from 'node:assert/strict'
import { test } from 'node:test'
import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type * as v1 from '@agentclientprotocol/sdk/unstable'
import type { Norm } from '../../hooks/harness/core/norm.ts'
import { translator } from '../src/core/v1.mts'
import { relayEvents } from './support/read-events.mts'

const ROOT = 'root'
const CHILD = 'child'
const CWD = '/repo'

const text = (value: string): v1.ContentBlock & v2.ContentBlock => ({ type: 'text', text: value })
const usage: v1.Usage & v2.Usage = { totalTokens: 15, inputTokens: 10, outputTokens: 5 }

type Relay =
  | { readonly relay: 'session'; readonly sessionId: string; readonly cwd: string }
  | { readonly relay: 'steered' }
  | { readonly relay: 'prompt_done'; readonly stopReason: v1.StopReason; readonly usage: v1.Usage | null }
type Item = Relay | v1.SessionNotification

const heard = (update: v1.SessionUpdate, sessionId = ROOT, _meta?: v1.SessionNotification['_meta']): v1.SessionNotification => ({
  sessionId,
  update,
  ...(_meta ? { _meta } : {}),
})
const OPEN: Item[] = [{ relay: 'session', sessionId: ROOT, cwd: CWD }, { relay: 'steered' }]
const USED = { k: 'used', used: { input: 10, cacheRead: 0, cacheWrite: 0, output: 5 } } as const
const END = (stopReason: v1.StopReason = 'end_turn'): Item => ({ relay: 'prompt_done', stopReason, usage })

const read = (items: readonly Item[]): Norm[] => {
  const parse = relayEvents()
  const t = translator()
  const lines = (notifications: readonly v2.UpdateSessionNotification[]) => notifications.flatMap((n) => parse(JSON.stringify(n)))
  return items.flatMap((item) => {
    if (!('relay' in item)) return lines(t.update(item))
    if (item.relay === 'prompt_done') return lines(t.promptEnded(ROOT, item.stopReason, item.usage))
    return [...parse(JSON.stringify(item)), ...(item.relay === 'steered' ? lines(t.promptStarted(ROOT)) : [])]
  })
}

const modelOption: v1.SessionConfigOption = {
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: 'fast',
  options: [{ value: 'fast', name: 'Fast' }],
}

const CASES: readonly (readonly [name: string, items: readonly Item[], expected: readonly Norm[]])[] = [
  [
    'unnamed text split by a tool call, and a thought',
    [
      ...OPEN,
      heard({ sessionUpdate: 'agent_thought_chunk', content: text('hmm') }),
      heard({ sessionUpdate: 'agent_message_chunk', content: text('Looking ') }),
      heard({ sessionUpdate: 'agent_message_chunk', content: text('now.') }),
      heard({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read a.ts', kind: 'read', status: 'in_progress' }),
      heard({
        sessionUpdate: 'tool_call_update',
        toolCallId: 't1',
        status: 'completed',
        content: [{ type: 'content', content: text('ok') }],
      }),
      heard({ sessionUpdate: 'agent_message_chunk', content: text('Done.') }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'thinking', t: 'hmm' },
      { k: 'message' },
      { k: 'text', t: 'Looking ' },
      { k: 'text', t: 'now.' },
      { k: 'call', id: 't1', kind: 'read', title: 'Read a.ts' },
      { k: 'called', id: 't1', output: 'ok', failed: false },
      { k: 'message' },
      { k: 'text', t: 'Done.' },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'named messages and a non-text block',
    [
      ...OPEN,
      heard({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: text('one') }),
      heard({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'resource_link', name: 'doc', uri: 'file:///doc' } }),
      heard({ sessionUpdate: 'agent_message_chunk', messageId: 'm2', content: text('two') }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'message' },
      { k: 'text', t: 'one' },
      { k: 'text', t: '\n[Resource link: doc] file:///doc\n' },
      { k: 'message' },
      { k: 'text', t: 'two' },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a tool call that fails with a locations path and a raw output',
    [
      ...OPEN,
      heard({
        sessionUpdate: 'tool_call',
        toolCallId: 't1',
        title: `Run ${CWD}/x.sh`,
        kind: 'execute',
        status: 'in_progress',
        locations: [{ path: `${CWD}/x.sh` }],
      }),
      heard({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'failed', rawOutput: { output: 'boom', exit_code: 3 } }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'call', id: 't1', kind: 'execute', title: 'Run x.sh', path: '/repo/x.sh' },
      { k: 'called', id: 't1', output: 'boom\nexit code 3', failed: true },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a tool call that completes before it was seen starting, with a string raw output',
    [
      ...OPEN,
      heard({ sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'Fetch', kind: 'fetch', status: 'completed', rawOutput: 'body' }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'call', id: 't1', kind: 'fetch', title: 'Fetch' },
      { k: 'called', id: 't1', output: 'body', failed: false },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a tool call with a diff and a new file',
    [
      ...OPEN,
      heard({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Edit', kind: 'edit', status: 'in_progress' }),
      heard({
        sessionUpdate: 'tool_call_update',
        toolCallId: 't1',
        status: 'completed',
        content: [
          { type: 'diff', path: `${CWD}/src/a.ts`, oldText: 'one\ntwo\nthree', newText: 'one\n2\nthree' },
          { type: 'diff', path: `${CWD}/src/b.ts`, newText: 'new' },
        ],
      }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'call', id: 't1', kind: 'edit', title: 'Edit' },
      { k: 'called', id: 't1', output: 'src/a.ts\n- two\n+ 2\nsrc/b.ts\n+ new', failed: false },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    "codex's terminal output and exit in the tool call's meta",
    [
      ...OPEN,
      heard({
        sessionUpdate: 'tool_call',
        toolCallId: 't1',
        title: 'Run ls',
        kind: 'execute',
        status: 'in_progress',
        _meta: { terminal_info: { terminal_id: 'x' } },
      }),
      heard({ sessionUpdate: 'tool_call_update', toolCallId: 't1', _meta: { terminal_output_delta: { terminal_id: 'x', data: 'a\n' } } }),
      heard({
        sessionUpdate: 'tool_call_update',
        toolCallId: 't1',
        status: 'failed',
        _meta: {
          terminal_output_delta: { terminal_id: 'x', data: 'b\n' },
          terminal_exit: { terminal_id: 'x', exit_code: 2, signal: null },
        },
      }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'call', id: 't1', kind: 'execute', title: 'Run ls' },
      { k: 'called', id: 't1', output: 'a\nb\nexit code 2', failed: true },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a plan',
    [
      ...OPEN,
      heard({
        sessionUpdate: 'plan',
        entries: [
          { content: 'Edit a.ts', priority: 'medium', status: 'in_progress' },
          { content: 'Test', priority: 'low', status: 'pending' },
        ],
      }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      {
        k: 'plan',
        entries: [
          { content: 'Edit a.ts', status: 'in_progress' },
          { content: 'Test', status: 'pending' },
        ],
      },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a compaction with its summary, a usage update and a notice',
    [
      ...OPEN,
      heard({ sessionUpdate: 'usage_update', used: 120_000, size: 200_000 }),
      heard({ sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'in_progress' }),
      heard({ sessionUpdate: 'compaction_summary_chunk', compactionId: 'c1', content: text('Kept the plan.') }),
      heard({ sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'completed' }),
      heard({ sessionUpdate: 'notice', severity: 'warning', title: 'Slow down', description: 'Rate limited' }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'usage', usage: { input: 120000, cacheRead: 0, cacheWrite: 0, output: 0 } },
      { k: 'call', id: 'compaction:c1', kind: 'compact', title: 'conversation' },
      { k: 'called', id: 'compaction:c1', output: '120k tokens\n\nKept the plan.', failed: false },
      { k: 'notice', t: 'Warning: Slow down. Rate limited' },
      { k: 'usage', usage: { input: 120000, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a subagent that works, changes model, and ends',
    [
      ...OPEN,
      heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer', description: 'Reviews', state: { state: 'running' } }),
      heard({ sessionUpdate: 'config_option_update', configOptions: [modelOption] }, CHILD),
      heard({ sessionUpdate: 'agent_message_chunk', content: text('Looking.') }, CHILD),
      heard({ sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'Read', kind: 'read', status: 'in_progress' }, CHILD),
      heard({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed', rawOutput: 'text' }, CHILD),
      heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, state: { state: 'idle', stopReason: 'end_turn' } }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'child', id: 'child', parent: 'root', title: 'Reviewer', description: 'Reviews', state: 'running' },
      { k: 'of', child: 'child', norm: { k: 'model', name: 'fast' } },
      { k: 'of', child: 'child', norm: { k: 'message' } },
      { k: 'of', child: 'child', norm: { k: 'text', t: 'Looking.' } },
      { k: 'of', child: 'child', norm: { k: 'call', id: 'c1', kind: 'read', title: 'Read' } },
      { k: 'of', child: 'child', norm: { k: 'called', id: 'c1', output: 'text', failed: false } },
      { k: 'child', id: 'child', parent: 'root', state: 'idle' },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a subagent that fails, and one that is cancelled',
    [
      ...OPEN,
      heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'A', state: { state: 'running' } }),
      heard({
        sessionUpdate: 'subagent_update',
        sessionId: CHILD,
        state: { state: 'idle', stopReason: 'error', error: { code: -32603, message: 'bad' } },
      }),
      heard({ sessionUpdate: 'subagent_update', sessionId: 'other', title: 'B', state: { state: 'idle', stopReason: 'cancelled' } }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'child', id: 'child', parent: 'root', title: 'A', state: 'running' },
      { k: 'child', id: 'child', parent: 'root', state: 'idle', failure: 'bad' },
      { k: 'child', id: 'other', parent: 'root', title: 'B', state: 'idle', cancelled: true },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'messages to a subagent, said when the prompt ends',
    [
      ...OPEN,
      heard({ sessionUpdate: 'subagent_update', sessionId: CHILD, title: 'Reviewer', state: { state: 'running' } }),
      heard({
        sessionUpdate: 'session_message',
        messageId: 'spawn',
        senderSessionId: ROOT,
        recipientSessionId: CHILD,
        content: [text('Review a.ts')],
      }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'child', id: 'child', parent: 'root', title: 'Reviewer', state: 'running' },
      { k: 'of', child: 'child', norm: { k: 'told', t: 'Review a.ts' } },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
  [
    'a prompt that stopped early',
    [...OPEN, heard({ sessionUpdate: 'agent_message_chunk', content: text('cut') }), END('max_tokens')],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'message' },
      { k: 'text', t: 'cut' },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
      { k: 'unfinished', why: 'its reply reached the output token limit' },
    ],
  ],
  [
    'a refusal',
    [...OPEN, END('refusal')],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
      { k: 'unfinished', why: "it refused this request, and its next turn won't include this message" },
    ],
  ],
  [
    'updates v1 read as nothing',
    [
      ...OPEN,
      heard({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'x', description: 'y' }] }),
      heard({ sessionUpdate: 'session_info_update', title: 'T' }),
      END(),
    ],
    [
      { k: 'session', id: 'root', folder: '/repo' },
      { k: 'steered' },
      { k: 'usage', usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 5 } },
      USED,
    ],
  ],
]

for (const [name, items, expected] of CASES) {
  test(`${name}: the translated lines read as these events`, () => {
    assert.deepEqual(read(items), expected)
  })
}
