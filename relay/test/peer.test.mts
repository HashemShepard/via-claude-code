import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { answer, type Printed, relayEvent, runRelay, sandbox, startRelay } from './support/relay-run.mts'

const v1Agent = ['node', fileURLToPath(new URL('./fake-agent.mts', import.meta.url))]
const v2Agent = ['node', fileURLToPath(new URL('./fake-agent-v2.mts', import.meta.url))]

const isPeer = (line: Printed) => 'relay' in line && line.relay === 'peer'

const logged = (log: string, prefix: string): unknown[] =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith(`${prefix} `))
    .map((line) => JSON.parse(line.slice(prefix.length + 1)))

const opened = async (agent: string[], env: Record<string, string>) => {
  const dirs = sandbox()
  const log = join(dirs.root, 'log')
  const run = await runRelay({ agent, prompt: 'hi', cwd: dirs.work, env: { FAKE_ECHO: '1', FAKE_MCP: '1', FAKE_LOG: log, ...env } })
  assert.equal(run.status, 0, run.stderr)
  return { servers: logged(log, 'mcp'), env: logged(log, 'peer-env'), args: logged(log, 'peer-args') }
}

test('without RELAY_PEER the session opens with no MCP servers, and the harness gets no peer address', async () => {
  const seen = await opened(v1Agent, { FAKE_HTTP: '1' })
  assert.deepEqual(seen.servers, [[]])
  assert.deepEqual(seen.env, [{}])
})

test("with RELAY_PEER, a harness that doesn't take HTTP servers opens with none, though its environment has the address", async () => {
  const seen = await opened(v1Agent, { RELAY_PEER: '1' })
  assert.deepEqual(seen.servers, [[]])
  const [peerEnv] = seen.env as { url?: string; token?: string }[]
  assert.match(String(peerEnv?.url), /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  assert.match(String(peerEnv?.token), /^[0-9a-f]{64}$/)
})

test('with RELAY_PEER, an ACP v2 harness that takes HTTP servers gets via as one', async () => {
  const seen = await opened(v2Agent, { RELAY_ACP: '2', RELAY_PEER: '1', FAKE_HTTP: '1' })
  const [servers] = seen.servers as { type: string; name: string; url: string; headers: { name: string; value: string }[] }[][]
  assert.equal(servers?.length, 1)
  assert.equal(servers?.[0]?.type, 'http')
  assert.equal(servers?.[0]?.name, 'via')
  assert.match(String(servers?.[0]?.url), /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  assert.deepEqual(
    servers?.[0]?.headers.map((header) => header.name),
    ['Authorization'],
  )
  assert.match(String(servers?.[0]?.headers[0]?.value), /^Bearer [0-9a-f]{64}$/)
})

test("with peer messages on, via's omp settings go on the command, and the person's own list of settings files is left alone", async () => {
  const configured = { RELAY_PEER_CONFIG: '/via/omp-peer.yml' }
  const on = await opened(v1Agent, { RELAY_PEER: '1', ...configured })
  assert.deepEqual(on.args, [['--config', '/via/omp-peer.yml']])
  const off = await opened(v1Agent, configured)
  assert.deepEqual(off.args, [[]])
})

test('RELAY_PEER other than 1 fails before the harness starts', async () => {
  const dirs = sandbox()
  const run = await runRelay({ agent: v1Agent, prompt: 'hi', cwd: dirs.work, env: { RELAY_PEER: '/old/mcp/peer.mts' } })
  assert.notEqual(run.status, 0)
  assert.equal(relayEvent(run.events, 'error')?.message, 'RELAY_PEER must be 1, not /old/mcp/peer.mts')
})

const ACP_CALLS = JSON.stringify([
  { to: 'main', message: 'done' },
  { to: 'reviewer', message: 'look' },
])

const overAcp = async (agent: string[], env: Record<string, string>) => {
  const dirs = sandbox()
  const log = join(dirs.root, 'log')
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: dirs.work,
    env: { FAKE_HTTP: '1', FAKE_ACP: '1', FAKE_MCP: '1', FAKE_LOG: log, RELAY_PEER: '1', FAKE_ACP_CALLS: ACP_CALLS, ...env },
  })
  const first = await run.until(isPeer)
  run.send({ peer: (first as { id: string }).id, ok: true, text: 'sent' })
  const second = await run.until((line) => isPeer(line) && line !== first)
  run.send({ peer: (second as { id: string }).id, ok: false, text: 'no reviewer here' })
  await run.exited
  return { servers: logged(log, 'mcp'), peers: [first, second], said: answer(run.events) }
}

for (const [version, agent, env] of [
  ['v1', v1Agent, {}],
  ['v2', v2Agent, { RELAY_ACP: '2', FAKE_TURN: 'acp' }],
] as const) {
  test(`with RELAY_PEER, an ACP ${version} harness that takes ACP MCP servers gets via over its own ACP connection, with no address, even when it takes HTTP too`, async () => {
    const seen = await overAcp(agent, env)
    const [servers] = seen.servers as { type: string; name: string; serverId: string; url?: string }[][]
    assert.equal(servers?.length, 1)
    assert.equal(servers?.[0]?.type, 'acp')
    assert.equal(servers?.[0]?.name, 'via')
    assert.equal(typeof servers?.[0]?.serverId, 'string')
    assert.equal(servers?.[0]?.url, undefined)
    assert.deepEqual(
      seen.peers.map((line) => ({ ...line, id: undefined })),
      [
        { relay: 'peer', id: undefined, to: 'main', message: 'done' },
        { relay: 'peer', id: undefined, to: 'reviewer', message: 'look' },
      ],
    )
    assert.match(seen.said, /acp \{"result":\{"content":\[\{"type":"text","text":"sent"\}\]/)
    assert.match(seen.said, /acp \{"result":\{"content":\[\{"type":"text","text":"no reviewer here"\}\],"isError":true/)
  })
}

for (const [version, agent, env] of [
  ['v1', v1Agent, {}],
  ['v2', v2Agent, { RELAY_ACP: '2', FAKE_TURN: 'acp' }],
] as const) {
  test(`with RELAY_PEER, an ACP ${version} harness's agents call goes out as a peers line and comes back with the listing`, async () => {
    const dirs = sandbox()
    const run = startRelay({
      agent,
      prompt: 'hi',
      cwd: dirs.work,
      env: { FAKE_ACP: '1', RELAY_PEER: '1', FAKE_ACP_CALLS: JSON.stringify([{ tool: 'agents' }]), ...env },
    })
    const asked = (await run.until((line) => 'relay' in line && line.relay === 'peers')) as { relay: 'peers'; id: string }
    assert.deepEqual(asked, { relay: 'peers', id: asked.id })
    assert.match(asked.id, /-p1$/)
    run.send({ peer: asked.id, ok: true, text: 'main: the lead of this session' })
    await run.exited
    assert.match(answer(run.events), /acp \{"result":\{"content":\[\{"type":"text","text":"main: the lead of this session"\}\]/)
  })
}

test('over ACP, a message the harness sends for a child session names that session on its peer line; one with no session names none', async () => {
  const dirs = sandbox()
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: dirs.work,
    env: {
      RELAY_ACP: '2',
      FAKE_TURN: 'acp',
      FAKE_ACP: '1',
      RELAY_PEER: '1',
      FAKE_ACP_CALLS: JSON.stringify([
        { to: 'main', message: 'from the child', session: 'c1' },
        { to: 'main', message: 'from the root' },
      ]),
    },
  })
  const first = (await run.until(isPeer)) as { id: string }
  run.send({ peer: first.id, ok: true, text: 'sent' })
  const second = (await run.until((line) => isPeer(line) && line !== first)) as { id: string }
  run.send({ peer: second.id, ok: true, text: 'sent' })
  await run.exited
  assert.deepEqual(first, { relay: 'peer', id: first.id, to: 'main', message: 'from the child', session: 'c1' })
  assert.deepEqual(second, { relay: 'peer', id: second.id, to: 'main', message: 'from the root' })
})

test('over ACP, an agents call the harness makes for a child session names that session on its peers line', async () => {
  const dirs = sandbox()
  const run = startRelay({
    agent: v2Agent,
    prompt: 'hi',
    cwd: dirs.work,
    env: {
      RELAY_ACP: '2',
      FAKE_TURN: 'acp',
      FAKE_ACP: '1',
      RELAY_PEER: '1',
      FAKE_ACP_CALLS: JSON.stringify([{ tool: 'agents', session: 'c1' }]),
    },
  })
  const asked = (await run.until((line) => 'relay' in line && line.relay === 'peers')) as { relay: 'peers'; id: string }
  run.send({ peer: asked.id, ok: true, text: 'main: the lead of this session' })
  await run.exited
  assert.deepEqual(asked, { relay: 'peers', id: asked.id, session: 'c1' })
})
