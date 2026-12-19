import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fromMcpServer } from '@agentclientprotocol/sdk/experimental/mcp-server'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createMcpHandler } from '@modelcontextprotocol/server'
import type { PeerReply, RelayLine } from '../../hooks/harness/core/wire-relay.ts'
import type { PeerServer } from './peer-servers.mts'
import { type Calls, messageServer, STOPPED } from './peer-tools.mts'

export type Peers = PeerServer & {
  readonly reply: (line: PeerReply) => boolean
  readonly close: () => Promise<void>
}

const send = (res: ServerResponse, status: number) =>
  new Promise<void>((resolve) => {
    if (res.destroyed) return resolve()
    res.once('close', resolve)
    res.writeHead(status).end()
  })

const authorized = (req: IncomingMessage, token: string) => {
  const given = Buffer.from(req.headers.authorization ?? '')
  const expected = Buffer.from(`Bearer ${token}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export const openPeers = async (run: string, out: (line: RelayLine) => void): Promise<Peers> => {
  const token = randomBytes(32).toString('hex')
  const calls: Calls = { run, count: 0, waiting: new Map(), serving: new Set() }
  const http = createMcpHandler(() => messageServer(calls, out))
  const serve = toNodeHandler(http)
  const overAcp = fromMcpServer((_request, acp) => messageServer(calls, out, acp.sessionId))
  const server = createServer((req, res) => {
    req.on('error', () => {})
    res.on('error', () => {})
    if (!authorized(req, token)) return void send(res, 401)
    if (new URL(req.url ?? '/', 'http://127.0.0.1').pathname !== '/mcp') return void send(res, 404)
    const served = serve(req, res).catch(() => (res.headersSent ? undefined : send(res, 500)))
    calls.serving.add(served)
    void served.finally(() => calls.serving.delete(served))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const { port } = server.address() as AddressInfo
  return {
    endpoint: { url: `http://127.0.0.1:${port}/mcp`, token },
    handler: overAcp.handler,
    reply: ({ peer, ok, text }) => {
      const answerIt = calls.waiting.get(peer)
      if (answerIt === undefined) return false
      calls.waiting.delete(peer)
      answerIt({ ok, text })
      return true
    },
    close: async () => {
      for (const answerIt of calls.waiting.values()) answerIt({ ok: false, text: STOPPED })
      calls.waiting.clear()
      await Promise.allSettled([...calls.serving, http.close(), overAcp.close()])
      server.close()
      server.closeAllConnections()
    },
  }
}
