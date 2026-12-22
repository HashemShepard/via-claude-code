import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, mkdtempSync, openSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'

const MODELS = ['deepseek-flash-starter', 'glm-5.3-flash-starter', 'standard', 'pro']
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const WINDOWS = process.platform === 'win32'

const flagAt = process.argv.indexOf('--permission')
const permission = flagAt > 1 ? (process.argv[flagAt + 1] ?? 'plan') : 'plan'

function perchEntry() {
  if (process.env.PERCH_BIN) return process.env.PERCH_BIN
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const file = join(dir.replaceAll('"', ''), WINDOWS ? 'perch.cmd' : 'perch')
    if (!existsSync(file)) continue
    const entry = WINDOWS ? join(dirname(file), 'node_modules', 'perchai-cli', 'bin', 'perch') : realpathSync(file)
    if (existsSync(entry)) return entry
    throw new Error(`${file} is not an npm install of perchai-cli: no ${entry}`)
  }
  throw new Error('perch is not on PATH')
}

const childEnv = () => ({ ...process.env, PERCH_GIT_ATTRIBUTION: 'off' })

function runPerch(args, cwd, text) {
  const folder = mkdtempSync(join(tmpdir(), 'via-perch-'))
  writeFileSync(join(folder, 'prompt'), text)
  const input = openSync(join(folder, 'prompt'), 'r')
  try {
    const child = spawn(process.execPath, args, { cwd, env: childEnv(), stdio: [input, 'pipe', 'pipe'], detached: !WINDOWS, windowsHide: true })
    child.on('close', () => rmSync(folder, { recursive: true, force: true }))
    return child
  } finally {
    closeSync(input)
  }
}

if (process.argv[2] === 'usage') {
  try {
    const ran = spawnSync(process.execPath, [perchEntry(), 'usage'], { env: childEnv(), stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true })
    process.stdout.write(ran.stdout ?? '')
    process.exit(ran.status ?? 1)
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    process.exit(1)
  }
}

const sessions = new Map()
const out = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
const fail = (id, code, message) => out({ id, error: { code, message } })
const choices = (values) => values.map((value) => ({ value, name: value }))

const configOptions = (session) => [
  { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: session.model, options: choices(MODELS) },
  { id: 'effort', name: 'Effort', category: 'model_config', type: 'select', currentValue: session.effort ?? '', options: choices(EFFORTS) },
]

const open = (sessionId, cwd) => {
  const known = sessions.get(sessionId)
  if (known) return known
  const session = { sessionId, cwd, model: MODELS[0], effort: undefined, child: undefined, cancelled: false }
  sessions.set(sessionId, session)
  return session
}

function killTree(child) {
  if (child.exitCode !== null || child.pid === undefined) return
  if (WINDOWS) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  else
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
}

const textOf = (blocks) =>
  (Array.isArray(blocks) ? blocks : [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n\n')

const count = (value) => (Number.isFinite(value) ? value : undefined)

function usageOf(result) {
  const used = result.contextSnapshot?.turnApiUsage
  const inputTokens = count(used?.inputTokens)
  const outputTokens = count(used?.outputTokens)
  if (inputTokens === undefined || outputTokens === undefined) return undefined
  const cachedReadTokens = count(used.cacheReadInputTokens)
  return {
    inputTokens,
    outputTokens,
    totalTokens: count(used.totalTokens) ?? inputTokens + outputTokens,
    ...(cachedReadTokens === undefined ? {} : { cachedReadTokens }),
  }
}

function perchArgs(session) {
  return [
    perchEntry(),
    'run',
    '-',
    '--json',
    '--thread',
    session.sessionId,
    '--cwd',
    session.cwd,
    '--permission',
    permission,
    '--model',
    session.model,
    ...(session.effort ? ['--effort', session.effort] : []),
  ]
}

function answer(id, session, code, stdout, stderr) {
  if (session.cancelled) return out({ id, result: { stopReason: 'cancelled' } })
  let result
  try {
    result = JSON.parse(stdout)
  } catch {
    const why = stderr.trim() || stdout.trim().slice(0, 500)
    return fail(id, -32603, code === 0 ? `perch printed no result: ${why}` : `perch exited ${code}: ${why}`)
  }
  if (code !== 0 && code !== 2) return fail(id, -32603, `perch exited ${code}: ${stderr.trim() || String(result.assistantText ?? '').trim()}`)
  const said = String(result.assistantText ?? '')
  const text = code === 2 ? `${said}\n\nNothing was applied: perch stopped with ${result.status} under ${permission} permission.` : said
  out({
    method: 'session/update',
    params: {
      sessionId: session.sessionId,
      update: { sessionUpdate: 'agent_message_chunk', messageId: randomUUID(), content: { type: 'text', text } },
    },
  })
  const usage = usageOf(result)
  out({ id, result: { stopReason: 'end_turn', ...(usage ? { usage } : {}) } })
}

function prompt(id, params) {
  const session = sessions.get(params?.sessionId)
  if (!session) return fail(id, -32602, `unknown session ${params?.sessionId}`)
  if (session.child) return fail(id, -32602, 'a prompt is already running in this session')
  let child
  try {
    child = runPerch(perchArgs(session), session.cwd, textOf(params.prompt))
  } catch (error) {
    return fail(id, -32603, error.message)
  }
  session.child = child
  session.cancelled = false
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (data) => {
    stdout += data
  })
  child.stderr.on('data', (data) => {
    stderr += data
  })
  child.on('error', (error) => {
    session.child = undefined
    fail(id, -32603, `perch did not start: ${error.message}`)
  })
  child.on('close', (code) => {
    if (session.child !== child) return
    session.child = undefined
    answer(id, session, code, stdout, stderr)
  })
}

function setConfig(id, params) {
  const session = sessions.get(params?.sessionId)
  if (!session) return fail(id, -32602, `unknown session ${params?.sessionId}`)
  const { configId, value } = params
  if (configId === 'model' && MODELS.includes(value)) session.model = value
  else if (configId === 'effort' && EFFORTS.includes(value)) session.effort = value
  else return fail(id, -32602, `perch offers no ${configId} ${value}: model is ${MODELS.join(', ')}; effort is ${EFFORTS.join(', ')}`)
  out({ id, result: { configOptions: configOptions(session) } })
}

const handlers = {
  initialize: (id) =>
    out({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: {} }, agentInfo: { name: 'perch-acp', version: '1' }, authMethods: [] } }),
  'session/new': (id, params) => {
    const session = open(`perch-${randomUUID()}`, params?.cwd ?? process.cwd())
    out({ id, result: { sessionId: session.sessionId, configOptions: configOptions(session) } })
  },
  'session/load': (id, params) => {
    const session = open(params?.sessionId, params?.cwd ?? process.cwd())
    out({ id, result: { configOptions: configOptions(session) } })
  },
  'session/set_config_option': setConfig,
  'session/prompt': prompt,
  'session/cancel': (_id, params) => {
    const session = sessions.get(params?.sessionId)
    if (!session?.child) return
    session.cancelled = true
    killTree(session.child)
  },
}

function receive(line) {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return fail(null, -32700, 'parse error')
  }
  const handler = handlers[message.method]
  if (handler) return handler(message.id, message.params)
  if (message.id !== undefined && message.method) fail(message.id, -32601, `method not found: ${message.method}`)
}

createInterface({ input: process.stdin }).on('line', (line) => line.trim() && receive(line))
process.stdin.on('close', () => {
  for (const session of sessions.values()) if (session.child) killTree(session.child)
  process.exit(0)
})
