import type { Choice } from '../harness/adapter'
import type { PromptSpec } from '../harness/core/prompt'

function configOf(options: Readonly<Record<string, string>>): Readonly<Record<string, string>> | undefined {
  const kept = Object.entries(options).filter(([, value]) => value !== '')
  return kept.length > 0 ? Object.fromEntries(kept) : undefined
}

const sameMachine = (asked: string, held: string | undefined) => !asked.includes(':') && held?.split(':')[0] === asked

export function mergedOf(held: Choice | undefined, asked: PromptSpec, thinking: string | undefined): Choice {
  return {
    ...held,
    ...(asked.model ? { model: asked.model } : {}),
    ...(asked.tools ? { tools: asked.tools } : {}),
    ...(asked.host && !sameMachine(asked.host, held?.host) ? { host: asked.host } : {}),
    thinking,
    ...(asked.config ? { config: configOf({ ...held?.config, ...asked.config }) } : {}),
  }
}

export function differs(merged: Choice, held: Choice | undefined): boolean {
  return (
    merged.model !== held?.model ||
    merged.tools !== held?.tools ||
    merged.host !== held?.host ||
    merged.thinking !== held?.thinking ||
    JSON.stringify(merged.config) !== JSON.stringify(held?.config)
  )
}

export function moved(record: { session?: string; choice?: Choice }, asked: PromptSpec, name: string): string | undefined {
  const held = record.choice?.host
  if (asked.host === undefined || record.session === undefined || asked.host === held || sameMachine(asked.host, held)) return undefined
  return `This ${name} agent runs on ${held ?? 'this machine'}, where its session is: a host line cannot move it. Start a new agent to run on ${asked.host}.`
}
