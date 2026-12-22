import { expect, mock, test } from 'claude-code/testing'
import { pi } from '../hooks/harness/adapters/pi'
import { run as runHook } from '../hooks/run/run'
import { heldProcess, STOP } from './child'
import { arrange, hang, lines, run, runTurn, type Spawn, split, testWorld } from './helpers'

const SEND_LIMIT = 4 * 1024 * 1024
const bytes = (text: string) => new TextEncoder().encode(text).length

test('a run that ends on its own sends only the request line, then ends its stdin and neither signals nor closes it', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await run($)
  expect(result.answer).toContain('all done')
  expect(spawns[0]?.lines).toEqual([JSON.stringify('go')])
  expect(spawns[0]?.ended).toBe(true)
  expect(spawns[0]?.signals).toEqual([])
  expect(spawns[0]?.closed).toBe(false)
})

test(
  'a request over 4 MiB goes in sends of at most 4 MiB, no character cut, and a steer sent meanwhile lands whole after it',
  { options: { timeoutMinutes: 1 } },
  async ($, on) => {
    const clock = mock.clock(on)
    const spawns: Spawn[] = []
    let steer: Promise<unknown> | undefined
    const sending = () => {
      steer ??= $.tool.call({ tool: 'SendMessage', to: 'a1', message: 'also do B', tool_use_id: 't' })
      return undefined
    }
    hang(on, spawns, undefined, undefined, undefined, { sending })
    const prompt = `${'a'.repeat(1_398_099)}🙂${'é'.repeat(2_000_000)}`
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: prompt })
    const pending = runTurn($)
    await clock.settle()
    await steer
    const sends = spawns[0]?.sends ?? []
    expect(sends.length).toBeGreaterThan(2)
    expect(sends.every((piece) => bytes(piece) <= SEND_LIMIT)).toBe(true)
    expect(sends.some((piece) => /[\ud800-\udbff]$/.test(piece))).toBe(false)
    expect(spawns[0]?.input).toBe(prompt)
    expect(spawns[0]?.lines?.slice(1)).toEqual([JSON.stringify('also do B')])
    await clock.advance(60 * 1000)
    await pending
    expect(spawns[0]?.lines?.at(-1)).toBe(STOP)
  },
)

test('a read that fails ends the run with that failure, and the relay is asked to stop, then stopped', async () => {
  const sent: string[] = []
  const used: string[] = []
  const world = testWorld({ adapters: new Map([['pi', pi]]) })
  const $ = {
    env: { get: async () => undefined },
    clock: {
      after: (ms: number, wake: () => void) => {
        if (ms === 3000) wake()
        return { cancel: () => {} }
      },
    },
    process: {
      open: async () => ({ token: 'child-1' }),
      send: async ({ text }: { text: string }) => {
        sent.push(text)
      },
      read: async () => {
        throw new Error('the stream failed')
      },
      end: async () => {
        used.push('end')
      },
      signal: async ({ signal }: { signal: string }) => {
        used.push(signal)
      },
      close: async () => {
        used.push('close')
      },
    },
    plugin: { root: '/' },
  } as unknown as Parameters<typeof runHook>[2]
  const input = { agentId: 'a1', choice: {}, prompt: 'go', signal: new AbortController().signal, mode: 'default' as const }
  const stream = runHook(world, pi, $, { ...input, installed: '/pi', save: async () => {} } as never)
  for (;;) {
    const next = await stream.next()
    if (next.done) {
      expect(next.value.signed).toContain('Error: the stream failed')
      break
    }
  }
  expect(sent).toEqual([`${JSON.stringify('go')}\n`, `${STOP}\n`])
  expect(used).toEqual(['SIGTERM', 'close'])
})

test('output that comes as bytes split inside a character reads as the character', async () => {
  const text = lines.replace('"text":"done"', '"text":"doné"')
  const encoded = new TextEncoder().encode(text)
  const cut = encoded.indexOf(0xc3) + 1
  const base64 = (part: Uint8Array) => btoa(String.fromCharCode(...part))
  const world = testWorld({ adapters: new Map([['pi', pi]]) })
  const $ = {
    env: { get: async () => undefined },
    clock: { after: () => ({ cancel: () => {} }) },
    process: heldProcess(async function* () {
      yield { stream: 'stdout', base64: base64(encoded.slice(0, cut)) }
      yield { stream: 'stdout', base64: base64(encoded.slice(cut)) }
    }),
    plugin: { root: '/' },
  } as unknown as Parameters<typeof runHook>[2]
  const input = { agentId: 'a1', choice: {}, prompt: 'go', signal: new AbortController().signal, mode: 'default' as const }
  const stream = runHook(world, pi, $, { ...input, installed: '/pi', save: async () => {} } as never)
  for (;;) {
    const next = await stream.next()
    if (next.done) {
      expect(next.value.signed).toContain('all doné')
      return
    }
  }
})
