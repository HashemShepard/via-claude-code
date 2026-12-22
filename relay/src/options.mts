import { env } from './env.mts'
import type { Shell } from './shell.mts'

type Fail = Shell['fail']
type Choice = { readonly value: string }
type Group = { readonly options: readonly Choice[] }
export type Wanted = { readonly configId: string; readonly value: unknown; readonly forModel: string }
export type Surface = {
  readonly fail: Fail
  readonly forModel: string
  readonly find: (configId: string) => { readonly reserved: boolean } | undefined
  readonly settable: () => string[]
  readonly warn: (title: string) => void
  readonly set: (configId: string, value: unknown) => Promise<void>
}

export type Tuning = {
  readonly modeId: string | undefined
  readonly options: Record<string, unknown>
  readonly extra: Record<string, unknown>
}

const TUNING = ['model_config', 'speed']

export const isReserved = (id: string, category: unknown): boolean => !TUNING.includes(String(category)) || id === 'mode' || id === 'model'

const envObject = (name: 'RELAY_CONFIG' | 'RELAY_OPTIONS' | 'RELAY_SESSION_META', fail: Fail): Record<string, unknown> => {
  try {
    return JSON.parse(env[name] || '{}') as Record<string, unknown>
  } catch {
    return fail(`${name} is not a JSON object`)
  }
}

export const currentModel = (option: object | undefined): string | undefined =>
  option && 'currentValue' in option && typeof option.currentValue === 'string' ? option.currentValue : undefined

export const modelSuffix = (option: object | undefined): string => {
  const name = currentModel(option)
  return name === undefined ? '' : ` for ${name}`
}

export const noOption = (configId: string, forModel: string): string => `the agent offers no ${configId} option${forModel}`

export const refusedOption = (wanted: Wanted, because: string): string =>
  `the agent refused ${wanted.configId} ${String(wanted.value)}: ${because}`

export const checkSelect = (fail: Fail, wanted: Wanted, choices: readonly (Choice | Group)[]): void => {
  const values = choices.flatMap((o) => ('options' in o ? o.options : [o])).map((o) => o.value)
  if (!values.includes(wanted.value as string))
    fail(`the agent offers ${wanted.configId} ${values.join(', ')}${wanted.forModel}, not ${String(wanted.value)}`)
}

const reservedMessage = (configId: string, settable: string[]): string =>
  `${configId} is not an option a config line sets: only ones that tune the model, ${settable.length > 0 ? `such as ${settable.join(', ')}` : 'and the agent offers none'}. config: ${configId}= drops it.`

const tuneOne = async (surface: Surface, configId: string, value: unknown): Promise<void> => {
  const option = surface.find(configId)
  if (option?.reserved) surface.fail(reservedMessage(configId, surface.settable()))
  if (option === undefined) {
    const title = `${noOption(configId, surface.forModel)}, so this run goes without it; it offers ${surface.settable().join(', ') || 'none'}. config: ${configId}= drops it.`
    surface.warn(title)
    return
  }
  await surface.set(configId, value)
}

export const tune = async (surface: Surface, options: Record<string, unknown>, extra: Record<string, unknown>): Promise<void> => {
  for (const [configId, value] of Object.entries(options)) await tuneOne(surface, configId, value)
  for (const [configId, value] of Object.entries(extra)) await surface.set(configId, value)
}

export const sessionMeta = (fail: Fail): { _meta?: Record<string, unknown> } =>
  env.RELAY_SESSION_META ? { _meta: envObject('RELAY_SESSION_META', fail) } : {}

export const readTuning = (shell: Shell): Tuning => {
  const modeId = env.RELAY_AGENT_MODE
  const extra = envObject('RELAY_CONFIG', shell.fail)
  const options = envObject('RELAY_OPTIONS', shell.fail)
  return { modeId, options, extra }
}
