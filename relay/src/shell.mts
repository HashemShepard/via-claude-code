import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type * as v1 from '@agentclientprotocol/sdk/unstable'
import type { AskOption, QuestionReply, RelayLine } from '../../hooks/harness/core/wire-relay.ts'
import type { PeerServer } from './peer-servers.mts'

export type AskedCall = {
  readonly sessionId?: string
  readonly toolCallId?: string
  readonly title?: string | null
  readonly fallbackTitle?: string | null
  readonly kind?: string | null
  readonly rawInput?: unknown
}
export type SeenToolCall = AskedCall & { readonly toolCallId: string; readonly status?: string | null }
export type Picked = { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } }
export type Elicitation = v1.CreateElicitationRequest | v2.CreateElicitationRequest
export type Closed = 'closed' | 'failed' | 'unoffered' | 'timeout'
export type ImageBlock = { type: 'image'; mimeType: string; data: string }
export type Inbox = { readonly steer: (text: string) => void; readonly interrupt: (text: string) => void }
export type Answered = { readonly stopReason: string | null; readonly failed?: boolean }
export type Shell = {
  readonly input: ReadableStream<Uint8Array>
  readonly output: WritableStream<Uint8Array>
  readonly prompt: string
  readonly cwd: string
  readonly forget: string | undefined
  readonly quota: '1' | 'session' | undefined
  readonly peer: PeerServer | undefined
  readonly out: (event: RelayLine | v2.UpdateSessionNotification) => void
  readonly fail: (message: string) => never
  readonly end: (message: string) => never
  readonly reason: (error: unknown) => string
  readonly stop: (code: number, warn?: boolean) => Promise<void>
  readonly stopping: () => boolean
  readonly onConnect: (connection: { readonly signal: AbortSignal }) => void
  readonly closed: (error: unknown) => boolean
  readonly answered: (result: Answered) => void
  readonly attached: (text: string) => ImageBlock[]
  readonly savedUpdate: (update: v2.SessionUpdate) => v2.SessionUpdate
  readonly rememberToolCall: (sessionId: string, call: SeenToolCall) => void
  readonly ask: (call: AskedCall, options: readonly AskOption[]) => Picked | Promise<Picked>
  readonly refusesAsks: boolean
  readonly elicit: (request: Elicitation, signal: AbortSignal) => QuestionReply | Promise<QuestionReply>
  readonly completed: (elicitationId: string) => void
  readonly listen: (inbox: Inbox) => void
  readonly onCancel: (cancel: () => Promise<void>) => void
  readonly onClose: (close: () => Promise<Closed>, sessionId: string) => void
}
export type Driver = (shell: Shell) => Promise<Answered>
