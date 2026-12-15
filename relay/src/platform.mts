import { type ChildProcessByStdio, spawn, spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import type { Readable, Writable } from 'node:stream'
import { spawn as crossSpawn } from 'cross-spawn'
import { pathCandidates } from '../../hooks/harness/core/path.ts'

export type Harness = ChildProcessByStdio<Writable, Readable, null>

export type Platform = {
  spawnHarness(bin: string, args: readonly string[]): Harness
  readonly listsPidAndParent: { readonly command: string; readonly args: readonly string[] }
  killTree(pid: number): void
  treeAlive(pid: number): boolean
  stillRunning(pids: readonly number[]): number[]
}

const posix: Platform = {
  spawnHarness: (bin, args) => spawn(bin, args, { stdio: ['pipe', 'pipe', 'inherit'], detached: true }),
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

const win32: Platform = {
  ...posix,
  spawnHarness: (bin, args) =>
    crossSpawn(resolveCommand(bin), args, { stdio: ['pipe', 'pipe', 'inherit'], detached: false, windowsHide: true }),
}

export const platform: Platform = process.platform === 'win32' ? win32 : posix
