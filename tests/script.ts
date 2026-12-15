import type { Plugin, TestBody } from 'claude-code/testing'
import type { RelayLine } from '../hooks/harness/core/wire-relay'
import { child } from './child'

type On = Parameters<TestBody>[1]

const SESSION = '01a18155-81d4-7ba0-8246-5cba1d8adb3b'

export type Said =
  | { kind: 'text'; text: string; message: string }
  | { kind: 'call'; id: string; title: string }
  | { kind: 'end'; id: string; output: string; failed: boolean }
export type Piece = { lines: readonly unknown[]; said: readonly Said[] }
export type Segment = { name: string; pieces: readonly Piece[] }
export type Script = { name: string; segments: readonly Segment[]; code: number }

const relayLine = (line: RelayLine): unknown => line
const update = (sessionUpdate: Record<string, unknown>): unknown => ({ sessionId: SESSION, update: sessionUpdate })
export const titleOf = (id: string) => `run ${id}`

export const session = (): Piece => ({
  lines: [relayLine({ relay: 'session', sessionId: SESSION, cwd: '/repo' }), relayLine({ relay: 'steered' })],
  said: [],
})

export const text = (said: string, message: string): Piece => ({
  lines: [update({ sessionUpdate: 'agent_message_chunk', messageId: message, content: { type: 'text', text: said } })],
  said: [{ kind: 'text', text: said, message }],
})

export const callStart = (id: string): Piece => ({
  lines: [update({ sessionUpdate: 'tool_call_update', toolCallId: id, title: titleOf(id), kind: 'execute', status: 'in_progress' })],
  said: [{ kind: 'call', id, title: titleOf(id) }],
})

export const callEnd = (id: string, output: string, failed = false): Piece => ({
  lines: [update({ sessionUpdate: 'tool_call_update', toolCallId: id, status: failed ? 'failed' : 'completed', rawOutput: output })],
  said: [{ kind: 'end', id, output, failed }],
})

export const promptEnd = (): Piece => ({
  lines: [
    update({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: { outputTokens: 1 } }),
    relayLine({ relay: 'done', stopReason: 'end_turn' }),
  ],
  said: [],
})

export const relayError = (message: string): Piece => ({
  lines: [relayLine({ relay: 'error', message }), relayLine({ relay: 'done', stopReason: null })],
  said: [],
})

export const segment = (name: string, ...pieces: Piece[]): Segment => ({ name, pieces })

export type Relay = {
  open(): void
  readonly opened: number
  readonly pulled: number
  readonly over: boolean
}

export function relay(on: On, script: Script): Relay {
  let opened = 0
  let pulled = 0
  let over = false
  let gate: (() => void) | undefined
  child(on, async function* (_, _e, next) {
    for (const [k, part] of script.segments.entries()) {
      if (k >= opened) {
        const isOpen = await new Promise<boolean>((resolve) => {
          if (next.signal.aborted) return resolve(false)
          next.signal.addEventListener('abort', () => resolve(false), { once: true })
          gate = () => resolve(true)
        })
        gate = undefined
        if (!isOpen) {
          over = true
          return { value: { code: null, signal: 'SIGTERM' } }
        }
      }
      pulled = k + 1
      yield { stream: 'stdout' as const, text: `${part.pieces.flatMap((p) => p.lines.map((l) => JSON.stringify(l))).join('\n')}\n` }
    }
    over = true
    return { value: { code: script.code, signal: null } }
  })
  return {
    open() {
      opened += 1
      gate?.()
    },
    get opened() {
      return opened
    },
    get pulled() {
      return pulled
    },
    get over() {
      return over
    },
  }
}

export const STOPPER: Plugin = {
  name: 'stopper',
  tier: 'prepend',
  register(on) {
    on('turn.step', async function* ($, e, next) {
      const inner = next(e)
      const stop = $.clock.sleep(1).then(() => 'stop' as const)
      for (;;) {
        const r = await Promise.race([inner.next(), stop])
        if (r === 'stop')
          return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: null }
        if (r.done) return r.value
        yield r.value
      }
    })
    on('tool.call', { tool: 'mcp__plugin_via_step__step' as 'Bash' }, async ($, e, next) =>
      Promise.race([next(e), $.clock.sleep(1).then(() => ({ result: 'stopped' }) as never)]),
    )
  },
}
