import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { relayEvent, runRelay, sandbox } from '../support/relay-run.mts'

const onWindows = process.platform === 'win32' ? test : () => {}
const fakeAgentUrl = pathToFileURL(fileURLToPath(new URL('../fake-agent.mts', import.meta.url))).href

onWindows('a .cmd shim reading "%~1" receives an argument with spaces and an & intact', async () => {
  const box = sandbox()
  const binDir = join(box.root, 'my bin')
  mkdirSync(binDir)
  const received = join(box.root, 'argv.json')
  const runner = join(box.root, 'runner.mjs')
  writeFileSync(
    runner,
    `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(received)}, JSON.stringify(process.argv.slice(2)))\nawait import(${JSON.stringify(fakeAgentUrl)})\n`,
  )
  writeFileSync(join(binDir, 'shim'), '#!/bin/sh\nexit 99\n')
  chmodSync(join(binDir, 'shim'), 0o755)
  writeFileSync(join(binDir, 'shim.cmd'), `@echo off\r\n"${process.execPath}" "${runner}" "%~1"\r\n`)

  const arg = 'hello world & intact'
  const run = await runRelay({
    agent: ['shim', arg],
    prompt: 'hi',
    cwd: box.work,
    env: {
      PATH: `${binDir};${process.env.PATH ?? ''}`,
      PATHEXT: process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD',
      FAKE_ECHO: '1',
    },
  })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(relayEvent(run.events, 'done')?.stopReason, 'end_turn')
  assert.deepEqual(JSON.parse(readFileSync(received, 'utf8')), [arg])
})

onWindows("a harness that isn't on PATH fails to start, and a shim of its name in the working folder doesn't run", async () => {
  const box = sandbox()
  const ran = join(box.root, 'ran')
  writeFileSync(join(box.work, 'not-a-harness.cmd'), `@echo off\r\necho ran> "${ran}"\r\n`)
  const run = await runRelay({
    agent: ['not-a-harness'],
    prompt: 'hi',
    cwd: box.work,
    env: { PATHEXT: process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD' },
  })
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /could not start not-a-harness: not-a-harness is not on PATH/)
  assert.equal(existsSync(ran), false)
})
