import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { HangUp } from '../support/hang-up.mts'
import { alive, answer, promptErrors, relayEvent, relayEvents, runRelay, sandbox, startRelay } from '../support/relay-run.mts'
import { tethers } from '../support/tether.mts'

const posixOnly = { todo: process.platform === 'win32' && 'POSIX behaviour: the fake harness closes one of its own pipes and lives on' }
const agents = [
  ['1', '../fake-agent.mts'],
  ['2', '../fake-agent-v2.mts'],
] as const

const lost = async (acp: string, fake: string, how: HangUp) => {
  const { root, work } = sandbox()
  const trace = join(root, 'trace.jsonl')
  const run = startRelay({
    agent: ['node', fileURLToPath(new URL(fake, import.meta.url))],
    prompt: 'hi',
    cwd: work,
    env: { RELAY_ACP: acp, RELAY_STEER: 'prompt', RELAY_TRACE: trace, FAKE_TURN: 'hang', FAKE_HANG: 'stubborn', FAKE_HANG_UP: how },
  })
  const said = (text: string) => run.until(() => run.stderr.includes(text))
  if (how === 'stdin') await said('hung up')
  const heard = async (line: unknown) => {
    run.send(line)
    run.write('not json\n')
    await said('skipped inbox line')
  }
  const ended = async () => {
    const status = await run.exited
    const [, ...pids] = (/^hung up (\d+) (\d+)$/m.exec(run.stderr) ?? []).map(Number)
    assert.equal(pids.length, 2, run.stderr)
    assert.doesNotMatch(run.stderr, /outlived/)
    assert.deepEqual(pids.filter(alive), [])
    return status
  }
  return { run, ended, heard, log: () => readFileSync(trace, 'utf8') }
}

for (const [acp, fake] of agents) {
  test(`ACP v${acp}: a harness that closes its output but lives on ends the run, with every process it started`, posixOnly, async () => {
    const { run, ended } = await lost(acp, fake, 'stdout')
    assert.equal(await ended(), 1)
    assert.match(run.stderr, /^acp relay: ACP connection closed$/m)
    assert.doesNotMatch(run.stderr, /relay\.mjs/)
  })

  test(`ACP v${acp}: an interrupt the harness can no longer read ends the run, with every process it started`, posixOnly, async () => {
    const { run, ended, heard } = await lost(acp, fake, 'stdin')
    await heard({ interrupt: 'one' })
    run.send({ interrupt: 'two' })
    assert.equal(await ended(), 1)
    assert.match(run.stderr, /^acp relay: write EPIPE$/m)
    assert.doesNotMatch(run.stderr, /relay\.mjs/)
  })

  for (const before of ['more', { interrupt: 'more' }])
    test(
      `ACP v${acp}: a stop whose cancel fails after ${typeof before === 'string' ? 'a message' : 'an interrupt'} still ends every process, and says nothing`,
      posixOnly,
      async () => {
        const { run, ended, heard, log } = await lost(acp, fake, 'stdin')
        await heard(before)
        run.send({ stop: true })
        assert.equal(await ended(), 0, run.stderr)
        assert.deepEqual(promptErrors(run.events), [])
        assert.ok(!relayEvents(run.events).includes('error'))
        assert.match(log(), /"kind":"stop","data":\{"step":"cancel","failed":"write EPIPE"\}/)
      },
    )

  test(`ACP v${acp}: when Claude Code is killed, the run ends with every process the harness started`, posixOnly, async () => {
    const { root, work } = sandbox()
    const path = join(root, 'tether')
    const held = await tethers(path, 2)
    const run = startRelay({
      agent: ['node', fileURLToPath(new URL(fake, import.meta.url))],
      prompt: 'hi',
      cwd: work,
      env: { RELAY_ACP: acp, RELAY_STEER: 'prompt', FAKE_TURN: 'hang', FAKE_HANG: '1', FAKE_TETHER: path },
    })
    await held.all
    await run.until((line) => answer([line]) === 'holding')
    run.leave()
    assert.deepEqual(await held.lastWords(), [])
    assert.equal(await run.exited, 0)
  })

  test(`ACP v${acp}: a harness killed while its child holds its output ends the run, and the child`, posixOnly, async () => {
    const { ended } = await lost(acp, fake, 'killed')
    assert.equal(await ended(), 1)
  })

  test(`ACP v${acp}: a harness killed while a child out of the relay's reach holds its output still ends the run`, posixOnly, async () => {
    const { run } = await lost(acp, fake, 'killed, its child in its own group')
    assert.equal(await run.exited, 1, run.stderr)
    const child = Number(/^hung up \d+ (\d+)$/m.exec(run.stderr)?.[1])
    assert.ok(alive(child), 'the run waited for the child')
    process.kill(child, 'SIGKILL')
    assert.match(run.stderr, /^acp relay: the harness was ended by SIGKILL$/m)
  })

  test(`ACP v${acp}: a harness that exits before it answers gives the run its exit code and its own words`, posixOnly, async () => {
    const run = await runRelay({
      agent: ['sh', '-c', 'echo "unknown command acp" >&2; exit 3'],
      prompt: 'hi',
      cwd: sandbox().work,
      env: { RELAY_ACP: acp },
    })
    assert.equal(run.status, 3, run.stderr)
    assert.deepEqual(run.events, [{ relay: 'agent_exit', code: 3 }])
    assert.equal(run.stderr, 'unknown command acp\nacp relay: the harness exited with 3\n')
  })

  test(`ACP v${acp}: a harness that exits instead of answering a close has still answered`, async () => {
    const run = await runRelay({
      agent: ['node', fileURLToPath(new URL(fake, import.meta.url))],
      prompt: 'hi',
      cwd: sandbox().work,
      env: { RELAY_ACP: acp, FAKE_ECHO: '1', FAKE_CLOSE: 'exit' },
    })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'end_turn' })
  })
}

const LENGTH = 5_000_000
const LONG_ANSWER = `
const line = (message) => JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n'
const results = { initialize: { protocolVersion: 1, agentCapabilities: {} }, 'session/new': { sessionId: 's1' } }
require('node:readline').createInterface({ input: process.stdin }).on('line', (raw) => {
  const { id, method } = JSON.parse(raw)
  if (method in results) return process.stdout.write(line({ id, result: results[method] }))
  const update = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x'.repeat(${LENGTH}) } }
  process.stdout.write(line({ method: 'session/update', params: { sessionId: 's1', update } }))
  process.stdout.write(line({ id, result: { stopReason: 'end_turn' } }), () => process.exit(0))
})`

test('a harness that exits right behind a long answer loses none of it', async () => {
  const run = await runRelay({ agent: ['node', '-e', LONG_ANSWER], prompt: 'hi', cwd: sandbox().work, env: {} })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(answer(run.events).length, LENGTH)
  assert.deepEqual(relayEvent(run.events, 'done'), { relay: 'done', stopReason: 'end_turn' })
})
