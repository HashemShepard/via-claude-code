import { expect, test } from 'claude-code/testing'
import { relayEvents } from '../hooks/harness/core/relay-events'
import { runState, take } from '../hooks/run/core/run-state'

const ports = { name: 'pi', interrupted: () => {}, used: () => {}, route: () => [] }
const says = (messageId: string, text: string) => ({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text } })
const heard = (text: string) => ({ sessionUpdate: 'user_message', messageId: `u-${text}`, content: [{ type: 'text', text }] })
const ran = (toolCallId: string) => ({ sessionUpdate: 'tool_call_update', toolCallId, title: 'ls', kind: 'execute', status: 'completed' })
const used = { sessionUpdate: 'usage_update', used: 10, size: 100 }
const running = { sessionUpdate: 'state_update', state: 'running' }
const idle = { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' }
const STEERED = { relay: 'steered' }

function reportOf(...events: object[]): string {
  const parse = relayEvents('pi')
  const state = runState(0)
  const lines = [{ relay: 'session', sessionId: 's', cwd: '/repo' }, STEERED, ...events]
  for (const event of lines) {
    const line = JSON.stringify('sessionUpdate' in event ? { sessionId: 's', update: event } : event)
    for (const norm of parse(line)) take(state, ports, norm)
  }
  return state.writer.report
}

const both = (before: string, last: string) => `${last}\n\nWritten before your last message:\n\n${before}`
const FIRST = [heard('one'), running]

test('an answer finished before a message was read comes back with the reply to it', () => {
  expect(reportOf(...FIRST, says('m1', 'FIND'), STEERED, says('m1', 'INGS'), heard('two'), says('m2', 'FOUR'), idle)).toBe(
    both('FINDINGS', 'FOUR'),
  )
  expect(reportOf(...FIRST, says('m1', 'FINDINGS'), STEERED, heard('two'), ran('t1'), says('m2', 'FOUR'), idle)).toBe(
    both('FINDINGS', 'FOUR'),
  )
})

test('two messages keep both answers finished before them', () => {
  const second = [STEERED, heard('two'), says('m2', 'B')]
  expect(reportOf(...FIRST, says('m1', 'A'), ...second, STEERED, heard('three'), says('m3', 'C'), idle)).toBe(both('A\n\nB', 'C'))
})

test('an answer finished before a queued message started its own turn is kept', () => {
  expect(reportOf(...FIRST, says('m1', 'A'), idle, STEERED, heard('two'), running, says('m2', 'B'), idle)).toBe(both('A', 'B'))
})

test('a note written before a tool call is not an answer, whether or not a message comes', () => {
  expect(reportOf(...FIRST, says('m1', 'NOTE'), ran('t1'), says('m2', 'DONE'), idle)).toBe('DONE')
  expect(reportOf(...FIRST, says('m1', 'NOTE'), STEERED, ran('t1'), heard('two'), says('m2', 'DONE'), idle)).toBe('DONE')
})

test('a harness that never shows the messages it reads marks a finished answer with its usage', () => {
  const first = [running, used, says('a1', 'FIND'), STEERED, says('a1', 'INGS'), used]
  expect(reportOf(...first, says('a1', 'FOUR'), used, idle)).toBe(both('FINDINGS', 'FOUR'))
  expect(reportOf(...first, ran('t1'), used, says('a2', 'FOUR'), used, idle)).toBe(both('FINDINGS', 'FOUR'))
  expect(reportOf(running, says('a1', 'NOTE'), STEERED, ran('t1'), used, says('a2', 'FOUR'), used, idle)).toBe('FOUR')
})

test('the reply after a finished answer starts its own block in the agent view', () => {
  const state = runState(0)
  const out = [{ k: 'steered' }, { k: 'text', t: 'A' }, { k: 'steered' }, { k: 'heard' }, { k: 'text', t: 'B' }] as const
  expect(out.flatMap((norm) => take(state, ports, norm))).toMatchObject([
    { index: 0, text: 'A' },
    { index: 1, text: 'B' },
  ])
})

test('text an interrupt cut off is not an answer, and an answer finished before it still is', () => {
  const cancelled = { ...idle, stopReason: 'cancelled' }
  const stop = [cancelled, { relay: 'interrupted' }, STEERED]
  expect(reportOf(running, says('a1', 'PARTI'), used, ...stop, running, says('a2', 'NEW'), used, idle)).toBe('NEW')
  expect(reportOf(...FIRST, says('m1', 'PARTI'), ...stop, heard('two'), running, says('m2', 'NEW'), idle)).toBe('NEW')
  expect(reportOf(...FIRST, says('m1', 'A'), STEERED, heard('two'), says('m2', 'PARTI'), ...stop, heard('x'), says('m3', 'C'), idle)).toBe(
    both('A', 'C'),
  )
})

test('a plan or a message from another agent after a finished answer does not lose it', () => {
  const plan = { sessionUpdate: 'plan_update', plan: { type: 'items', entries: [{ content: 'x', status: 'completed' }] } }
  expect(reportOf(...FIRST, says('m1', 'A'), plan, STEERED, heard('two'), says('m2', 'B'), idle)).toBe(both('A', 'B'))
  const state = runState(0)
  const norms = [
    { k: 'steered' },
    { k: 'text', t: 'A' },
    { k: 'told', t: 'hi' },
    { k: 'steered' },
    { k: 'heard' },
    { k: 'message' },
    { k: 'text', t: 'B' },
  ] as const
  for (const norm of norms) take(state, ports, norm)
  expect(state.writer.report).toBe(both('A', 'B'))
})

test('thinking after an answer marks it finished where no message or usage does', () => {
  const thought = { sessionUpdate: 'agent_thought_chunk', messageId: 'h', content: { type: 'text', text: 'hm' } }
  expect(reportOf(running, says('a1', 'A'), STEERED, thought, says('a1', 'B1'), used, says('a1', 'B2'), idle)).toBe(both('A', 'B1B2'))
})
