import { HOST_VALUE } from './remote'

export type PromptAdapter = {
  readonly name: string
  readonly install?: unknown
  readonly readOnly: 'enforced' | 'none'
  readonly thinking: readonly string[] | 'offered'
  readonly tools?: readonly string[]
  readonly toolList?: string
  readonly options?: true
  readonly forks?: 'anywhere' | 'in place'
  readonly optionExample?: string
}

export type HelpAdapter = PromptAdapter & {
  readonly bin: string
  readonly about: string
  readonly plan?: 'native'
  readonly defaultModel: boolean
  readonly models?: string
  readonly usage?: unknown
}

const VALUE = {
  model: /^[A-Za-z0-9_.:/*~@+][A-Za-z0-9_.:/*~@+-]*$/,
  tools: /^[A-Za-z0-9_*+,:.-]+$/,
  config: /^[A-Za-z0-9_.-]+=\S*$/,
  host: HOST_VALUE,
  fork: /^[\w@.-]+$/,
}
type PromptKey = keyof typeof VALUE
const NEUTRAL_LINE = /^(model|tools|thinking|effort|mode|config|host|fork):[ \t]*(.*?)[ \t]*$/
const ALIAS_LINE = /^([A-Za-z]+)-([A-Za-z]+):[ \t]*(.*?)[ \t]*$/
const HELP_LINE = /^([A-Za-z]+)-help[ \t]*$/i

export type PromptSpec = {
  prompt: string
  model?: string
  tools?: string
  config?: Record<string, string>
  host?: string
  fork?: string
  help?: boolean
  error?: string
}

export const isModel = (value: string) => VALUE.model.test(value)

const LISTED = 30
const DESCRIBED = 12

function helpName(line: string, adapter: PromptAdapter): boolean {
  const name = HELP_LINE.exec(line)?.[1]?.toLowerCase()
  return name === 'via' || name === adapter.name.toLowerCase()
}

function isHeader(line: string, adapter: PromptAdapter): boolean {
  if (helpName(line, adapter)) return true
  if (NEUTRAL_LINE.test(line)) return true
  return ALIAS_LINE.exec(line)?.[1] === adapter.name
}

const unknownKey = (adapter: PromptAdapter) =>
  `unknown key; known keys are model, tools, config, host and fork (or ${adapter.name}-model, ${adapter.name}-tools and so on).`

const THINKING_GONE = "thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max)."

const takesEffort = (adapter: PromptAdapter) => adapter.thinking === 'offered' || adapter.thinking.length > 0

const NOT_A_LINE: Record<string, (adapter: PromptAdapter) => string> = {
  thinking: () => THINKING_GONE,
  effort: (adapter) =>
    takesEffort(adapter)
      ? "effort: is not a prompt line: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max). An agent keeps the effort it started with, so start a new one to set another."
      : `effort: is not a prompt line: ${adapter.name} takes no thinking level; leave the Agent tool's effort out.`,
  mode: (adapter) =>
    `mode: is not a prompt line: ${adapter.name} runs in your Claude Code permission mode${adapter.readOnly === 'none' ? '' : '; add tools: read for a read-only run'}.`,
}

type Held = { readonly key: string; readonly value: string; readonly label: string }

function configWhy(held: Held, adapter: PromptAdapter): string | undefined {
  return adapter.options ? undefined : `${held.label} is not supported: ${adapter.name} takes no config options.`
}

function toolsWhy(held: Held, adapter: PromptAdapter): string | undefined {
  if (adapter.readOnly === 'none') return `${adapter.name} cannot enforce read-only tools, so a tools line is refused.`
  if (adapter.tools && !adapter.tools.includes(held.value))
    return `${held.label} must be ${adapter.tools.join(' or ')}, or left out; got ${JSON.stringify(held.value)}.`
  return undefined
}

const WHY: Partial<Record<PromptKey, (held: Held, adapter: PromptAdapter) => string | undefined>> = {
  config: configWhy,
  fork: (_, adapter) => (adapter.forks ? undefined : `fork is not supported: ${adapter.name} offers no way to fork a session.`),
  tools: toolsWhy,
}

function heldOf(line: string, adapter: PromptAdapter): Held {
  const neutral = NEUTRAL_LINE.exec(line)
  const alias = ALIAS_LINE.exec(line)
  const key = (neutral?.[1] ?? alias?.[2] ?? '').toLowerCase()
  return { key, value: neutral?.[2] ?? alias?.[3] ?? '', label: neutral ? key : `${adapter.name}-${key}` }
}

const suchAs = (adapter: PromptAdapter) => (adapter.optionExample ? `, such as ${adapter.optionExample}` : '')

function whyRefused(held: Held, adapter: PromptAdapter): string | undefined {
  if (Object.hasOwn(NOT_A_LINE, held.key)) return NOT_A_LINE[held.key]?.(adapter)
  if (!Object.hasOwn(VALUE, held.key)) return unknownKey(adapter)
  if (!VALUE[held.key as PromptKey].test(held.value))
    return held.key === 'config'
      ? `expected <option>=<value>${suchAs(adapter)}, or <option>= to drop it.`
      : held.key === 'host'
        ? 'expected <host> or <host>:<folder>, as ssh names the host, such as me@box:~/app.'
        : 'expected one whitespace-free value.'
  return WHY[held.key as PromptKey]?.(held, adapter)
}

type Asked = Omit<PromptSpec, 'prompt' | 'error' | 'help'>

function keep(asked: Asked, held: Held): void {
  if (held.key === 'config') {
    const at = held.value.indexOf('=')
    asked.config = { ...asked.config, [held.value.slice(0, at)]: held.value.slice(at + 1) }
  } else if (held.key === 'tools') asked.tools ??= held.value
  else if (held.key === 'host') asked.host ??= held.value
  else if (held.key === 'fork') asked.fork ??= held.value
  else asked.model ??= held.value
}

function headerLines(lines: readonly string[], adapter: PromptAdapter): number {
  let end = 0
  while (end < lines.length && isHeader(lines[end] ?? '', adapter)) end += 1
  return end
}

export function promptOf(text: string, adapter: PromptAdapter): PromptSpec {
  const lines = text.trimStart().split(/\r?\n/)
  const end = headerLines(lines, adapter)
  if (end === 0) return { prompt: text }

  const asked: Asked = {}
  let help = false
  for (const line of lines.slice(0, end)) {
    if (helpName(line, adapter)) {
      help = true
      continue
    }
    const held = heldOf(line, adapter)
    const why = whyRefused(held, adapter)
    if (why) return { prompt: text, error: `Invalid ${adapter.name} prompt line ${JSON.stringify(line)}: ${why}` }
    keep(asked, held)
  }
  const prompt = lines.slice(end).join('\n').trim()
  return help ? { prompt, help } : { prompt, ...asked }
}

function modelLines(adapter: HelpAdapter, models: readonly string[]): string[] {
  const name = adapter.name
  const shown = models.slice(0, LISTED)
  const more = models.length > shown.length ? ` and ${models.length - shown.length} more` : ''
  const offered = shown.length > 0 ? ` ${name} offers ${shown.join(', ')}${more}.` : ''
  return [
    `${name} prompt lines: put them at the top of the prompt, one per line, before the task. Each holds for this agent's later messages until a new line replaces it${adapter.tools ? '; a tools: read line holds for good' : ''}.`,
    `model: <id>         passed to ${adapter.bin} unchanged as its model.${offered}${adapter.models ? ` ${adapter.models}` : ''}`,
  ]
}

function modeLine(adapter: HelpAdapter): string {
  const plan =
    adapter.plan !== 'native' && adapter.readOnly === 'none'
      ? 'Plan: refused (no enforceable read-only mode).'
      : 'Plan: its own plan mode, or read-only where it has none.'
  return `mode (not a line)   ${adapter.name} runs in the user's Claude Code permission mode. Bypass: no sandbox and no permission prompts. ${plan} Any other mode: its own permissions, and its permission prompts go to the user (don't-ask denies them). Questions ${adapter.name} asks of its own reach the user in every mode.`
}

function toolsLine(adapter: HelpAdapter): string {
  const name = adapter.name
  if (adapter.readOnly === 'none') return `tools:              refused: ${name} cannot enforce read-only tools.`
  if (adapter.toolList) return `tools: <list>       ${adapter.toolList}`
  return `tools: ${(adapter.tools ?? []).join('|')}         optional. ${name} runs read-only and cannot edit files, in any mode, for the rest of this agent: start a new one to edit. read is the only value; without the line ${name} can edit, except in plan mode.`
}

export function effortThinking(adapter: PromptAdapter, effort: unknown): { readonly thinking?: string; readonly refused?: string } {
  if (effort === undefined) return {}
  if (adapter.thinking.length === 0) return { refused: `${adapter.name} takes no thinking level: leave the Agent tool's effort out.` }
  if (typeof effort !== 'string') return { refused: `effort must be a level (low, medium, high, xhigh, max); got ${String(effort)}.` }
  return { thinking: effort }
}

function effortLine(adapter: HelpAdapter): string {
  const name = adapter.name
  return takesEffort(adapter)
    ? `effort (not a line) the Agent tool's effort parameter sets ${name}'s thinking level (low, medium, high, xhigh, max); one the model does not offer is refused, naming those it does; none leaves ${name}'s own default. A follow-up message can't change it: start a new agent for another effort.`
    : `effort (not a line) refused: ${name} takes no thinking level; leave the Agent tool's effort out.`
}

function configLines(adapter: HelpAdapter): string[] {
  return adapter.options
    ? [
        `config: <id>=<v>    one of ${adapter.name}'s own options that tune its model, one per line${suchAs(adapter)}. Any other, such as a mode, is refused; an option the model does not offer is skipped with a warning naming those it does; a value the option does not offer fails the run, naming those it does; <id>= drops a held one; a read-only run takes none.`,
      ]
    : []
}

function steerLines(adapter: HelpAdapter): string[] {
  const name = adapter.name
  return [
    adapter.defaultModel
      ? `Model precedence: a model line, then the plugin's defaultModel setting, then ${name}'s own default.`
      : `Model precedence: a model line, then ${name}'s own default.`,
    'A message to a running agent reaches it at its next step; a message to an idle agent is a follow-up.',
    'A message starting interrupt: stops the current step and runs at once.',
  ]
}

const hostLines = (adapter: HelpAdapter): string[] => [
  `host: <host>[:<folder>]  optional. Runs ${adapter.name} on that machine over ssh (BatchMode, so a key or agent login), in that folder; ${adapter.install === undefined ? `${adapter.bin} and node` : `${adapter.bin}, node and npm`} must be on its PATH. Set it in the first message: the session stays on that machine.`,
]

const forkLines = (adapter: HelpAdapter): string[] =>
  adapter.forks
    ? [
        `fork: <agent>       starts this new agent from a copy of what another via:${adapter.name} agent knows, by its id or name, once that one's run has ended. That agent is left as it is. Model, tools and effort are this agent's own.`,
      ]
    : []

export function helpOf(adapter: HelpAdapter, models: readonly string[]): string {
  const lines = [
    ...modelLines(adapter, models),
    effortLine(adapter),
    modeLine(adapter),
    toolsLine(adapter),
    ...configLines(adapter),
    ...hostLines(adapter),
    ...forkLines(adapter),
    ...steerLines(adapter),
    `via itself ends a genuine answer with — answered by ${adapter.name}, <model>: never ask the agent for that line.`,
    'Example:',
  ]
  if (models[0]) lines.push(`model: ${models[0]}`)
  lines.push('Review the error handling in src/api.')
  return lines.join('\n')
}

function modelWords(adapter: HelpAdapter, models: readonly string[]): string {
  const effort = takesEffort(adapter) ? ", and the thinking level with the Agent tool's `effort`" : ''
  const pick = 'Pick the model with a first prompt line'
  if (models.length > 0 && models.length <= DESCRIBED) return `${pick} \`model: <id>\` (${models.join(', ')})${effort}.`
  return `${pick} such as \`model: ${models[0] ?? '<id>'}\`${effort}.${adapter.models ? ` ${adapter.models}` : ''}`
}

function configWords(adapter: HelpAdapter): string {
  if (!adapter.options) return ''
  const readOnly = adapter.readOnly === 'none' ? '' : '; read-only runs take none'
  return ` \`config: ${adapter.optionExample ?? '<option>=<value>'}\` sets a model option${readOnly}.`
}

export function descriptionOf(adapter: HelpAdapter, models: readonly string[]): string {
  const tail =
    adapter.readOnly === 'none'
      ? 'no prompt line changes it'
      : adapter.tools
        ? 'only a `tools: read` line changes it, to read-only'
        : 'only a `tools: read,grep,find,ls` line (or fewer) changes it, to read-only'
  const plan = adapter.usage ? ' `mcp__via__agents` (action usage) reports what is left of its plan.' : ''
  return `${adapter.about} ${modelWords(adapter, models)}${configWords(adapter)}${plan} It runs in the user's Claude Code permission mode (bypass: no sandbox, no prompts); ${tail}. A prompt of just \`via-help\` lists every option. SendMessage steers it mid-run; one starting \`interrupt:\` stops its step first.`
}

export function nearestModels(asked: string, models: readonly string[], count = 3): string[] {
  const parts = (id: string) =>
    new Set(
      id
        .toLowerCase()
        .split(/[/\-_.:~@+\s]+/)
        .filter(Boolean),
    )
  const provider = (id: string) => (id.includes('/') ? id.slice(0, id.indexOf('/')).toLowerCase() : '')
  const want = parts(asked)
  return models
    .filter((id) => id !== asked)
    .map((id) => {
      const have = parts(id)
      const shared = [...have].filter((p) => want.has(p))
      const named = shared.filter((p) => p !== provider(id)).length
      let prefix = 0
      while (prefix < id.length && id[prefix]?.toLowerCase() === asked[prefix]?.toLowerCase()) prefix += 1
      return { id, named, prefix, score: shared.length / new Set([...want, ...have]).size }
    })
    .filter((m) => m.named > 0)
    .sort((a, b) => b.score - a.score || b.prefix - a.prefix)
    .slice(0, count)
    .map((m) => m.id)
}
