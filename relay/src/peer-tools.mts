import { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import type { RelayLine } from '../../hooks/harness/core/wire-relay.ts'

export const STOPPED = 'the via agent stopped before the call finished'
type Answer = { readonly ok: boolean; readonly text: string }
export type Calls = {
  readonly run: string
  count: number
  readonly waiting: Map<string, (answer: Answer) => void>
  readonly serving: Set<Promise<void>>
}

const DESCRIPTION =
  'Send a message to another agent or session the person runs: `main` is the lead that started you, other names come from the agents tool, the sender of a message you received, or your task. Delivery is not a reply: an answer arrives later as a message to you.'
const LISTING =
  'List the agents you can message: `main` first, then the other agents of this session, each with the name `message` takes as `to`.'
const NEEDS = 'message needs to and message'
const MESSAGE_LIMIT = 65_536

const toolResult = ({ ok, text }: Answer) => ({ content: [{ type: 'text' as const, text }], ...(ok ? {} : { isError: true }) })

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

export const messageServer = (calls: Calls, out: (line: RelayLine) => void, session?: string) => {
  const server = new McpServer({ name: 'via', version: '1' })
  server.registerTool(
    'message',
    { description: DESCRIPTION, inputSchema: { to: z.string(), message: z.string().max(MESSAGE_LIMIT) } },
    ({ to, message }) => askPeer(calls, out, { to, message, session }),
  )
  server.registerTool('agents', { description: LISTING }, () =>
    asked(calls, (id) => ({ relay: 'peers', id, ...(session === undefined ? {} : { session }) }), out),
  )
  return server
}
