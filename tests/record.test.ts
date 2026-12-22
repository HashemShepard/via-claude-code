import { expect, test } from 'claude-code/testing'
import { createRecord, forgetRecord, type Records, recordOf, updateRecord } from '../hooks/agents/record'
import { Versioned } from './store'

type Engine = Parameters<typeof createRecord>[1]

type Read = (key: string, isVersioned?: boolean) => void

function memory(onRead: Read = () => undefined) {
  const held = new Versioned()
  const logged: string[] = []
  const $ = {
    store: {
      get: async (key: string, options?: { isVersioned?: true }) => {
        const value = held.read(key, options?.isVersioned)
        onRead(key, options?.isVersioned)
        return value
      },
      set: async (key: string, value: unknown, options?: { ifVersion: number }) => held.write(key, value, options?.ifVersion),
      delete: async (key: string, options?: { ifVersion: number }) => held.remove(key, options?.ifVersion),
      keys: async () => [...held.keys()],
    },
    ui: { log: (text: string) => logged.push(text) },
  }
  return { held, $: $ as unknown as Engine, logged }
}

function forgetAfterRead(key: string) {
  let armed = false
  const store = memory((read) => {
    if (!armed || read !== key) return
    armed = false
    store.held.set(key, { forgotten: true })
  })
  return { ...store, arm: () => (armed = true) }
}

test('a forget from another session that lands between the read and the write of an update stays', async () => {
  const { held, $, arm } = forgetAfterRead('agent:a1')
  const w: Records = { records: new Map() }
  await createRecord(w, $, 'a1', { harness: 'pi', handback: false, mode: 'default' })
  arm()
  await updateRecord(w, $, 'a1', { session: 's1' })
  expect(held.get('agent:a1')).toEqual({ forgotten: true })
  expect(w.records.get('a1')?.forgotten).toBe(true)
})

test('a forget from another session that lands between the read and the write of a create stays', async () => {
  const { held, $, arm } = forgetAfterRead('agent:a1')
  held.set('agent:a1', { harness: 'pi', handback: false, mode: 'default' })
  const w: Records = { records: new Map() }
  arm()
  await createRecord(w, $, 'a1', { harness: 'pi', handback: false, mode: 'auto' })
  expect(held.get('agent:a1')).toEqual({ forgotten: true })
  expect(w.records.get('a1')?.forgotten).toBe(true)
})

test('the store keeps the newest 50 agents by its own keys, with no index', async () => {
  const { held, $ } = memory()
  const w: Records = { records: new Map() }
  for (let i = 0; i < 51; i += 1) void createRecord(w, $, `a${i}`, { harness: 'pi', handback: false, mode: 'default' })
  await w.writing
  const agentKeys = [...held.keys()].filter((key) => key.startsWith('agent:'))
  expect(held.has('agent-ids')).toBe(false)
  expect(agentKeys).toHaveLength(50)
  expect(held.has('agent:a0')).toBe(false)
  expect(held.has('agent:a50')).toBe(true)
})

test('an agent created again moves to the newest place, so the next spawn does not evict it', async () => {
  const { held, $ } = memory()
  const w: Records = { records: new Map() }
  for (let i = 0; i < 50; i += 1) void createRecord(w, $, `a${i}`, { harness: 'pi', handback: false, mode: 'default' })
  void createRecord(w, $, 'a0', { harness: 'pi', handback: false, mode: 'default' })
  void createRecord(w, $, 'a50', { harness: 'pi', handback: false, mode: 'default' })
  await w.writing
  expect(held.has('agent:a0')).toBe(true)
  expect(held.has('agent:a1')).toBe(false)
})

test('a new process reads the record another process wrote, with its latest changes', async () => {
  const { $ } = memory()
  const old: Records = { records: new Map() }
  await createRecord(old, $, 'a1', { harness: 'codex', handback: true, mode: 'auto' })
  await updateRecord(old, $, 'a1', { report: 'done', handedBack: true })
  const fresh: Records = { records: new Map() }
  expect(await recordOf(fresh, $, 'a1')).toEqual({
    harness: 'codex',
    handback: true,
    mode: 'auto',
    report: 'done',
    handedBack: true,
  })
})

test('a record made while the store is read is the one given, though the store holds none', async () => {
  const w: Records = { records: new Map() }
  const made = { harness: 'pi', handback: false, mode: 'default', rebuilt: true as const }
  const { $ } = memory(() => w.records.set('a1', made))
  expect(await recordOf(w, $, 'a1')).toBe(made)
})

test('a store that refuses leaves the record in memory, and the step goes on', async () => {
  const $ = {
    store: {
      get: async () => {
        throw new Error('no store')
      },
      set: async () => {
        throw new Error('no store')
      },
      delete: async () => undefined,
      keys: async () => [],
    },
    ui: { log: (text: string) => logged.push(text) },
  } as unknown as Engine
  const logged: string[] = []
  const w: Records = { records: new Map() }
  await createRecord(w, $, 'a1', { harness: 'pi', handback: false, mode: 'default' })
  expect(await recordOf(w, $, 'a1')).toMatchObject({ harness: 'pi' })
  expect(await recordOf(w, $, 'a2')).toBeUndefined()
  expect(logged).toHaveLength(1)
  expect(logged[0]).toContain("runs in its harness's own default mode, without its last answer")
})

test('a long answer is stored by its end, so the store cannot fill; memory keeps it whole', async () => {
  const { held, $ } = memory()
  const w: Records = { records: new Map() }
  await createRecord(w, $, 'a1', { harness: 'pi', handback: false, mode: 'default' })
  const answer = `${'x'.repeat(100_000)}\n\n— answered by pi, kimi`
  await updateRecord(w, $, 'a1', { report: answer })
  const saved = (held.get('agent:a1') as { report: string }).report
  expect(saved.startsWith(answer.slice(0, 1000))).toBe(true)
  expect(saved.length).toBeLessThan(17_000)
  expect(saved.endsWith('— answered by pi, kimi')).toBe(true)
  expect(w.records.get('a1')?.report).toBe(answer)
})

test('the first write removes the keys older versions kept', async () => {
  const { held, $ } = memory()
  held.set('agents', { a0: { harness: 'pi', handback: false } })
  held.set('agent-ids', ['a0'])
  held.set('forgotten-ids', ['a0'])
  const w: Records = { records: new Map() }
  await createRecord(w, $, 'a1', { harness: 'pi', handback: false, mode: 'default' })
  expect(held.has('agents')).toBe(false)
  expect(held.has('agent-ids')).toBe(false)
  expect(held.has('forgotten-ids')).toBe(false)
})

test('forgetting an agent leaves a forgotten mark under its key, and no index or forgotten-ids list', async () => {
  const { held, $ } = memory()
  const w: Records = { records: new Map([['a1', { harness: 'pi', handback: false, mode: 'default' }]]) }
  held.set('agent:a1', { harness: 'pi', handback: false, mode: 'default' })
  await forgetRecord(w, $, 'a1')
  expect(w.records.has('a1')).toBe(false)
  expect(held.get('agent:a1')).toEqual({ forgotten: true })
  expect(held.has('agent-ids')).toBe(false)
  expect(held.has('forgotten-ids')).toBe(false)
})
