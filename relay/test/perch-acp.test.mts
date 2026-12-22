import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { created, sandbox } from './support/relay-run.mts'

const shim = fileURLToPath(new URL('../perch-acp.mjs', import.meta.url))
const fakePerch = fileURLToPath(new URL('./fake-perch.mts', import.meta.url))

type Message = {
  id?: number
  method?: string
  params?: { sessionId?: string; update?: { sessionUpdate?: string; content?: { type: string; text: string } } }
  result?: {
    sessionId?: string
    protocolVersion?: number
    agentCapabilities?: { loadSession?: boolean }
    configOptions?: Option[]
    stopReason?: string
    usage?: Record<string, number>
  }
  error?: { code: number; message: string }
}
type Option = { id: string; currentValue: string; options: { value: string }[] }

function startShim(args: string[] = ['--permission', 'take_the_wheel']) {
  const box = sandbox()
  const log = join(box.root, 'log')
  const pidFile = join(box.root, 'pid')
  const run = spawn(process.execPath, [shim, ...args], {
    cwd: box.work,
    env: { ...process.env, PERCH_BIN: fakePerch, FAKE_LOG: log, FAKE_PID: pidFile },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const messages: Message[] = []
  const printed = new EventEmitter()
  let partial = ''
  run.stdout.on('data', (data: Buffer) => {
    partial += data
    const rows = partial.split('\n')
    partial = rows.pop() ?? ''
    for (const row of rows) if (row.trim()) messages.push(JSON.parse(row) as Message)
    printed.emit('line')
  })
  const exited = new Promise<void>((resolve) => run.on('close', () => resolve()))
  let next = 0
  const replyTo = (id: number) =>
    new Promise<Message>((resolve, reject) => {
      const check = () => {
        const found = messages.find((message) => message.id === id)
        if (!found) return
        printed.off('line', check)
        resolve(found)
      }
      printed.on('line', check)
      void exited.then(() => reject(new Error('the shim ended before it answered')))
      check()
    })
  const call = (method: string, params: Record<string, unknown> = {}) => {
    next += 1
    run.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: next, method, params })}\n`)
    return replyTo(next)
  }
  const notify = (method: string, params: Record<string, unknown>) =>
    run.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
  const ran = () =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((row) => JSON.parse(row) as { argv: string[]; attribution: string; cwd: string; stdin: string })
  const open = async () => String((await call('session/new', { cwd: box.work, mcpServers: [] })).result?.sessionId)
  const ask = (sessionId: string, text: string) => call('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
  return { call, notify, ran, open, ask, box, pidFile, messages, end: () => run.stdin.end(), exited }
}

test('initialize answers ACP protocol 1 with loadSession', async () => {
  const shimRun = startShim()
  const init = await shimRun.call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  assert.equal(init.result?.protocolVersion, 1)
  assert.equal(init.result?.agentCapabilities?.loadSession, true)
  shimRun.end()
  await shimRun.exited
})

test('a new session gets its own id, and offers model and effort as select options, effort unset', async () => {
  const shimRun = startShim()
  const first = await shimRun.call('session/new', { cwd: shimRun.box.work, mcpServers: [] })
  const second = await shimRun.call('session/new', { cwd: shimRun.box.work, mcpServers: [] })
  assert.notEqual(first.result?.sessionId, second.result?.sessionId)
  const [model, effort] = first.result?.configOptions ?? []
  assert.equal(model?.id, 'model')
  assert.equal(model?.currentValue, 'deepseek-flash-starter')
  assert.deepEqual(
    model?.options.map((option) => option.value),
    ['deepseek-flash-starter', 'glm-5.3-flash-starter', 'standard', 'pro'],
  )
  assert.equal(effort?.id, 'effort')
  assert.equal(effort?.currentValue, '')
  assert.deepEqual(
    effort?.options.map((option) => option.value),
    ['low', 'medium', 'high', 'xhigh', 'max'],
  )
  shimRun.end()
  await shimRun.exited
})

test('a prompt runs perch with the session as its thread, the folder, the shim permission and the default model, and answers with its text and usage', async () => {
  const shimRun = startShim()
  const sessionId = await shimRun.open()
  const reply = await shimRun.ask(sessionId, 'say ok')
  assert.deepEqual(reply.result, {
    stopReason: 'end_turn',
    usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15, cachedReadTokens: 5 },
  })
  const chunk = shimRun.messages.find((message) => message.method === 'session/update')
  assert.equal(chunk?.params?.sessionId, sessionId)
  assert.deepEqual(chunk?.params?.update?.content, { type: 'text', text: 'reply to say ok' })
  assert.equal(chunk?.params?.update?.sessionUpdate, 'agent_message_chunk')
  const [run] = shimRun.ran()
  assert.deepEqual(run?.argv, [
    'run',
    '-',
    '--json',
    '--thread',
    sessionId,
    '--cwd',
    shimRun.box.work,
    '--permission',
    'take_the_wheel',
    '--model',
    'deepseek-flash-starter',
  ])
  assert.equal(run?.attribution, 'off')
  shimRun.end()
  await shimRun.exited
})

test('a chosen model and effort reach perch, and a value the shim does not offer is refused', async () => {
  const shimRun = startShim(['--permission', 'plan'])
  const sessionId = await shimRun.open()
  const set = (configId: string, value: string) => shimRun.call('session/set_config_option', { sessionId, configId, value })
  const model = await set('model', 'pro')
  assert.equal(model.result?.configOptions?.[0]?.currentValue, 'pro')
  const effort = await set('effort', 'xhigh')
  assert.equal(effort.result?.configOptions?.[1]?.currentValue, 'xhigh')
  assert.match(String((await set('model', 'gpt-9')).error?.message), /perch offers no model gpt-9/)
  assert.match(String((await set('speed', 'fast')).error?.message), /perch offers no speed fast/)
  await shimRun.ask(sessionId, 'go')
  assert.deepEqual(shimRun.ran()[0]?.argv.slice(-6), ['--permission', 'plan', '--model', 'pro', '--effort', 'xhigh'])
  shimRun.end()
  await shimRun.exited
})

test('session/load continues the saved thread under the same id, and sessions of one folder never share a thread', async () => {
  const shimRun = startShim()
  const sessionId = await shimRun.open()
  const other = await shimRun.open()
  await shimRun.call('session/load', { sessionId: 'perch-saved', cwd: shimRun.box.work, mcpServers: [] })
  await shimRun.ask(sessionId, 'a')
  await shimRun.ask(other, 'b')
  await shimRun.ask('perch-saved', 'c')
  const threads = shimRun.ran().map((run) => run.argv[run.argv.indexOf('--thread') + 1])
  assert.deepEqual(threads, [sessionId, other, 'perch-saved'])
  assert.equal(new Set(threads).size, 3)
  shimRun.end()
  await shimRun.exited
})

test('a prompt goes to perch on stdin, so one that starts with dashes or is longer than a command line arrives whole', async () => {
  const shimRun = startShim()
  const text = `--thread other ${'x'.repeat(40_000)}`
  await shimRun.ask(await shimRun.open(), text)
  assert.equal(shimRun.ran()[0]?.argv[1], '-')
  assert.equal(shimRun.ran()[0]?.stdin, 'file')
  const chunk = shimRun.messages.find((message) => message.method === 'session/update')
  assert.equal(chunk?.params?.update?.content?.text, `reply to ${text}`)
  shimRun.end()
  await shimRun.exited
})

test('exit 2 still returns the text, saying nothing was applied', async () => {
  const shimRun = startShim(['--permission', 'auto_review'])
  const reply = await shimRun.ask(await shimRun.open(), 'approve')
  assert.equal(reply.result?.stopReason, 'end_turn')
  const text = String(shimRun.messages.find((message) => message.method === 'session/update')?.params?.update?.content?.text)
  assert.ok(text.startsWith('**Allow write?** Write `x`?'), text)
  assert.match(text, /Nothing was applied: perch stopped with approval_required under auto_review permission\./)
  shimRun.end()
  await shimRun.exited
})

test('exit 1 is an error carrying stderr, and so is output that is not JSON', async () => {
  const shimRun = startShim()
  const sessionId = await shimRun.open()
  const failed = await shimRun.ask(sessionId, 'fail')
  assert.match(String(failed.error?.message), /perch exited 1: model not found: boom/)
  const garbage = await shimRun.ask(sessionId, 'garbage')
  assert.match(String(garbage.error?.message), /perch printed no result: not json/)
  assert.equal(
    shimRun.messages.some((message) => message.method === 'session/update'),
    false,
  )
  shimRun.end()
  await shimRun.exited
})

test('session/cancel kills perch and everything it started, and ends the turn as cancelled', async () => {
  const shimRun = startShim()
  const sessionId = await shimRun.open()
  const pending = shimRun.ask(sessionId, 'hang')
  await created(shimRun.pidFile, shimRun.exited)
  shimRun.notify('session/cancel', { sessionId })
  assert.deepEqual((await pending).result, { stopReason: 'cancelled' })
  shimRun.end()
  await shimRun.exited
})

test('`usage` prints what `perch usage` printed and exits with its code', () => {
  const ran = spawnSync(process.execPath, [shim, 'usage'], { env: { ...process.env, PERCH_BIN: fakePerch }, encoding: 'utf8' })
  assert.equal(ran.status, 3)
  assert.equal(ran.stdout, 'Perch Tokens\n- 5h         1% · used · resets in 2h\n')
})

test('`usage` with no perch on the PATH says so and exits 1', () => {
  const ran = spawnSync(process.execPath, [shim, 'usage'], { env: { ...process.env, PERCH_BIN: '', PATH: '' }, encoding: 'utf8' })
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /perch is not on PATH/)
})
