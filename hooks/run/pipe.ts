import type { Child, ChildPiece, EngineInterface } from 'claude-code'
import type { Exit, Feed, Piece } from './core/step'

type Process = Pick<EngineInterface, 'process'>

export type Pipe = {
  readonly token: Promise<Child | undefined>
  link: Promise<Child | undefined>
  begin(token: Promise<Child | undefined>, first: Promise<unknown>): void
}

const SEND_UNITS = Math.floor((4 * 1024 * 1024) / 3)

export function pipe(): Pipe {
  let opened: (token: Promise<Child | undefined>) => void = () => {}
  let started: (link: Promise<Child | undefined>) => void = () => {}
  const token = new Promise<Child | undefined>((resolve) => {
    opened = resolve
  })
  const link = new Promise<Child | undefined>((resolve) => {
    started = resolve
  })
  return {
    token,
    link,
    begin: (given, first) => {
      opened(given)
      started(
        first.then(
          () => given,
          () => given,
        ),
      )
    },
  }
}

function sendPieces(text: string): string[] {
  const pieces: string[] = []
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + SEND_UNITS, text.length)
    const last = text.charCodeAt(end - 1)
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1
    pieces.push(text.slice(at, end))
    at = end
  }
  return pieces
}

export async function sendText($: Process, token: Child | undefined, text: string): Promise<void> {
  if (token === undefined) throw new Error('the harness run never started')
  for (const piece of sendPieces(text)) await $.process.send({ token, text: piece })
}

export function sendLine($: Process, line: Pipe, text: string): Promise<void> {
  const previous = line.link
  const sent = previous.then((token) => sendText($, token, `${text}\n`))
  line.link = sent.then(
    () => previous,
    () => previous,
  )
  return sent
}

export async function endInput($: Process, line: Pipe): Promise<void> {
  const token = await line.token
  if (token !== undefined) await $.process.end({ token }).catch(() => {})
}

export async function terminate($: Process, line: Pipe): Promise<void> {
  const token = await line.token
  if (token === undefined) return
  await $.process.signal({ token, signal: 'SIGTERM', to: 'child' }).catch(() => {})
  await $.process.close({ token }).catch(() => {})
}

type Stream = Piece['stream']
type Held = Record<Stream, Uint8Array>

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

function whole(bytes: Uint8Array): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
    const byte = bytes[bytes.length - back] ?? 0
    if ((byte & 0xc0) === 0x80) continue
    const size = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1
    return size > back ? bytes.length - back : bytes.length
  }
  return bytes.length
}

function textOf(held: Held, piece: Exclude<ChildPiece, { exit: unknown }>): string {
  const before = held[piece.stream]
  if (!('base64' in piece)) {
    held[piece.stream] = new Uint8Array(0)
    return (before.length > 0 ? new TextDecoder().decode(before) : '') + piece.text
  }
  const added = bytesOf(piece.base64)
  const bytes = new Uint8Array(before.length + added.length)
  bytes.set(before)
  bytes.set(added, before.length)
  const cut = whole(bytes)
  held[piece.stream] = bytes.slice(cut)
  return new TextDecoder().decode(bytes.slice(0, cut))
}

async function* reading($: Process, opening: Promise<Child>, ended: (exit: Exit) => void): AsyncGenerator<Piece, Exit> {
  const token = await opening
  const held: Held = { stdout: new Uint8Array(0), stderr: new Uint8Array(0) }
  for (;;) {
    const piece: ChildPiece = await $.process.read({ token })
    if ('exit' in piece) {
      ended(piece.exit)
      return piece.exit
    }
    const text = textOf(held, piece)
    if (text) yield { stream: piece.stream, text }
  }
}

export function feedOf($: Process, opening: Promise<Child>): Feed {
  let ended: (exit: Exit) => void = () => {}
  const result = new Promise<Exit>((resolve) => {
    ended = resolve
  })
  return Object.assign(reading($, opening, ended), { result })
}
