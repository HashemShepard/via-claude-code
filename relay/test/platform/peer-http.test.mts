import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { type Printed, relayEventsNamed, sandbox, startRelay } from '../support/relay-run.mts'

const agent = ['node', fileURLToPath(new URL('../fake-agent.mts', import.meta.url))]

type HttpServer = { type: string; name: string; url: string; headers: { name: string; value: string }[] }
type ToolResult = { content: { type: string; text: string }[]; isError?: boolean }

const loggedJson = <T,>(log: string, prefix: string): T[] =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith(`${prefix} `))
    .map((line) => JSON.parse(line.slice(prefix.length + 1)) as T)

const isPeer = (line: Printed) => 'relay' in line && line.relay === 'peer'

test('the relay serves the message tool over localhost HTTP: token-guarded, a call goes out as a peer line and back with its reply', async () => {
  const dirs = sandbox()
  const log = join(dirs.root, 'log')
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: dirs.work,
    env: { FAKE_HANG: '1', FAKE_HTTP: '1', FAKE_MCP: '1', FAKE_LOG: log, RELAY_PEER: '1' },
  })
  await run.until((line) => 'relay' in line && line.relay === 'session')
  const [servers] = loggedJson<HttpServer[]>(log, 'mcp')
  assert.equal(servers?.length, 1)
  const [via] = servers ?? []
  assert.equal(via?.type, 'http')
  assert.equal(via?.name, 'via')
  assert.match(String(via?.url), /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  assert.equal(via?.headers.length, 1)
  assert.equal(via?.headers[0]?.name, 'Authorization')
  assert.match(String(via?.headers[0]?.value), /^Bearer [0-9a-f]{64}$/)
  const url = String(via?.url)
  const authorization = String(via?.headers[0]?.value)
  assert.deepEqual(loggedJson(log, 'peer-env'), [{ url, token: authorization.slice('Bearer '.length) }])

  const post = (body: unknown, auth = authorization) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: auth },
      body: JSON.stringify(body),
    })
  let ids = 0
  const rpc = async (method: string, params?: unknown) => {
    const response = await post({ jsonrpc: '2.0', id: ++ids, method, params })
    assert.equal(response.status, 200)
    const body = await response.text()
    const json = response.headers.get('content-type')?.startsWith('text/event-stream')
      ? body
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice('data: '.length)
      : body
    return JSON.parse(String(json)) as { id: number; result?: unknown; error?: { code: number } }
  }
  const callMessage = async (args: Record<string, unknown>) =>
    (await rpc('tools/call', { name: 'message', arguments: args })).result as ToolResult

  const refused = await post({ jsonrpc: '2.0', id: 0, method: 'tools/list' }, '')
  assert.equal(refused.status, 401)
  assert.equal(await refused.text(), '')
  assert.equal((await post({ jsonrpc: '2.0', id: 0, method: 'tools/list' }, 'Bearer nope')).status, 401)
  assert.equal((await fetch(url, { headers: { authorization } })).status, 405)

  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  assert.deepEqual(init.result, {
    protocolVersion: '2025-06-18',
    capabilities: { tools: { listChanged: true } },
    serverInfo: { name: 'via', version: '1' },
  })
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202)
  const listed = (await rpc('tools/list')).result as { tools: { name: string; inputSchema: { required: string[] } }[] }
  assert.deepEqual(
    listed.tools.map((tool) => tool.name),
    ['message', 'agents'],
  )
  assert.deepEqual(listed.tools[0]?.inputSchema.required, ['to', 'message'])
  assert.equal((await rpc('resources/list')).error?.code, -32601)

  assert.deepEqual(await callMessage({ to: '', message: 'hi' }), {
    content: [{ type: 'text', text: 'message needs to and message' }],
    isError: true,
  })
  assert.deepEqual(await callMessage({ to: 'main', message: ' \n' }), {
    content: [{ type: 'text', text: 'message needs to and message' }],
    isError: true,
  })
  const unnamed = await callMessage({ to: 'main' })
  assert.equal(unnamed.isError, true)
  assert.match(String(unnamed.content[0]?.text), /^Input validation error: .*message: Invalid input: expected string, received undefined$/)
  const huge = await callMessage({ to: 'main', message: 'x'.repeat(65_537) })
  assert.equal(huge.isError, true)
  assert.match(String(huge.content[0]?.text), /65536/)
  assert.equal(relayEventsNamed(run.events, 'peer').length, 0)

  const sent = callMessage({ to: 'main', message: 'done' })
  const asked = await run.until(isPeer)
  assert.ok('id' in asked)
  assert.match(String(asked.id), /-p1$/)
  assert.deepEqual(asked, { relay: 'peer', id: asked.id, to: 'main', message: 'done' })
  run.send({ peer: 'nobody', ok: true, text: 'lost' })
  run.send({ peer: asked.id, ok: true, text: 'sent' })
  assert.deepEqual(await sent, { content: [{ type: 'text', text: 'sent' }] })

  const refusedCall = callMessage({ to: 'reviewer', message: 'look' })
  const second = await run.until((line) => isPeer(line) && line !== asked)
  run.send({ peer: (second as { id: string }).id, ok: false, text: 'no reviewer here' })
  assert.deepEqual(await refusedCall, { content: [{ type: 'text', text: 'no reviewer here' }], isError: true })

  const open = callMessage({ to: 'main', message: 'still there?' })
  await run.until((line) => isPeer(line) && line !== asked && line !== second)
  run.send({ stop: true })
  assert.deepEqual(await open, { content: [{ type: 'text', text: 'the via agent stopped before the call finished' }], isError: true })
  await run.exited
  assert.equal(relayEventsNamed(run.events, 'peer').length, 3)
  assert.doesNotMatch(run.stderr, /skipped inbox line/)
})
