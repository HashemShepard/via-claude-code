import type { Choice } from '../harness/adapter'
import type { PromptSpec } from '../harness/core/prompt'

function configOf(options: Readonly<Record<string, string>>): Readonly<Record<string, string>> | undefined {
  const kept = Object.entries(options).filter(([, value]) => value !== '')
  return kept.length > 0 ? Object.fromEntries(kept) : undefined
}

export function mergedOf(held: Choice | undefined, asked: PromptSpec, thinking: string | undefined): Choice {
  return {
    ...held,
    ...(asked.model ? { model: asked.model } : {}),
    ...(asked.tools ? { tools: asked.tools } : {}),
    thinking,
    ...(asked.config ? { config: configOf({ ...held?.config, ...asked.config }) } : {}),
  }
}

export function differs(merged: Choice, held: Choice | undefined): boolean {
  return (
    merged.model !== held?.model ||
    merged.tools !== held?.tools ||
    merged.thinking !== held?.thinking ||
    JSON.stringify(merged.config) !== JSON.stringify(held?.config)
  )
}
