import { expect, mock, test } from 'claude-code/testing'
import type { Norm } from '../hooks/harness/core/norm'
import { type EngineHost, engine, type RunResult } from '../hooks/run/core/engine'
import type { Mark } from '../hooks/run/core/jobs'
import type { Exit, Feed, Piece, StepChunk } from '../hooks/run/core/step'

function feedOf(pieces: readonly Piece[], exit: Exit): Feed {
  async function* lines(): AsyncGenerator<Piece, Exit> {
    yield* pieces
    return exit
  }
  return Object.assign(lines(), { result: Promise.resolve(exit) })
}

function host(
  over: Partial<EngineHost> = {},
): EngineHost & { readonly closed: ('limit' | 'abort' | undefined)[]; readonly saved: string[] } {
  const closed: ('limit' | 'abort' | undefined)[] = []
  const saved: string[] = []
  return {
    name: 'fake',
    timeoutMinutes: 30,
    after: () => ({ cancel: () => {} }),
    save: async (session) => {
      saved.push(session)
    },
    answer: () => {},
    failPeers: () => {},
    listPeers: () => {},
    close: async (stopped) => {
      closed.push(stopped)
    },
    interrupt: () => undefined,
    askStop: async () => false,
    endInput: async () => {},
    terminate: async () => {},
    steersLeft: () => [],
    undelivered: () => undefined,
    nearest: () => [],
    closed,
    saved,
    ...over,
  }
}

const parse = (line: string): Norm[] => {
  if (line === '') return []
  const [k, rest = ''] = line.split(':')
  if (k === 'session') return [{ k: 'session', id: rest }]
  return [{ k: 'text', t: rest }]
}

async function drive(feed: Feed, h: EngineHost, model?: string): Promise<{ items: (StepChunk | Mark)[]; result: RunResult }> {
  const run = engine(feed, h, {
    ports: { name: h.name, interrupted: () => {}, route: () => [] },
    parse,
    block: 0,
    session: undefined,
    prompt: 'hi',
    model,
    models: [],
    signal: new AbortController().signal,
  })
  const items: (StepChunk | Mark)[] = []
  for (;;) {
    const next = await run.next()
    if (next.done) return { items, result: next.value }
    items.push(next.value)
  }
}

test('the engine runs a turn for any host: it reads the feed into steps, saves the session, closes once and signs the answer', async () => {
  const h = host()
  const { items, result } = await drive(
    feedOf(
      [
        { stream: 'stdout', text: 'session:s1\ntext:Hello' },
        { stream: 'stdout', text: ' there\n' },
      ],
      { code: 0, signal: null },
    ),
    h,
  )
  expect(items.flatMap((i) => ('kind' in i && i.kind === 'text' ? [i.text] : []))).toEqual([
    'Hello there',
    '\n\n— answered by fake, model not reported',
  ])
  expect(result).toMatchObject({ aborted: false, signed: 'Hello there\n\n— answered by fake, model not reported' })
  expect(h.saved).toEqual(['s1'])
  expect(h.closed).toEqual([undefined])
})

test('a feed that exits with an error gives the exit code and stderr as the answer', async () => {
  const h = host()
  const { result } = await drive(feedOf([{ stream: 'stderr', text: '\u001b[31mboom\u001b[0m' }], { code: 2, signal: null }), h)
  expect(result.signed).toBe('fake exited with 2.\nboom')
  expect(h.closed).toEqual([undefined])
})

test('a refused model names the nearest the host knows', async () => {
  const h = host({ nearest: (model) => (model === 'gtp-5' ? ['gpt-5'] : []) })
  const { result } = await drive(feedOf([{ stream: 'stderr', text: 'unknown model gtp-5' }], { code: 1, signal: null }), h, 'gtp-5')
  expect(result.signed).toBe('fake exited with 1.\nunknown model gtp-5\nDid you mean gpt-5?')
})

test('a stop the host never confirms still ends the run 3 s after the limit, not later', async (_, on) => {
  const clock = mock.clock(on)
  async function* silent(): AsyncGenerator<Piece, Exit> {
    yield* []
    return await new Promise<never>(() => {})
  }
  const feed: Feed = Object.assign(silent(), { result: new Promise<Exit>(() => {}) })
  const after = (ms: number, wake: () => void) => {
    let live = true
    void clock.sleep(ms).then(() => live && wake())
    return { cancel: () => (live = false) }
  }
  let terminated = 0
  const h = host({
    after,
    askStop: () => new Promise<boolean>(() => {}),
    terminate: async () => {
      terminated += 1
    },
  })
  let finished = false
  const done = drive(feed, h).then((outcome) => {
    finished = true
    return outcome
  })
  await clock.settle()
  await clock.advance(30 * 60 * 1000)
  await clock.advance(2999)
  expect(finished).toBe(false)
  expect(terminated).toBe(0)
  await clock.advance(1)
  expect(finished).toBe(true)
  await done
  expect(terminated).toBe(1)
  expect(h.closed).toEqual(['limit'])
})
