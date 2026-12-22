import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'

const OUTLIVED_MS = 10_000

export const hangUp = (pipe: string): void => {
  const child = spawn(process.execPath, ['-e', `setTimeout(() => console.error('child outlived'), ${OUTLIVED_MS})`], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  child.once('exit', () => {
    console.error('harness outlived')
    process.exit(0)
  })
  const toNull = (fd: number) => {
    closeSync(fd)
    openSync('/dev/null', 'r+')
  }
  const tell = () => console.error(`hung up ${process.pid} ${child.pid}`)
  if (pipe === 'stdin')
    process.stdin
      .once('close', () => {
        toNull(0)
        tell()
      })
      .destroy()
  else {
    tell()
    toNull(1)
  }
}
