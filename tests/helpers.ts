import type { AgentInfo, SessionMessage, TurnStepChunk, TurnStepInput } from 'claude-code'
import { expect, mock, type TestBody } from 'claude-code/testing'
import type { AgentRecord } from '../hooks/agents/record'
import type { World } from '../hooks/world'
import { type ChildOptions, child, type Spawn } from './child'
import { Versioned } from './store'

type TestDollar = Parameters<TestBody>[0]
export type TestOn = Parameters<TestBody>[1]

export const agentInfo = (
  agent: Pick<AgentInfo, 'id' | 'description' | 'type'> &
    Partial<Pick<AgentInfo, 'effort' | 'cwd' | 'startTime' | 'parentId' | 'taskStatus'>>,
): AgentInfo => {
  const info = {
    status: 'running' as const,
    kind: 'local_agent' as const,
    taskStatus: 'running' as const,
    label: agent.description,
    startTime: 0,
    cwd: '/repo',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...agent,
  }
  return info
}
export const STEP = { turnId: 't1', index: 0, model: 'haiku', messageCount: 1, agentId: 'a1' }
export const ROOT = new URL('..', (import.meta as ImportMeta & { url: string }).url).pathname.replace(/\/$/, '')
export const STUB = {
  name: 'stub',
  bin: 'stub',
  about: 'stub CLI agent.',
  readOnly: 'none',
  thinking: ['low', 'high'],
  defaultModel: false,
} as const
export type { Spawn }
export type Write = { path: string; text: string }
const PI_SESSION = 'pi-a1'
const chunk = (text: string) => ({
  sessionId: PI_SESSION,
  update: { content: { type: 'text', text }, messageId: 'msg_1', sessionUpdate: 'agent_message_chunk' },
})
const EVENTS = [
  { relay: 'session', sessionId: PI_SESSION, cwd: '/repo' },
  { relay: 'model', name: 'openrouter/kimi' },
  { relay: 'steered' },
  chunk('all '),
  chunk('done'),
  { sessionId: PI_SESSION, update: { sessionUpdate: 'usage_update', used: 3, size: 200_000 } },
  { sessionId: PI_SESSION, update: { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage: { outputTokens: 4 } } },
  { relay: 'done', stopReason: 'end_turn' },
]

export async function run($: TestDollar, step: TurnStepInput = STEP) {
  const chunks: TurnStepChunk[] = []
  const stream = $.turn.step(step)
  for (;;) {
    const step = await stream.next()
    if (step.done) return { chunks, result: step.value }
    chunks.push(step.value)
  }
}

export async function runTurn($: TestDollar, step: TurnStepInput = STEP) {
  const chunks: TurnStepChunk[] = []
  const calls: unknown[] = []
  for (let index = step.index; ; index += 1) {
    const done = await run($, { ...step, index })
    chunks.push(...done.chunks)
    const tool = done.chunks.find((c) => c.kind === 'tool')
    if (done.result.stopReason !== 'tool_use' || tool?.kind !== 'tool' || tool.name !== 'mcp__plugin_via_step__step')
      return { chunks, result: done.result, calls }
    const input = done.chunks.find((c) => c.kind === 'input')
    const args = input?.kind === 'input' ? (JSON.parse(input.json) as Record<string, unknown>) : {}
    calls.push(await $.tool.call({ tool: tool.name, tool_use_id: tool.id, ...args } as never))
  }
}

export type PiChoice = {
  readonly model?: string
  readonly thinking?: string
  readonly tools?: string
  readonly session?: string
  readonly peer?: true
}
const PI_READ_TOOLS = new Set(['read', 'grep', 'find', 'ls'])

export function expectPiSpawn(spawn: Spawn | undefined, root: string, choice: PiChoice = {}) {
  const readOnly = choice.tools ? choice.tools.split(',').every((tool) => PI_READ_TOOLS.has(tool.trim())) : false
  expect(spawn?.argv).toEqual(['node', `${root}/relay/relay.mjs`, '--', 'node', PI_ENTRY])
  expect(spawn?.env).toEqual({
    RELAY_POLICY: readOnly ? 'deny' : 'ask',
    RELAY_STEER: 'steering',
    RELAY_DIALOGS: 'pi-ui-',
    RELAY_LOGIN: 'pi auth login <provider>',
    RELAY_FILES: `${DATA}/files/pi-a1`,
    PI_SKIP_VERSION_CHECK: '1',
    ...(choice.peer ? { RELAY_PEER: '1' } : {}),
    ...(choice.peer || choice.tools ? { PI_ACP_PI_COMMAND: `${root}/relay/pi-tools.sh` } : {}),
    ...(choice.session ? { RELAY_SESSION: choice.session } : {}),
    ...(choice.model ? { RELAY_MODEL: choice.model } : {}),
    ...(choice.thinking ? { RELAY_CONFIG: JSON.stringify({ thought_level: choice.thinking }) } : {}),
    ...(choice.tools
      ? {
          VIA_PI_TOOLS: choice.tools,
          ...(readOnly ? { VIA_PI_NA: '1' } : {}),
        }
      : {}),
  })
}

export const ENV = { TMPDIR: '/tmp', HOME: '/home/u' }

export type Writes = Write[] | 'reject' | ((write: Write) => Promise<void>)

export function bottom(
  on: TestOn,
  writes?: Writes,
  env: Record<string, string> = ENV,
  version = NODE.stdout,
  effort?: AgentInfo['effort'],
  agents: () => readonly AgentInfo[] = () => [
    agentInfo({ id: 'a1', description: 'x', type: 'via:pi', ...(effort === undefined ? {} : { effort }) }),
  ],
) {
  mock.env(on, env)
  on('agent.list', () => ({ value: [...agents()] }))
  on('fs.write', (_, e) => {
    if (writes === 'reject') throw new Error('EROFS')
    if (typeof writes === 'function') return writes({ path: e.path, text: e.text }).then(() => ({ value: undefined }))
    writes?.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e, next) => next(e))
  node(on, version, env.HOME || env.USERPROFILE ? DATA : null)
  return agentStore(on, { a1: { harness: 'pi' } })
}

export const NODE = { exitCode: 0, stdout: '26.12.1 strip\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
export function node(on: TestOn, version = NODE.stdout, data: string | null = DATA) {
  on('process.run', (_, e, next) => (e.argv[0] === 'node' ? { value: { ...NODE, stdout: version } } : next(e)))
  on('fs.stat', (_, e, next) =>
    e.path === PI_ENTRY || e.path === PI_MARK ? { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } } : next(e),
  )
  pinned(on)
  pluginData(on, data)
}

export const DATA = '/home/u/.claude/plugins/data/via-inline'
const PI_PIN = '0.0.36'
const PI_INSTALL = `${DATA}/acp/pi-acp-${PI_PIN}`
const PI_ENTRY = `${PI_INSTALL}/node_modules/pi-acp/dist/index.js`
const PI_MARK = `${PI_INSTALL}/installed`
export function pluginData(on: TestOn, data: string | null = DATA) {
  on('process.hookEnv', () => {
    if (data === null) throw new Error('no plugin data folder')
    return { value: { CLAUDE_PLUGIN_DATA: data } }
  })
}

const PINNED = JSON.stringify({ packages: { 'node_modules/@agentclientprotocol/codex-acp': { version: '9.4.2' } } })
const PI_PINNED = JSON.stringify({ packages: { 'node_modules/pi-acp': { version: PI_PIN } } })
export function pinned(on: TestOn) {
  on('fs.read', (_, e, next) =>
    e.path.endsWith('/relay/codex-acp/package-lock.json')
      ? { value: PINNED }
      : e.path.endsWith('/relay/pi-acp/package-lock.json')
        ? { value: PI_PINNED }
        : next(e),
  )
}

export function arrange(
  on: TestOn,
  spawns: Spawn[],
  pieces: { stream: 'stdout' | 'stderr'; text: string }[],
  code = 0,
  rows: SessionMessage[] = [],
  writes?: Write[] | 'reject',
  version = NODE.stdout,
  effort?: AgentInfo['effort'],
) {
  const store = bottom(on, writes, ENV, version, effort)
  on('session.messages', () => ({ value: rows }))
  child(on, async function* (_, e) {
    spawns.push(e)
    yield* pieces
    return { value: { code, signal: null } }
  })
  return store
}

export const split = (text: string) => [
  { stream: 'stdout' as const, text: text.slice(0, 40) },
  { stream: 'stdout' as const, text: text.slice(40) },
]
export const lines = `${EVENTS.map((e) => JSON.stringify(e)).join('\n')}\n`

const HALF = [
  { relay: 'session', sessionId: PI_SESSION },
  { relay: 'model', name: 'openrouter/kimi' },
  { relay: 'steered' },
  chunk('half an answer'),
]

export function hang(
  on: TestOn,
  spawns: Spawn[],
  writes?: Writes,
  env: Record<string, string> = ENV,
  events: unknown[] = HALF,
  options: ChildOptions = {},
) {
  const store = bottom(on, writes, env)
  on('session.messages', () => ({ value: [] }))
  child(
    on,
    async function* (_, e, next) {
      spawns.push(e)
      yield { stream: 'stdout' as const, text: `${events.map((event) => JSON.stringify(event)).join('\n')}\n` }
      await new Promise<void>((resolve) => {
        if (next.signal.aborted) resolve()
        else next.signal.addEventListener('abort', () => resolve(), { once: true })
      })
      return { value: { code: 0, signal: null } }
    },
    options,
  )
  return store
}

export function hold(
  on: TestOn,
  spawns: Spawn[],
  writes: Write[],
  before: unknown[],
  after: unknown[],
  env: Record<string, string> = ENV,
  options: ChildOptions = {},
) {
  bottom(on, writes, env)
  on('session.messages', () => ({ value: [] }))
  let release!: () => void
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  child(
    on,
    async function* (_, e) {
      spawns.push(e)
      yield { stream: 'stdout' as const, text: `${before.map((event) => JSON.stringify(event)).join('\n')}\n` }
      await released
      yield { stream: 'stdout' as const, text: `${after.map((event) => JSON.stringify(event)).join('\n')}\n` }
      return { value: { code: 0, signal: null } }
    },
    options,
  )
  return { release }
}

export function testWorld(given: Partial<World> = {}): World {
  return {
    adapters: new Map(),
    defaultModel: '',
    latest: new Set(),
    timeoutMinutes: 30,
    peerMessages: false,
    raiseContextWindow: false,
    turns: new Map(),
    starting: [],
    records: new Map(),
    installs: new Map(),
    remotes: new Map(),
    others: new Set(),
    started: new Map(),
    inboxes: new Map(),
    waking: new Map(),
    messaged: new Set(),
    channels: new Map(),
    nested: new Map(),
    parents: new Map(),
    spawns: new Map(),
    tool: 'mcp__plugin_via_step__step',
    jobs: new Map(),
    calls: new Map(),
    handed: new Map(),
    peers: new Map(),
    stdins: new Map(),
    asking: new Map(),
    asked: 0,
    interactive: true,
    background: new Set(),
    ...given,
  }
}

export function agentStore(on: TestOn, records: Record<string, Partial<AgentRecord> & { harness: string }> = {}) {
  const held = new Versioned()
  for (const [id, record] of Object.entries(records)) held.set(`agent:${id}`, { handback: false, mode: 'default', ...record })
  const ours = (key: string) => key.startsWith('agent')
  on('store.get', (_, e, next) =>
    ours(e.key) ? { value: held.get(e.key), ...(e.isVersioned ? { version: held.version(e.key) } : {}) } : next(e),
  )
  on('store.set', (_, e, next) => (ours(e.key) ? { value: held.write(e.key, e.value, e.ifVersion) } : next(e)))
  on('store.delete', (_, e, next) => (ours(e.key) ? { value: held.remove(e.key, e.ifVersion) } : next(e)))
  on('store.keys', () => ({ value: [...held.keys()] }))
  return {
    record: (id: string) => held.get(`agent:${id}`) as AgentRecord | undefined,
    seed: (id: string, record: Partial<AgentRecord>) => {
      held.set(`agent:${id}`, { handback: false, mode: 'default', harness: 'pi', ...(held.get(`agent:${id}`) as object), ...record })
    },
    held,
  }
}

export const idle = (sessionId: string, stopReason = 'end_turn', usage?: Record<string, number>) => ({
  sessionId,
  update: { sessionUpdate: 'state_update', state: 'idle', stopReason, ...(usage ? { usage } : {}) },
})

export const diffContent = (path: string, oldText: string | null, newText: string) => ({
  type: 'diff',
  changes: [{ operation: oldText === null ? 'add' : 'modify', path, fileType: 'text' }],
  _meta: { 'via/v1Diff': { oldText, newText } },
})
