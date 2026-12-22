import type { TurnStepChunk, TurnStepResult, TurnUsage } from 'claude-code'
import { each } from './core/writer'

export const HANDBACK_TOOL = 'SubagentHandback'

export function textChunks(text: string): TurnStepChunk[] {
  return [
    { kind: 'text', index: 0, text },
    { kind: 'stop', stopReason: 'end_turn', usage: null },
  ]
}

export async function* respond(
  event: { turnId: string; index: number },
  chunks: TurnStepChunk[],
  answer: string,
  toolUses: TurnStepResult['toolUses'] = [],
): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  yield* each(chunks)
  const stop = chunks.at(-1)
  return {
    turnId: event.turnId,
    index: event.index,
    answer,
    toolUses,
    stopReason: stop?.kind === 'stop' ? stop.stopReason : 'end_turn',
    usage: stop?.kind === 'stop' ? stop.usage : null,
  }
}

export type DeliverInput = { e: { turnId: string; index: number }; block: number; report: string; usage: TurnUsage | null }

export async function* deliver(
  name: string,
  { e: event, block, report, usage }: DeliverInput,
): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  const input = { message: report }
  const id = `toolu_${name}_${event.turnId.replace(/[^A-Za-z0-9_]/g, '_')}`
  return yield* respond(
    event,
    [
      { kind: 'tool', index: block, id, name: HANDBACK_TOOL },
      { kind: 'input', index: block, json: JSON.stringify(input) },
      { kind: 'stop', stopReason: 'tool_use', usage },
    ],
    report,
    [{ name: HANDBACK_TOOL, input }],
  )
}
