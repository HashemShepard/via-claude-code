import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { connect, createServer, type Socket } from 'node:net'
import { text } from 'node:stream/consumers'

const OUTLIVED_MS = 10_000
const CHILD = `const s = require('node:net').connect(process.argv[1]); setTimeout(() => s.end('child outlived'), ${OUTLIVED_MS})`

export const tether = async (path: string): Promise<void> => {
  const child = spawn(process.execPath, ['-e', CHILD, path], { stdio: 'ignore' })
  const own = connect(path)
  child.once('exit', () => own.end('harness outlived', () => process.exit(0)))
  await once(own, 'connect')
}

export const tethers = async (path: string, count: number) => {
  const server = createServer()
  const sockets: Socket[] = []
  const all = new Promise<void>((resolve) => {
    server.on('connection', (socket) => {
      if (sockets.push(socket) === count) resolve()
    })
  })
  server.listen(path)
  await once(server, 'listening')
  return {
    all,
    lastWords: async () => {
      const said = await Promise.all(sockets.map((socket) => text(socket).catch(() => '')))
      server.close()
      return said.filter(Boolean)
    },
  }
}
