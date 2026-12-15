import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { relayEvent, runRelay, sandbox } from '../support/relay-run.mts'

const onlyWindows = { skip: process.platform !== 'win32' && 'Windows only' }
const fakeAgentUrl = pathToFileURL(fileURLToPath(new URL('../fake-agent.mts', import.meta.url))).href

test('a .cmd shim reading "%~1" receives an argument with spaces and an & intact', onlyWindows, async () => {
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
