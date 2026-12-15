import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { createWin32, platform } from '../../src/platform.mts'
import { descendantsOf, parsePairs } from '../../src/processes.mts'
import { backstop } from '../support/backstop.mts'

const onlyWindows = { skip: process.platform !== 'win32' && 'Windows only' }

test('parsePairs and descendantsOf parse Windows "pid ppid" output and handle empty listings', () => {
  assert.equal(parsePairs('').size, 0)
  assert.deepEqual(descendantsOf(parsePairs(''), 100), [])

  const listing = '100 1\r\n 200 100 \r\n300 200\r\n400 1\r\n\r\n'
  const pairs = parsePairs(listing)
  assert.equal(pairs.get(200), 100)
  assert.equal(pairs.get(300), 200)
  assert.deepEqual(descendantsOf(pairs, 100), [200, 300])
})

test('win32 listsPidAndParent uses PowerShell Get-CimInstance and not WMIC', () => {
  const win32 = createWin32()
  assert.equal(win32.listsPidAndParent.command, 'powershell.exe')
  assert.equal(win32.listsPidAndParent.args.includes('-NoProfile'), true)
  assert.equal(win32.listsPidAndParent.args.includes('-NonInteractive'), true)
  assert.equal(win32.listsPidAndParent.args.includes('-Command'), true)
  const script = win32.listsPidAndParent.args.at(-1) ?? ''
  assert.match(script, /Get-CimInstance\s+Win32_Process/)
  assert.doesNotMatch(script, /wmic/i)
})

test('win32 treeAlive and stillRunning keep their distinct meanings against a mocked process list', () => {
  const listing = '100 1\r\n200 100\r\n300 200\r\n400 1\r\n'
  const alive = new Set([300, 400])
  const win32 = createWin32({
    runSync: () => ({ status: 0, stdout: listing }),
    isPidAlive: (pid) => alive.has(pid),
  })

  assert.equal(win32.treeAlive(100), true)
  assert.deepEqual(win32.stillRunning([200, 100, 300]), [300])
  assert.deepEqual(win32.stillRunning([]), [])

  alive.delete(300)
  assert.equal(win32.treeAlive(100), false)
  assert.deepEqual(win32.stillRunning([300, 400]), [400])
})

test('win32 treeAlive handles an empty or failing process list without throwing', () => {
  const emptyWin32 = createWin32({
    runSync: () => ({ status: 0, stdout: '' }),
    isPidAlive: () => false,
  })
  assert.equal(emptyWin32.treeAlive(100), false)

  const failedWin32 = createWin32({
    runSync: () => ({ status: 1, stdout: '' }),
    isPidAlive: () => false,
  })
  assert.equal(failedWin32.treeAlive(100), false)
})

test('win32 killTree runs taskkill /T /F /PID, ignores exit 128, and surfaces other errors', () => {
  const calls: { command: string; args: readonly string[] }[] = []
  let nextResult: { status: number | null; stderr?: string; error?: Error } = { status: 0 }
  const win32 = createWin32({
    runSync: (command, args) => {
      calls.push({ command, args })
      return nextResult
    },
  })

  win32.killTree(4321)
  assert.deepEqual(calls.at(-1), { command: 'taskkill', args: ['/T', '/F', '/PID', '4321'] })

  nextResult = { status: 128, stderr: 'ERROR: The process "4321" not found.' }
  assert.doesNotThrow(() => win32.killTree(4321))

  nextResult = { status: 1, stderr: 'ERROR: Access is denied.' }
  assert.throws(() => win32.killTree(4321), /Access is denied/)

  nextResult = { status: null, error: new Error('spawn taskkill ENOENT') }
  assert.throws(() => win32.killTree(4321), /spawn taskkill ENOENT/)
})

test('win32 listsPidAndParent, killTree, treeAlive, and stillRunning work on real Windows processes', onlyWindows, async () => {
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

    platform.killTree(rootPid)
    await new Promise<void>((resolve) => proc.once('close', () => resolve()))

    assert.equal(platform.treeAlive(rootPid), false)
    assert.deepEqual(platform.stillRunning([rootPid, grandPid]), [])
    assert.doesNotThrow(() => platform.killTree(rootPid))
  } finally {
    if (grandPid !== undefined) spawnSync('taskkill', ['/T', '/F', '/PID', String(grandPid)], { stdio: 'ignore', windowsHide: true })
    spawnSync('taskkill', ['/T', '/F', '/PID', String(rootPid)], { stdio: 'ignore', windowsHide: true })
  }
})
