export type UsageRead = 'inputTokens' | 'cachedReadTokens' | 'cachedWriteTokens' | 'outputTokens' | 'totalTokens'

export type Read = {
  agent_message_chunk: 'content' | 'messageId'
  agent_thought_chunk: 'content' | 'messageId'
  agent_message: 'messageId' | 'content'
  user_message: never
  user_message_chunk: never
  agent_thought: 'messageId' | 'content'
  state_update: 'state' | 'stopReason' | 'usage' | 'error'
  tool_call_update: 'toolCallId' | 'title' | 'kind' | 'status' | 'locations' | 'content' | 'rawOutput'
  tool_call_content_chunk: 'toolCallId' | 'content'
  terminal_update: 'terminalId' | 'output' | 'exitStatus'
  terminal_output_chunk: 'terminalId' | 'data'
  plan_update: 'plan'
  compaction_summary_chunk: 'compactionId' | 'content'
  compaction_update: 'compactionId' | 'summary' | 'status' | 'error'
  usage_update: 'used'
  subagent_update: 'sessionId' | 'title' | 'description' | 'state'
  session_message: 'messageId' | 'senderSessionId' | 'recipientSessionId' | 'senderMessageId' | 'recipientMessageId' | 'content'
  session_message_chunk: 'messageId' | 'content'
  config_option_update: 'configOptions'
  notice: 'severity' | 'title' | 'description'
}

export type SessionUpdate = {
  [K in keyof Read]: { readonly sessionUpdate: K } & { readonly [F in Read[K] & string]?: unknown }
}[keyof Read]

export type ContentRead = {
  content: 'content'
  diff: 'changes' | 'patch' | '_meta'
  terminal: 'terminalId'
}
export type DiffChangeRead = 'operation' | 'path'
export type DiffPatchRead = 'format' | 'text'
export type TerminalOutputRead = 'data'
export type TerminalExitRead = 'exitCode'
export type PlanItemsRead = 'type' | 'entries'
