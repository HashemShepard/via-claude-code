import { type ChildProcessByStdio, spawn, spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import type { Readable, Writable } from 'node:stream'
import { spawn as crossSpawn } from 'cross-spawn'
import { pathCandidates } from '../../hooks/harness/core/path.ts'

export type Harness = ChildProcessByStdio<Writable, Readable, null>

export type Platform = {
  spawnHarness(bin: string, args: readonly string[], extra: Readonly<Record<string, string>>): Harness
  readonly listsPidAndParent?: { readonly command: string; readonly args: readonly string[] }
  killTree(pid: number, exited: boolean): void
  treeAlive(pid: number): boolean
  stillRunning(pids: readonly number[]): number[]
}

export const harnessEnv = (extra: Readonly<Record<string, string>>) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('RELAY_'))),
  ...extra,
})

const posix: Platform = {
  spawnHarness: (bin, args, extra) => spawn(bin, args, { stdio: ['pipe', 'pipe', 'inherit'], detached: true, env: harnessEnv(extra) }),
  listsPidAndParent: { command: 'ps', args: ['-A', '-o', 'pid=,ppid='] },
  killTree: (pid) => {
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {}
  },
  treeAlive: (pid) => {
    try {
      process.kill(-pid, 0)
      return true
    } catch {
      return false
    }
  },
  stillRunning: (pids) => {
    if (pids.length === 0) return []
    const ps = spawnSync('ps', ['-o', 'pid=,stat=', '-p', pids.join(',')], { encoding: 'utf8' })
    const still: number[] = []
    for (const line of (ps.stdout ?? '').split('\n')) {
      const parts = line.trim().split(/\s+/)
      const pid = Number(parts[0])
      const stat = parts[1] ?? ''
      if (!Number.isInteger(pid) || stat === '' || stat.includes('Z') || stat.includes('E')) continue
      still.push(pid)
    }
    return still.sort((a, b) => a - b)
  },
}

const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

const resolveCommand = (bin: string): string => {
  const path = process.env.PATH ?? process.env.Path ?? ''
  const pathext = process.env.PATHEXT ?? process.env.PathExt ?? '.COM;.EXE;.BAT;.CMD'
  const found = pathCandidates(bin, path, pathext).find(isFile)
  if (found === undefined) throw new Error(`${bin} is not on PATH (PATHEXT ${pathext})`)
  return found
}

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

type RunSyncResult = {
  readonly status: number | null
  readonly stdout?: string | null
  readonly stderr?: string | null
  readonly error?: Error
}

export type Win32Host = {
  readonly runSync?: (command: string, args: readonly string[]) => RunSyncResult
  readonly isPidAlive?: (pid: number) => boolean
}

const defaultRunSync = (command: string, args: readonly string[]): RunSyncResult =>
  spawnSync(command, args, { encoding: 'utf8', windowsHide: true })

export const createWin32 = (host: Win32Host = {}): Platform => {
  const runSync = host.runSync ?? defaultRunSync
  const alive = host.isPidAlive ?? pidAlive
  return {
    spawnHarness: (bin, args, extra) =>
      crossSpawn(resolveCommand(bin), args, {
        stdio: ['pipe', 'pipe', 'inherit'],
        detached: false,
        windowsHide: true,
        env: harnessEnv(extra),
      }),
    killTree: (pid, exited) => {
      if (!exited) runSync('taskkill', ['/T', '/F', '/PID', String(pid)])
    },
    treeAlive: alive,
    stillRunning: (pids) => pids.filter(alive).sort((a, b) => a - b),
  }
}

const win32: Platform = createWin32()

export const commandOf = (bin: string): string => (process.platform === 'win32' ? resolveCommand(bin) : bin)

export const platform: Platform = process.platform === 'win32' ? win32 : posix
