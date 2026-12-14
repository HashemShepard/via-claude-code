import { type ChildProcessByStdio, spawn, spawnSync } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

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

export const platform: Platform = posix
