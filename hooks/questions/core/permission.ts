import type { Ask } from '../../harness/core/norm'
import { unhidden } from '../../shared/text'

const VERB: Record<string, string> = { execute: 'run', edit: 'edit', delete: 'delete', move: 'move', fetch: 'fetch', read: 'read' }
const shown = (text: string) => unhidden(text.replace(/\r?\n/g, ' ⏎ ')).trim()

function offerChoice(choices: Map<string, string | null>, option: Ask['options'][number]) {
  if (!choices.has(shown(option.name) || option.kind)) choices.set(shown(option.name) || option.kind, option.optionId)
}

function choiceMaps(ask: Ask, denyId: string | null) {
  const choices = new Map<string, string | null>()
  const typed = new Map<string, string>()
  for (const [position, option] of ask.options.entries()) {
    const named = option.name.trim().toLowerCase()
    if (named && !typed.has(named)) typed.set(named, option.optionId)
    if (position < (ask.options.length > 4 ? 3 : 4)) offerChoice(choices, option)
  }
  if ((ask.options.length > 4 || choices.size < 2) && !choices.has('Deny')) choices.set('Deny', denyId)
  return { choices, typed }
}

export function permissionOf(ask: Ask) {
  const allow = ask.options.filter((option) => option.kind === 'allow_once')
  const always = ask.options.filter((option) => option.kind === 'allow_always')
  const deny = ask.options.find((option) => option.kind === 'reject_once') ?? ask.options.find((option) => option.kind === 'reject_always')
  const denyId = deny?.optionId ?? null
  if (ask.dialog === 'select') return { ...choiceMaps(ask, denyId), denyId }
  const choices = new Map<string, string | null>()
  for (const option of [...allow.slice(0, 1), ...always.slice(0, 2), ...(deny ? [deny] : [])]) offerChoice(choices, option)
  if (choices.size < 2 || !deny) choices.set('Deny', denyId)
  return { choices, denyId, typed: new Map<string, string>() }
}

export function permissionText(ask: Ask, harness: string): string {
  if (ask.dialog !== undefined) {
    const title = shown(ask.title).replace(/[:.]+$/, '')
    return `${harness} asks: ${title}${title.endsWith('?') ? '' : '?'}${ask.message ? `\n\n${shown(ask.message)}` : ''}`
  }
  const what = shown(ask.command ?? ask.title) || 'a tool'
  return `${harness} wants to ${VERB[ask.kind] ?? 'use'} ${ask.command ? `\`${what}\`` : what}. Allow it?`
}
