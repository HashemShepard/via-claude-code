import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { answer, created, notifications, type Printed, relayEvent, runRelay, sandbox, startRelay } from '../support/relay-run.mts'

const agent = ['node', fileURLToPath(new URL('../fake-agent.mts', import.meta.url))]
const fake = (env: Record<string, string>) => runRelay({ agent, prompt: 'hi', cwd: sandbox().work, env })
const logFile = () => join(sandbox().root, 'log')
const logged = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [])
const posixOnly = {
  todo:
    process.platform === 'win32' &&
    'POSIX behaviour: taskkill /T ends what a process group leaves behind, and SIGTERM ends the relay outright',
}
const warnings = (events: readonly Printed[]) =>
  notifications(events).flatMap((notice) => (notice.update.sessionUpdate === 'notice' ? [notice] : []))

test('a normal run with a process the harness started still running after the kill warns with its pid', posixOnly, async () => {
  const log = logFile()
  let leftover: number | undefined
  try {
    const run = await fake({ FAKE_ECHO: '1', FAKE_CLOSE: '1', FAKE_LEFTOVER: '1', FAKE_LOG: log })
    assert.equal(run.status, 0, run.stderr)
    const line = logged(log).find((entry) => entry.startsWith('leftover '))
    leftover = Number(line?.slice('leftover '.length))
    assert.ok(line !== undefined && Number.isInteger(leftover) && leftover > 0, line)
    assert.deepEqual(warnings(run.events), [
      {
        sessionId: 's1',
        update: {
          sessionUpdate: 'notice',
          severity: 'warning',
          title: `A process the harness started was still running 3 s after the run ended (pid ${leftover}).`,
        },
      },
    ])
  } finally {
    if (leftover !== undefined && Number.isInteger(leftover)) {
      try {
        process.kill(leftover, 'SIGKILL')
      } catch {}
    }
  }
})

test(
  'a normal run with a process the harness started in its own session still running after the kill warns with its pid',
  posixOnly,
  async () => {
    const log = logFile()
    let leftover: number | undefined
    try {
      const run = await fake({ FAKE_ECHO: '1', FAKE_CLOSE: '1', FAKE_LEFTOVER: 'session', FAKE_LOG: log })
      assert.equal(run.status, 0, run.stderr)
      const line = logged(log).find((entry) => entry.startsWith('leftover '))
      leftover = Number(line?.slice('leftover '.length))
      assert.ok(line !== undefined && Number.isInteger(leftover) && leftover > 0, line)
      assert.deepEqual(warnings(run.events), [
        {
          sessionId: 's1',
          update: {
            sessionUpdate: 'notice',
            severity: 'warning',
            title: `A process the harness started was still running 3 s after the run ended (pid ${leftover}).`,
          },
        },
      ])
    } finally {
      if (leftover !== undefined && Number.isInteger(leftover)) {
        try {
          process.kill(leftover, 'SIGKILL')
        } catch {}
      }
    }
  },
)

test('a run stopped by SIGTERM prints no warning', posixOnly, async () => {
  const log = logFile()
  const run = startRelay({ agent, prompt: 'hi', cwd: sandbox().work, env: { FAKE_CLOSE: 'fail', FAKE_HANG: 'stubborn', FAKE_LOG: log } })
  await run.until((line) => answer([line]) === 'holding')
  run.stop()
  assert.equal(await run.exited, 0, run.stderr)
  assert.deepEqual(logged(log), ['prompt', 'cancel', 'close'])
  assert.deepEqual(warnings(run.events), [])
  assert.equal(relayEvent(run.events, 'done'), undefined)
})

test('a normal run whose session closes, or was never offered a close, prints no warning', async () => {
  for (const close of ['1', '']) {
    const run = await fake({ FAKE_ECHO: '1', FAKE_CLOSE: close })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(warnings(run.events), [])
  }
})

test('a normal run whose harness fails to close its session warns after done that processes it started may still be running', async () => {
  const run = await fake({ FAKE_ECHO: '1', FAKE_CLOSE: 'fail' })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(warnings(run.events), [
    {
      sessionId: 's1',
      update: {
        sessionUpdate: 'notice',
        severity: 'warning',
        title: "The harness didn't close its session, so processes it started may still be running.",
      },
    },
  ])
  const doneAt = run.events.findIndex((event) => relayEvent([event], 'done') !== undefined)
  const warnedAt = run.events.findIndex((event) => warnings([event]).length === 1)
  assert.ok(doneAt >= 0 && warnedAt > doneAt)
})

test('a normal run whose harness takes too long to close its session warns that it took more than 2 s, waiting for the close once', async () => {
  const started = performance.now()
  const run = await fake({ FAKE_ECHO: '1', FAKE_CLOSE: 'never' })
  assert.ok(performance.now() - started < 3900)
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(warnings(run.events), [
    {
      sessionId: 's1',
      update: {
        sessionUpdate: 'notice',
        severity: 'warning',
        title: 'The harness took more than 2 s to close its session, so processes it started may still be running.',
      },
    },
  ])
})

test('a stop line on stdin cancels the turn and closes the session, then the relay exits 0, on every OS', async () => {
  const box = sandbox()
  const log = logFile()
  const run = startRelay({
    agent,
    prompt: 'hi',
    cwd: box.work,
    env: { FAKE_CLOSE: '1', FAKE_HANG: 'stubborn', FAKE_LOG: log, RELAY_STEER: 'prompt' },
  })
  await run.until((line) => answer([line]) === 'holding')
  run.send({ stop: true })
  assert.equal(await run.exited, 0, run.stderr)
  assert.doesNotMatch(run.stderr, /stopped after/)
  assert.deepEqual(logged(log), ['prompt', 'cancel', 'close'])
  assert.equal(relayEvent(run.events, 'done'), undefined)
})

test('a stop line right behind the request ends a run whose harness never answers initialize: the relay exits 0 at once, not at its backstop', async () => {
  const box = sandbox()
  const run = startRelay({ agent, prompt: 'hi', cwd: box.work, env: { FAKE_INIT: 'never', RELAY_STEER: 'prompt' } })
  run.send({ stop: true })
  assert.equal(await run.exited, 0, run.stderr)
  assert.doesNotMatch(run.stderr, /stopped after/)
  assert.equal(relayEvent(run.events, 'done'), undefined)
})

test('a stop line sent once the harness is waiting on initialize ends the run: the relay exits 0 at once, not at its backstop', async () => {
  const box = sandbox()
  const log = logFile()
  const run = startRelay({ agent, prompt: 'hi', cwd: box.work, env: { FAKE_INIT: 'never', FAKE_LOG: log, RELAY_STEER: 'prompt' } })
  await created(log, run.exited)
  run.send({ stop: true })
  assert.equal(await run.exited, 0, run.stderr)
  assert.doesNotMatch(run.stderr, /stopped after/)
  assert.equal(relayEvent(run.events, 'done'), undefined)
})
