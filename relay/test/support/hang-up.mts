import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'

const OUTLIVED_MS = 10_000
const CHILD = `setTimeout(() => console.error('child outlived'), ${OUTLIVED_MS})`

export type HangUp = 'stdin' | 'stdout' | 'killed' | 'killed, its child in its own group'

const toNull = (fd: number) => {
  closeSync(fd)
  openSync('/dev/null', 'r+')
}

const childOf = (how: HangUp) => {
  if (how === 'stdin' || how === 'stdout') return spawn(process.execPath, ['-e', CHILD], { stdio: ['ignore', 'ignore', 'inherit'] })
  const apart = how !== 'killed'
  return spawn(process.execPath, ['-e', CHILD], { stdio: ['ignore', 'inherit', apart ? 'ignore' : 'inherit'], detached: apart })
}

export const hangUp = (how: HangUp): void => {
  const child = childOf(how)
  child.once('exit', () => {
    console.error('harness outlived')
    process.exit(0)
  })
  const tell = () => console.error(`hung up ${process.pid} ${child.pid}`)
  if (how === 'stdin') {
    process.stdin
      .once('close', () => {
        toNull(0)
        tell()
      })
      .destroy()
    return
  }
  tell()
  if (how === 'stdout') toNull(1)
  else process.kill(process.pid, 'SIGKILL')
}
