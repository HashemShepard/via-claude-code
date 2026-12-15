import * as acp from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type { Link } from './client-v2-state.mts'
import { env } from './env.mts'
import { checkSelect, envObject, isReserved, modelSuffix, noOption, refusedOption, type Surface, tune, type Wanted } from './options.mts'
import type { Shell } from './shell.mts'

export type Tuning = {
  readonly modeId: string | undefined
  readonly options: Record<string, unknown>
  readonly extra: Record<string, unknown>
}
type Tuned = { configOptions: acp.SessionConfigOption[] }

const applyMode = async (link: Link, tuned: Tuned, mode: string): Promise<void> => {
  const { ctx, shell, id } = link
  const option = tuned.configOptions.find((o) => o.category === 'mode')
  if (option === undefined) return shell.fail(`the agent refused mode ${mode}: it offers no mode option`)
  const set = await ctx
    .request(acp.methods.agent.session.setConfigOption, { sessionId: id, configId: option.configId, type: 'id', value: mode })
    .catch((error: unknown) => shell.fail(`the agent refused mode ${mode}: ${shell.reason(error)}`))
  tuned.configOptions = set.configOptions ?? tuned.configOptions
}

type ConfigBody = { readonly type: 'id'; readonly value: string } | { readonly type: 'boolean'; readonly value: boolean }

const sendOption = async (link: Link, tuned: Tuned, wanted: Wanted, body: ConfigBody): Promise<void> => {
  const set = await link.ctx
    .request(acp.methods.agent.session.setConfigOption, { sessionId: link.id, configId: wanted.configId, ...body })
    .catch((error: unknown) => link.shell.fail(refusedOption(wanted, link.shell.reason(error))))
  tuned.configOptions = set.configOptions ?? tuned.configOptions
}

const setOption = async (link: Link, tuned: Tuned, wanted: Wanted): Promise<void> => {
  const { configId, value, forModel } = wanted
  const { fail } = link.shell
  if (typeof value !== 'string') fail(`${configId} must be a string`)
  const option = tuned.configOptions.find((o) => o.configId === configId)
  if (option === undefined) return fail(noOption(configId, forModel))
  if (acp.SessionConfigOption.isSelect(option)) checkSelect(fail, wanted, option.options)
  if (acp.SessionConfigOption.isBoolean(option) && value !== 'true' && value !== 'false')
    fail(`the agent offers ${configId} true, false${forModel}, not ${String(value)}`)
  const body: ConfigBody = acp.SessionConfigOption.isBoolean(option)
    ? { type: 'boolean', value: value === 'true' }
    : { type: 'id', value: value as string }
  await sendOption(link, tuned, wanted, body)
}

const surfaceOf = (link: Link, tuned: Tuned, forModel: string): Surface => ({
  fail: link.shell.fail,
  forModel,
  find: (configId) => {
    const option = tuned.configOptions.find((o) => o.configId === configId)
    return option && { reserved: isReserved(option.configId, option.category) }
  },
  settable: () => tuned.configOptions.filter((o) => !isReserved(o.configId, o.category)).map((o) => o.configId),
  warn: (title) => link.shell.out({ sessionId: link.id, update: { sessionUpdate: 'notice', severity: 'warning', title } }),
  set: (configId, value) => setOption(link, tuned, { configId, value, forModel }),
})

export const configure = async (
  link: Link,
  tuning: Tuning,
  opened: { configOptions?: acp.SessionConfigOption[] },
): Promise<acp.SessionConfigOption[]> => {
  const { modeId, options, extra } = tuning
  const tuned: Tuned = { configOptions: opened.configOptions ?? [] }
  if (modeId) await applyMode(link, tuned, modeId)
  const model = env.RELAY_MODEL
  if (model) await sendOption(link, tuned, { configId: 'model', value: model, forModel: '' }, { type: 'id', value: model })
  const forModel = modelSuffix(tuned.configOptions.find((o) => o.configId === 'model'))
  await tune(surfaceOf(link, tuned, forModel), options, extra)
  if (modeId && Object.keys(options).length > 0) await applyMode(link, tuned, modeId)
  return tuned.configOptions
}

export const readTuning = (shell: Shell): Tuning => {
  const modeId = env.RELAY_AGENT_MODE
  const extra = envObject('RELAY_CONFIG', shell.fail)
  const options = envObject('RELAY_OPTIONS', shell.fail)
  return { modeId, options, extra }
}
