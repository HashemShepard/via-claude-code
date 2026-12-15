export type Timer = { cancel: () => void }

export type StepUsage = {
  model: string
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

type StepStop =
  | 'end_turn'
  | 'max_tokens'
  | 'stop_sequence'
  | 'tool_use'
  | 'pause_turn'
  | 'compaction'
  | 'refusal'
  | 'model_context_window_exceeded'
  | null

export type StepChunk =
  | { kind: 'text'; index: number; text: string }
  | { kind: 'thinking'; index: number; text: string }
  | { kind: 'tool'; index: number; id: string; name: string }
  | { kind: 'input'; index: number; json: string }
  | { kind: 'stop'; stopReason: StepStop; usage: StepUsage | null }
  | { kind: 'engine'; ref: number }

export type StepResult = {
  turnId: string
  index: number
  answer: string
  toolUses: readonly { name: string; input: unknown }[]
  stopReason: StepStop
  usage: StepUsage | null
}

export type Piece = { stream: 'stdout' | 'stderr'; text: string }

export type Exit = { code: number | null; signal: string | null }

export type Feed = AsyncGenerator<Piece, Exit> & { readonly result: Promise<Exit> }

export const NO_OUTPUT = 'Done; no output reported.'
