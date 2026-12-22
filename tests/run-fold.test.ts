import { expect, test } from 'claude-code/testing'
import type { Norm } from '../hooks/harness/core/norm'
import type { Mark } from '../hooks/run/core/jobs'
import { closeOpen, runState, take } from '../hooks/run/core/run-state'
import type { StepChunk } from '../hooks/run/core/step'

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

function events(seed: number): Norm[] {
  const r = random(seed)
  const pick = (n: number) => Math.floor(r() * n)
  return Array.from({ length: 60 }, (_, i): Norm => {
    const x = r()
    if (x < 0.2) return { k: 'text', t: `t${i} ` }
    if (x < 0.27) return { k: 'thinking', t: `h${i}` }
    if (x < 0.32) return { k: 'message' }
    if (x < 0.47) return { k: 'call', id: `c${pick(6)}`, kind: 'execute', title: `call ${i}` }
    if (x < 0.62) return { k: 'called', id: `c${pick(8)}`, output: `out ${i}`, failed: r() < 0.3 }
    if (x < 0.67) return { k: 'interrupted' }
    if (x < 0.72) return { k: 'plan', entries: [{ content: `step ${pick(3)}`, status: 'pending' }] }
    if (x < 0.76) return { k: 'told', t: `told ${i}` }
    if (x < 0.8) return { k: 'tool', t: `tool ${i}` }
    if (x < 0.85) return { k: 'usage', usage: { input: i, output: i, cacheRead: 0, cacheWrite: 0 } }
    if (x < 0.9) return { k: 'error', message: `e${i}` }
    if (x < 0.95) return { k: 'steered' }
    return { k: 'model', name: `m${pick(2)}` }
  })
}

type Folded = { items: (StepChunk | Mark)[]; interrupts: number; input: Norm[] }

function fold(seed: number): Folded {
  const s = runState(0)
  let interrupts = 0
  const input = events(seed)
  const items = input.flatMap((event) =>
    take(s, { name: 'fake', interrupted: () => (interrupts += 1), used: () => {}, route: () => [] }, event),
  )
  return { items: [...items, ...closeOpen(s, 'end')], interrupts, input }
}

const seeds = Array.from({ length: 300 }, (_, i) => i + 1)

test('a folded run ends only calls it started, each once, and ends every call still open when it closes', () => {
  for (const seed of seeds) {
    const open = new Set<string>()
    for (const item of fold(seed).items) {
      if (!('kind' in item) || (item.kind !== 'call-start' && item.kind !== 'call-end')) continue
      if (item.kind === 'call-start') open.add(item.id)
      else {
        expect(open.has(item.id)).toBe(true)
        open.delete(item.id)
      }
    }
    expect([...open]).toEqual([])
  }
})

test('an interrupt ends every open call as failed and tells the host once', () => {
  for (const seed of seeds) {
    const { input, interrupts } = fold(seed)
    expect(interrupts).toBe(input.filter((e) => e.k === 'interrupted').length)
    const s = runState(0)
    const ports = { name: 'fake', interrupted: () => {}, used: () => {}, route: () => [] }
    const open = new Set<string>()
    for (const event of input) {
      const out = take(s, ports, event)
      for (const item of out)
        if ('kind' in item && item.kind === 'call-start') open.add(item.id)
        else if ('kind' in item && item.kind === 'call-end') open.delete(item.id)
      if (event.k === 'interrupted') {
        expect([...open]).toEqual([])
        for (const item of out)
          if ('kind' in item && item.kind === 'call-end') expect(item).toMatchObject({ output: 'interrupted', failed: true })
      }
    }
  }
})

test('a folded run says all its text, in order', () => {
  for (const seed of seeds) {
    const { items, input } = fold(seed)
    const texts = items.flatMap((item) => ('kind' in item && item.kind === 'text' ? [item.text] : []))
    expect(texts).toEqual(input.flatMap((e) => (e.k === 'text' || e.k === 'tool' ? [e.t] : [])))
  }
})

test('a folded run starts a new block when the kind changes or after a call or a new message, and only then', () => {
  for (const seed of seeds) {
    const s = runState(0)
    const ports = { name: 'fake', interrupted: () => {}, used: () => {}, route: () => [] }
    let last: { kind: string; index: number } | undefined
    let boundary = false
    for (const event of events(seed).filter((e) => e.k !== 'steered')) {
      if (event.k === 'message') boundary = true
      for (const item of take(s, ports, event)) {
        if ('kind' in item && item.kind === 'call-start') boundary = true
        if (!('kind' in item) || (item.kind !== 'text' && item.kind !== 'thinking')) continue
        const fresh = last === undefined || boundary || item.kind !== last.kind
        expect(item.index).toBe(last === undefined ? 0 : fresh ? last.index + 1 : last.index)
        last = { kind: item.kind, index: item.index }
        boundary = false
      }
    }
  }
})
