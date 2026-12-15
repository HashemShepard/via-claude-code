import type { TestBody } from 'claude-code/testing'

type On = Parameters<TestBody>[1]
type Piece = { stream: 'stdout' | 'stderr'; text: string }
type Exit = { code: number | null; signal: string | null }

export type Spawn = {
  argv: string[]
  input: string | undefined
  env?: Record<string, string>
  lines?: string[]
  sends?: string[]
  ended?: boolean
  signals?: string[]
  closed?: boolean
}

export type Body = (hooks: unknown, e: Spawn, next: { signal: AbortController['signal'] }) => AsyncGenerator<Piece, { value: Exit }>

export type ChildOptions = {
  sending?: (text: string) => Promise<void> | undefined
  ending?: () => Promise<void>
  stubborn?: boolean
  onLine?: (line: string, spawn: Spawn) => void
}

type Held = {
  spawn: Spawn
  text: string
  abort: AbortController
  started: Promise<void>
  start: () => void
  gen?: AsyncGenerator<Piece, { value: Exit }>
  exited: boolean
}

export const STOP = JSON.stringify({ stop: true })

export function child(on: On, body: Body, options: ChildOptions = {}): Spawn[] {
  const opened: Held[] = []
  const spawns: Spawn[] = []
  const tokens = new Map<string, Held>()
  const heldOf = (token: string, argv: readonly string[]): Held => {
    const known = tokens.get(token)
    if (known !== undefined) return known
    const free = opened.find((held) => ![...tokens.values()].includes(held) && held.spawn.argv.join('\0') === argv.join('\0'))
    if (free === undefined) throw new Error(`no child opened for ${argv.join(' ')}`)
    tokens.set(token, free)
    return free
  }
  const stop = (held: Held) => {
    if (!options.stubborn) held.abort.abort()
  }
  on('process.open', (_, e) => {
    let start = () => {}
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    const spawn: Spawn = { argv: [...e.argv], input: undefined, env: e.env, lines: [], sends: [], ended: false, signals: [], closed: false }
    spawns.push(spawn)
    opened.push({ spawn, text: '', abort: new AbortController(), started, start, exited: false })
    return { value: {} }
  })
  on('process.send', async (_, e) => {
    const held = heldOf(e.token, e.subject.argv)
    await options.sending?.(e.text)
    held.spawn.sends?.push(e.text)
    if (held.exited || held.spawn.closed) throw new Error('the child has exited')
    held.text += e.text
    const parts = held.text.split('\n')
    held.text = parts.pop() ?? ''
    for (const line of parts) {
      held.spawn.lines?.push(line)
      if (held.spawn.lines?.length === 1) {
        held.spawn.input = JSON.parse(line) as string
        held.start()
      } else if (line === STOP) stop(held)
      options.onLine?.(line, held.spawn)
    }
    return { value: undefined }
  })
  on('process.read', async (_, e) => {
    const held = heldOf(e.token, e.subject.argv)
    await held.started
    held.gen ??= body(undefined, held.spawn, { signal: held.abort.signal })
    const closed = new Promise<never>((_resolve, reject) => {
      if (held.spawn.closed) reject(new Error('closed'))
      held.abort.signal.addEventListener('abort', () => held.spawn.closed && reject(new Error('closed')), { once: true })
    })
    closed.catch(() => {})
    const step = await Promise.race([held.gen.next(), closed])
    if (!step.done) return { value: step.value }
    held.exited = true
    return { value: { exit: step.value.value } }
  })
  on('process.end', async (_, e) => {
    const held = heldOf(e.token, e.subject.argv)
    await options.ending?.()
    held.spawn.ended = true
    return { value: undefined }
  })
  on('process.signal', (_, e) => {
    const held = heldOf(e.token, e.subject.argv)
    held.spawn.signals?.push(e.signal)
    stop(held)
    return { value: undefined }
  })
  on('process.close', (_, e) => {
    const held = heldOf(e.token, e.subject.argv)
    held.spawn.closed = true
    held.abort.abort()
    return { value: undefined }
  })
  return spawns
}

export function heldProcess(start: () => AsyncGenerator<object, unknown>, closed: () => void = () => {}) {
  const children = new Map<string, AsyncGenerator<object, unknown>>()
  return {
    open: async () => {
      const token = `child-${children.size + 1}`
      children.set(token, start())
      return { token }
    },
    send: async () => {},
    end: async () => {},
    signal: async () => {},
    read: async ({ token }: { token: string }) => {
      const step = await children.get(token)?.next()
      return step === undefined || step.done ? { exit: { code: 0, signal: null } } : step.value
    },
    close: async () => closed(),
  }
}
