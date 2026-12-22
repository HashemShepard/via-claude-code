import { isRecord } from '../../shared/json'
import { unhidden } from '../../shared/text'
import type { Ask, Norm, Question } from './norm'
import type { AskOption, Heard, Unchecked } from './wire-relay'

const V1_DIFF = 'via/v1Diff'

export const relative = (title: string, cwd: string) =>
  cwd ? title.replace(new RegExp(`(^|[\\s'"(=])${cwd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`, 'g'), '$1') : title

export const clip = (text: string) => (text.length > 100 ? `${text.slice(0, 100)}…` : text)

export const cap = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)
export const tail = (text: string, max: number) => (text.length > max ? `…${text.slice(-max)}` : text)

const UNFINISHED: Readonly<Record<string, string>> = {
  refusal: "it refused this request, and its next turn won't include this message",
  max_tokens: 'its reply reached the output token limit',
  max_turn_requests: 'it reached its limit of model requests for this turn',
}
export const unfinished = (stopReason: unknown) => (typeof stopReason === 'string' ? UNFINISHED[stopReason] : undefined)

const tokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))

export function compactionOutput(compaction: { before?: number; after?: number; why?: string; summary?: string }): string {
  const sizes =
    compaction.before !== undefined
      ? `${tokens(compaction.before)}${compaction.after !== undefined ? ` → ${tokens(compaction.after)}` : ''} tokens`
      : ''
  const head = [sizes, compaction.why].filter(Boolean).join(' · ')
  return [head, compaction.summary?.trim()].filter(Boolean).join('\n\n')
}

const diffRows = (path: string, changed: string[]) =>
  changed.length > 40 ? `${[path, ...changed.slice(0, 40)].join('\n')}\n…` : [path, ...changed].join('\n')

function diffOf(path: string, oldText: string, newText: string): string {
  const before = oldText ? oldText.split('\n') : []
  const after = newText ? newText.split('\n') : []
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1
  let endBefore = before.length
  let endAfter = after.length
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1
    endAfter -= 1
  }
  return diffRows(path, [...before.slice(start, endBefore).map((l) => `- ${l}`), ...after.slice(start, endAfter).map((l) => `+ ${l}`)])
}

const sized = (bytes: number) =>
  bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

const resourceLinkText = (block: Record<string, unknown>) => {
  const link = `[Resource link: ${String(block.name ?? '')}] ${String(block.uri ?? '')}`
  return typeof block.description === 'string' && block.description ? `${link} (${block.description})` : link
}

const binaryLead = (block: Record<string, unknown>, resource: Record<string, unknown> | undefined, from: string) => {
  if (block.type === 'image') return `[Image from ${from}] `
  if (block.type === 'audio') return `[Audio from ${from}] `
  return resource ? `[Resource from ${from} at ${String(resource.uri ?? '')}] ` : undefined
}

const binaryText = (block: Record<string, unknown>, resource: Record<string, unknown> | undefined, lead: string) => {
  const mimeType = String((resource ?? block).mimeType ?? '') || 'unknown type'
  const relay = isRecord(block._meta) && isRecord(block._meta.relay) ? block._meta.relay : {}
  const size = typeof relay.size === 'number' ? relay.size : Math.floor((String(resource ? resource.blob : block.data).length * 3) / 4)
  if (typeof relay.saved === 'string') return `${lead}Binary content (${mimeType}, ${sized(size)}) saved to ${relay.saved}`
  const why = typeof relay.notSaved === 'string' ? relay.notSaved : 'the relay saves no files'
  return `${lead}Binary content (${mimeType}, ${size} bytes) could not be saved to disk: ${why}`
}

export function blockText(block: unknown, from: string): string {
  if (!isRecord(block)) return ''
  if (block.type === 'text') return typeof block.text === 'string' ? block.text : ''
  if (block.type === 'resource_link') return resourceLinkText(block)
  const resource = block.type === 'resource' && isRecord(block.resource) ? block.resource : undefined
  if (resource && typeof resource.text === 'string') return `[Resource from ${from} at ${String(resource.uri ?? '')}] ${resource.text}`
  const lead = binaryLead(block, resource, from)
  return lead === undefined ? '' : binaryText(block, resource, lead)
}

function patchRows(text: string): string[] {
  const rows: string[] = []
  let header = false
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git')) header = true
    else if (line.startsWith('@@')) header = false
    else if (!header && (line.startsWith('+') || line.startsWith('-'))) rows.push(`${line.slice(0, 1)} ${line.slice(1)}`)
  }
  return rows
}

function changesDiffOf(item: Record<string, unknown>, cwd: string): string {
  const changes = (Array.isArray(item.changes) ? item.changes.filter(isRecord) : []).flatMap((change) =>
    typeof change.path === 'string'
      ? [{ operation: typeof change.operation === 'string' ? change.operation : 'change', path: relative(change.path, cwd) }]
      : [],
  )
  const first = changes[0]
  if (!first) return ''
  const kept = isRecord(item._meta) && isRecord(item._meta[V1_DIFF]) ? item._meta[V1_DIFF] : undefined
  if (kept && typeof kept.newText === 'string')
    return diffOf(first.path, typeof kept.oldText === 'string' ? kept.oldText : '', kept.newText)
  const patch = isRecord(item.patch) && item.patch.format === 'git_patch' && typeof item.patch.text === 'string' ? item.patch.text : ''
  const rows = patchRows(patch)
  if (rows.length > 0) return diffRows(changes.map((change) => change.path).join(', '), rows)
  return changes.map((change) => `${change.operation} ${change.path}`).join('\n')
}

export function partsOf(content: unknown, cwd: string, from: string): string[] {
  const parts: string[] = []
  for (const item of Array.isArray(content) ? content.filter(isRecord) : []) {
    if (item.type === 'content' && blockText(item.content, from)) parts.push(blockText(item.content, from))
    else if (item.type === 'diff') {
      const shown = changesDiffOf(item, cwd)
      if (shown) parts.push(shown)
    }
  }
  return parts
}

export function outputOf(update: { readonly content?: unknown; readonly rawOutput?: unknown }, cwd: string, from: string): string {
  const parts = partsOf(update.content, cwd, from)
  const raw = update.rawOutput
  if (parts.length === 0 && raw !== undefined && raw !== null) {
    if (typeof raw === 'string') parts.push(raw)
    else if (isRecord(raw) && typeof raw.output === 'string') parts.push(raw.output)
    else if (!(isRecord(raw) && typeof raw.exit_code === 'number' && Object.keys(raw).length === 1)) parts.push(JSON.stringify(raw))
  }
  return cap(parts.join('\n').trim(), 2000)
}

export const planOf = (entries: unknown): Norm[] => {
  const kept = (Array.isArray(entries) ? entries.filter((entry) => isRecord(entry)) : []).flatMap((entry) =>
    typeof entry.content === 'string'
      ? [{ content: entry.content, status: typeof entry.status === 'string' ? entry.status : 'pending' }]
      : [],
  )
  return kept.length > 0 ? [{ k: 'plan', entries: kept }] : []
}

const trimmed = (value: unknown) => (typeof value === 'string' ? unhidden(value).trim() : '')
const severityLabel = (severity: unknown) => (severity === 'warning' ? 'Warning: ' : severity === 'error' ? 'Error: ' : '')

export function noticeText(title: unknown, description: unknown, severity: unknown): string {
  const head = trimmed(title)
  if (!head) return ''
  const more = trimmed(description)
  const detail = more ? `${/[.!?:]$/.test(head) ? '' : '.'} ${more}` : ''
  return `${severityLabel(severity)}${head}${detail}`
}

export function ask(event: Extract<Heard, { relay: 'ask' }>): Ask | undefined {
  if (typeof event.id !== 'string' || !Array.isArray(event.options)) return undefined
  const options = event.options
    .filter(isRecord)
    .map((o): Unchecked<AskOption> => o)
    .flatMap((o) =>
      typeof o.optionId === 'string' && typeof o.name === 'string' && typeof o.kind === 'string'
        ? [{ optionId: o.optionId, name: o.name, kind: o.kind }]
        : [],
    )
  return {
    id: event.id,
    title: typeof event.title === 'string' ? event.title : '',
    kind: typeof event.kind === 'string' ? event.kind : 'other',
    ...(typeof event.command === 'string' ? { command: event.command } : {}),
    ...(typeof event.message === 'string' ? { message: event.message } : {}),
    ...(event.dialog === 'confirm' || event.dialog === 'select' ? { dialog: event.dialog } : {}),
    options,
  }
}

function shownSchema(value: unknown, key = ''): unknown {
  if (typeof value === 'string') return key === 'title' || key === 'description' || key === 'default' ? unhidden(value) : value
  if (Array.isArray(value))
    return value.map((item) => (key === 'enumNames' && typeof item === 'string' ? unhidden(item) : shownSchema(item)))
  if (!isRecord(value)) return value
  const shown = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shownSchema(v, key === 'properties' ? '' : k)]))
  if (key === 'properties')
    return Object.fromEntries(
      Object.entries(shown).map(([name, field]) =>
        isRecord(field) && !field.title && unhidden(name) !== name ? [name, { ...field, title: unhidden(name) }] : [name, field],
      ),
    )
  const choices = value.enum
  if (Array.isArray(choices) && value.enumNames === undefined && choices.some((c) => typeof c === 'string' && unhidden(c) !== c))
    shown.enumNames = choices.map((c) => unhidden(String(c)))
  if (typeof value.const === 'string' && !value.title && unhidden(value.const) !== value.const) shown.title = unhidden(value.const)
  return shown
}

export function question(event: Extract<Heard, { relay: 'question' }>): Question | undefined {
  if (typeof event.id !== 'string' || typeof event.message !== 'string') return undefined
  const message = unhidden(event.message)
  if (event.mode === 'url') {
    let host: string
    try {
      const url = new URL(String(event.url))
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
      host = url.host
    } catch {
      return undefined
    }
    return typeof event.url === 'string' && typeof event.elicitationId === 'string'
      ? { id: event.id, message: `${message} (opens ${host})`, mode: 'url', url: event.url, elicitationId: event.elicitationId }
      : undefined
  }
  return event.mode === 'form' && isRecord(event.requestedSchema)
    ? {
        id: event.id,
        mode: 'form',
        message,
        requestedSchema: shownSchema(event.requestedSchema) as Record<string, unknown>,
        ...(event.person === true ? { person: true as const } : {}),
      }
    : undefined
}
