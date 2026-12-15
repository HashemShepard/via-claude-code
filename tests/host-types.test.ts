import type { Timer as HostTimer, ProcessSpawnChunk, ProcessSpawnResult, TurnStepChunk, TurnStepResult, TurnUsage } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Exit, Piece, StepChunk, StepResult, StepUsage, Timer } from '../hooks/run/core/step'

type Fits<From, To> = [From] extends [To] ? true : never

const fits: readonly true[] = [
  true satisfies Fits<StepChunk, TurnStepChunk>,
  true satisfies Fits<TurnStepChunk, StepChunk>,
  true satisfies Fits<StepResult, TurnStepResult>,
  true satisfies Fits<TurnStepResult, StepResult>,
  true satisfies Fits<StepUsage, TurnUsage>,
  true satisfies Fits<TurnUsage, StepUsage>,
  true satisfies Fits<HostTimer, Timer>,
  true satisfies Fits<ProcessSpawnChunk, Piece>,
  true satisfies Fits<ProcessSpawnResult, Exit>,
]

test("the core's step and feed types and Claude Code's fit, so the core needs no claude-code import", () => {
  expect(fits).toHaveLength(9)
})
