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
    ports: { name: h.name, interrupted: () => {}, used: () => {}, route: () => [] },
    parse,
    block: 0,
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

const DROPPED: readonly Piece[] = [
  { stream: 'stdout', text: 'session:s1\n' },
  { stream: 'stderr', text: 'Timeout, server box not responding.' },
]
const STILL_THERE = 'fake may still be working there, and a follow-up starts a second run beside it: check that machine first.'

test('a host run whose ssh connection is lost says so, and that the harness may still be working there', async () => {
  const { result } = await drive(feedOf(DROPPED, { code: 255, signal: null }), host({ where: 'box in /w' }))
  expect(result.signed).toContain('The ssh connection to box in /w failed.\nTimeout, server box not responding.')
  expect(result.signed).toContain(STILL_THERE)
})

test('an interrupt pending when the connection is lost is reported undelivered, and starts no new run', async () => {
  const h = host({ where: 'box', interrupt: () => 'do X', undelivered: () => 'Not delivered: do X' })
  const { items, result } = await drive(feedOf(DROPPED, { code: 255, signal: null }), h)
  expect(result.next).toBeUndefined()
  expect(result.signed).toContain('Not delivered: do X')
  expect(items.some((i) => 'kind' in i && i.kind === 'text' && i.text.includes('▸ interrupted'))).toBe(false)
})

test('a harness on a host that itself exits with 255 is not taken for a lost connection', async () => {
  const pieces: readonly Piece[] = [
    { stream: 'stdout', text: 'session:s1\n' },
    { stream: 'stderr', text: 'acp relay: the harness exited with 255\n' },
  ]
  const { result } = await drive(feedOf(pieces, { code: 255, signal: null }), host({ where: 'box' }))
  expect(result.signed).toContain('fake exited with 255.')
  expect(result.signed).not.toContain('may still be working')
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

async function atLimit(pieces: readonly Piece[]): Promise<string> {
  let limit = () => {}
  async function* hung(): AsyncGenerator<Piece, Exit> {
    yield* pieces
    limit()
    return await new Promise<never>(() => {})
  }
  const feed: Feed = Object.assign(hung(), { result: new Promise<Exit>(() => {}) })
  const after = (ms: number, wake: () => void) => {
    if (ms === 30 * 60_000) limit = wake
    return { cancel: () => {} }
  }
  return (await drive(feed, host({ after }))).result.signed
}

const STOPPED_AT_LIMIT = 'fake ran past 30 minutes and was stopped.'
const LONG = `${'x'.repeat(15_000)}${'y'.repeat(2000)}`

test('a run stopped at the limit with no answer shows what the harness printed on stderr', async () => {
  const signed = await atLimit([{ stream: 'stderr', text: '\u001b[33mwaiting for login… code ABCD\u001b[0m\n' }])
  expect(signed).toBe(`${STOPPED_AT_LIMIT}\n\nfake's stderr:\nwaiting for login… code ABCD`)
})

test('a run stopped at the limit with an answer leaves stderr out', async () => {
  const signed = await atLimit([
    { stream: 'stderr', text: 'debug noise\n' },
    { stream: 'stdout', text: 'text:half an answer\n' },
  ])
  expect(signed).toBe(`half an answer\n\n${STOPPED_AT_LIMIT}`)
})

test('a run stopped at the limit with nothing on stderr says only that it was stopped', async () => {
  expect(await atLimit([{ stream: 'stderr', text: '\u001b[0m\n' }])).toBe(STOPPED_AT_LIMIT)
})

test('a long stderr shows only its last 2000 characters, at the limit and on a failed exit', async () => {
  const pieces = [{ stream: 'stderr' as const, text: LONG }]
  const shown = `…${'y'.repeat(2000)}`
  expect(await atLimit(pieces)).toBe(`${STOPPED_AT_LIMIT}\n\nfake's stderr:\n${shown}`)
  const failed = await drive(feedOf(pieces, { code: 1, signal: null }), host())
  expect(failed.result.signed).toBe(`fake exited with 1.\n${shown}`)
})

test('a refused model at the start of a long stderr still names the nearest', async () => {
  const h = host({ nearest: () => ['gpt-5'] })
  const { result } = await drive(
    feedOf([{ stream: 'stderr', text: `unknown model gtp-5\n${LONG}` }], { code: 1, signal: null }),
    h,
    'gtp-5',
  )
  expect(result.signed).toBe(`fake exited with 1.\n…${'y'.repeat(2000)}\nDid you mean gpt-5?`)
})
