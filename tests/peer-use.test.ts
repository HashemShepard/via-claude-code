import { expect, test } from 'claude-code/testing'
import type { Norm } from '../hooks/harness/core/norm'
import { peerUse } from '../hooks/run/core/peer'

type Peer = Extract<Norm, { k: 'peer' }>

function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const PIECES = ['a', 'Z', ' ', '.', 'é', '😀', '你', '\t']
const BREAKS = ['\n', '\r\n']

const pieceOf = (r: () => number) =>
  r() < 0.02 ? (BREAKS[Math.floor(r() * BREAKS.length)] ?? '') : (PIECES[Math.floor(r() * PIECES.length)] ?? '')

function textOf(r: () => number): string {
  const length = Math.floor(r() * 3) === 0 ? Math.floor(r() * 4) : Math.floor(r() * 150)
  return Array.from({ length }, () => pieceOf(r)).join('')
}

const filled = (r: () => number) => `${PIECES[Math.floor(r() * 4)] ?? 'a'}${textOf(r)}`

function peerOf(seed: number): Peer {
  const r = random(seed)
  return { k: 'peer', id: `p${seed}`, to: filled(r), message: r() < 0.5 ? filled(r) : textOf(r) || 'a' }
}

const SEEDS = Array.from({ length: 400 }, (_, seed) => seed)
const firstLine = (text: string) =>
  text
    .split(/\r?\n/)
    .find((line) => line.trim() !== '')
    ?.trim() ?? ''
const blank = (text: string) => text.trim() === ''

test('a message with a recipient and some text is a SendMessage carrying both unchanged', () => {
  for (const peer of SEEDS.map(peerOf)) {
    const use = peerUse(peer)
    expect(use).toMatchObject({ name: 'SendMessage', input: { to: peer.to, message: peer.message } })
  }
})

test("a message's summary is its first line with text, trimmed and cut to 60 characters, never empty or broken", () => {
  const peers = [...SEEDS.map(peerOf), { k: 'peer' as const, id: 'lead', to: 'main', message: '\n  \r\n\tHere is the plan\nstep one' }]
  for (const peer of peers.filter((each) => !blank(each.message))) {
    const use = peerUse(peer)
    const summary = use.input.summary
    const line = [...firstLine(peer.message)]
    expect(summary).toBe(line.slice(0, 60).join(''))
    expect(summary).not.toBe('')
    expect(summary).not.toMatch(/[\r\n]|[\ud800-\udbff](?![\udc00-\udfff])/)
  }
})
