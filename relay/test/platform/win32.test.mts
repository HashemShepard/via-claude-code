import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { createWin32, platform } from '../../src/platform.mts'
import { parsePairs } from '../../src/processes.mts'
import { backstop } from '../support/backstop.mts'

const onWindows = process.platform === 'win32' ? test : () => {}

test('win32 killTree never throws, as the POSIX one never does, and runs no taskkill for an agent that already exited', () => {
  const calls: (readonly string[])[] = []
  let result: { status: number | null; stderr?: string; error?: Error } = { status: 1, stderr: 'ERROR: Access is denied.' }
  const win32 = createWin32({
    runSync: (_, args) => {
      calls.push(args)
      return result
    },
  })
  assert.doesNotThrow(() => win32.killTree(4321, false))
  result = { status: null, error: new Error('spawn taskkill ENOENT') }
  assert.doesNotThrow(() => win32.killTree(4321, false))
  assert.equal(calls.length, 2)
  win32.killTree(4321, true)
  assert.equal(calls.length, 2)
})

onWindows('win32 listsPidAndParent, killTree, treeAlive, and stillRunning work on real Windows processes', async () => {
  const { command, args } = platform.listsPidAndParent
  const listing = spawnSync(command, args, { encoding: 'utf8', windowsHide: true })
  assert.equal(listing.status, 0, listing.stderr)
  const pairs = parsePairs(listing.stdout)
  assert.equal(pairs.get(process.pid), process.ppid)

  const childScript =
    "const { spawn } = require('node:child_process'); const grand = spawn(process.execPath, ['-e', 'console.log(\"ready\"); setInterval(() => {}, 60000)'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); grand.stdout.once('data', () => { console.log(grand.pid); }); setInterval(() => {}, 60000)"
  const proc = spawn(process.execPath, ['-e', childScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  const rootPid = proc.pid
  assert.ok(rootPid !== undefined)

  let grandPid: number | undefined
  try {
    grandPid = await new Promise<number>((resolve, reject) => {
      let out = ''
      let err = ''
      const cancel = backstop(10_000, () => reject(new Error(`timed out waiting for child pid: ${err}`)))
      proc.stderr.on('data', (chunk: Buffer) => {
        err += chunk
      })
      proc.stdout.on('data', (chunk: Buffer) => {
        out += chunk
        const pid = Number(out.trim())
        if (Number.isInteger(pid) && pid > 0) {
          cancel()
          resolve(pid)
        }
      })
      proc.once('exit', (code) => {
        cancel()
        reject(new Error(`child exited early (${code}): ${err}`))
      })
    })

    assert.equal(platform.treeAlive(rootPid), true)
    assert.deepEqual(
      platform.stillRunning([grandPid, rootPid, 999_999_999]),
      [rootPid, grandPid].sort((a, b) => a - b),
    )

    platform.killTree(rootPid, false)
    await new Promise<void>((resolve) => proc.once('close', () => resolve()))

    assert.equal(platform.treeAlive(rootPid), false)
    assert.deepEqual(platform.stillRunning([rootPid, grandPid]), [])
    assert.doesNotThrow(() => platform.killTree(rootPid, false))
  } finally {
    if (grandPid !== undefined) spawnSync('taskkill', ['/T', '/F', '/PID', String(grandPid)], { stdio: 'ignore', windowsHide: true })
    spawnSync('taskkill', ['/T', '/F', '/PID', String(rootPid)], { stdio: 'ignore', windowsHide: true })
  }
})
