import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import * as z from 'zod/v4'
import type { PeerReply, RelayLine } from '../../hooks/harness/core/wire-relay.ts'
import type { PeerEndpoint } from './peer-servers.mts'

export type Peers = {
  readonly endpoint: PeerEndpoint
  readonly reply: (line: PeerReply) => boolean
  readonly close: () => Promise<void>
}
type Answer = { readonly ok: boolean; readonly text: string }
type Calls = {
  readonly run: string
  count: number
  readonly waiting: Map<string, (answer: Answer) => void>
  readonly serving: Set<Promise<void>>
}

const DESCRIPTION =
  'Send a message to another agent or session the person runs: `main` is the lead that started you, other names come from your task. Delivery is not a reply: an answer arrives later as a message to you.'
const STOPPED = 'the via agent stopped before the call finished'
const NEEDS = 'message needs to and message'
const MESSAGE_LIMIT = 65_536

const toolResult = ({ ok, text }: Answer) => ({ content: [{ type: 'text' as const, text }], ...(ok ? {} : { isError: true }) })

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

const askPeer = async (calls: Calls, out: (line: RelayLine) => void, to: string, message: string) => {
  if (to.trim() === '' || message.trim() === '') return toolResult({ ok: false, text: NEEDS })
  const id = `${calls.run}-p${++calls.count}`
  const answered = new Promise<Answer>((resolve) => calls.waiting.set(id, resolve))
  out({ relay: 'peer', id, to, message })
  return toolResult(await answered)
}

const messageServer = (calls: Calls, out: (line: RelayLine) => void) => {
  const server = new McpServer({ name: 'via', version: '1' })
  server.registerTool(
    'message',
    { description: DESCRIPTION, inputSchema: { to: z.string(), message: z.string().max(MESSAGE_LIMIT) } },
    ({ to, message }) => askPeer(calls, out, to, message),
  )
  return server
}

const serve = async (calls: Calls, req: IncomingMessage, res: ServerResponse, out: (line: RelayLine) => void) => {
  const server = messageServer(calls, out)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.once('close', () => {
    void transport.close()
    void server.close()
  })
  await server.connect(transport)
  await transport.handleRequest(req, res)
}

export const openPeers = async (run: string, out: (line: RelayLine) => void): Promise<Peers> => {
  const token = randomBytes(32).toString('hex')
  const calls: Calls = { run, count: 0, waiting: new Map(), serving: new Set() }
  const server = createServer((req, res) => {
    req.on('error', () => {})
    res.on('error', () => {})
    if (!authorized(req, token)) return void send(res, 401)
    if (new URL(req.url ?? '/', 'http://127.0.0.1').pathname !== '/mcp') return void send(res, 404)
    const served = serve(calls, req, res, out).catch(() => (res.headersSent ? undefined : send(res, 500)))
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
      await Promise.allSettled(calls.serving)
      server.close()
      server.closeAllConnections()
    },
  }
}
