import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fromMcpServer } from '@agentclientprotocol/sdk/experimental/mcp-server'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import type { PeerReply, RelayLine } from '../../hooks/harness/core/wire-relay.ts'
import type { PeerServer } from './peer-servers.mts'

export type Peers = PeerServer & {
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
  'Send a message to another agent or session the person runs: `main` is the lead that started you, other names come from the agents tool or your task. Delivery is not a reply: an answer arrives later as a message to you.'
const LISTING =
  'List the agents you can message: `main` first, then the other agents of this session, each with the name `message` takes as `to`.'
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

const asked = async (calls: Calls, line: (id: string) => RelayLine, out: (line: RelayLine) => void) => {
  const id = `${calls.run}-p${++calls.count}`
  const answered = new Promise<Answer>((resolve) => calls.waiting.set(id, resolve))
  out(line(id))
  return toolResult(await answered)
}

type Sent = { readonly to: string; readonly message: string; readonly session: string | undefined }

const askPeer = (calls: Calls, out: (line: RelayLine) => void, { to, message, session }: Sent) =>
  to.trim() === '' || message.trim() === ''
    ? toolResult({ ok: false, text: NEEDS })
    : asked(calls, (id) => ({ relay: 'peer', id, to, message, ...(session === undefined ? {} : { session }) }), out)

const messageServer = (calls: Calls, out: (line: RelayLine) => void, session?: string) => {
  const server = new McpServer({ name: 'via', version: '1' })
  server.registerTool(
    'message',
    { description: DESCRIPTION, inputSchema: { to: z.string(), message: z.string().max(MESSAGE_LIMIT) } },
    ({ to, message }) => askPeer(calls, out, { to, message, session }),
  )
  server.registerTool('agents', { description: LISTING }, () => asked(calls, (id) => ({ relay: 'peers', id }), out))
  return server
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
