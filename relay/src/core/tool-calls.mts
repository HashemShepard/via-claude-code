import type { AskedCall, SeenToolCall } from '../shell.mts'

const FINISHED = new Set(['completed', 'failed', 'cancelled'])

export type ToolCallMemory = {
  readonly remember: (sessionId: string, call: SeenToolCall) => void
  readonly known: (sessionId: string, toolCallId?: string) => AskedCall | undefined
}

export const toolCallMemory = (): ToolCallMemory => {
  const calls = new Map<string, AskedCall>()
  const keyOf = (sessionId: string, toolCallId: string) => `${sessionId}\n${toolCallId}`
  const known = (sessionId: string, toolCallId?: string): AskedCall | undefined =>
    toolCallId === undefined ? undefined : calls.get(keyOf(sessionId, toolCallId))
  const remember = (sessionId: string, call: SeenToolCall): void => {
    const key = keyOf(sessionId, call.toolCallId)
    if (call.status && FINISHED.has(call.status)) {
      calls.delete(key)
      return
    }
    const prior = calls.get(key)
    calls.set(key, {
      toolCallId: call.toolCallId,
      title: call.title || prior?.title,
      kind: call.kind || prior?.kind,
      rawInput: call.rawInput ?? prior?.rawInput,
    })
  }
  return { remember, known }
}
