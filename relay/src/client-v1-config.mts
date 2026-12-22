import * as acp from '@agentclientprotocol/sdk/unstable'
import type { Link, Opened, Tuned } from './client-v1-state.mts'
import { env } from './env.mts'
import { checkSelect, isReserved, modelSuffix, noOption, refusedOption, type Surface, type Tuning, tune, type Wanted } from './options.mts'

const applyMode = (link: Link, modeId: string, offered: Opened['modes']) => {
  const listed = offered?.availableModes.map((mode) => mode.id) ?? []
  if (listed.length > 0 && !listed.includes(modeId)) return link.shell.fail(`the agent offers modes ${listed.join(', ')}, not ${modeId}`)
  return link.ctx
    .request(acp.methods.agent.session.setMode, { sessionId: link.sessionId, modeId })
    .catch((error: unknown) => link.shell.fail(`the agent refused mode ${modeId}: ${link.shell.reason(error)}`))
}

const sendOption = async (link: Link, tuned: Tuned, wanted: Wanted): Promise<void> => {
  const option = tuned.configOptions.find((o) => o.id === wanted.configId)
  if (option !== undefined && 'currentValue' in option && option.currentValue === wanted.value) return
  const set = await link.ctx
    .request(acp.methods.agent.session.setConfigOption, {
      sessionId: link.sessionId,
      configId: wanted.configId,
      value: wanted.value as string,
    })
    .catch((error: unknown) => link.shell.fail(refusedOption(wanted, link.shell.reason(error))))
  tuned.configOptions = set.configOptions ?? tuned.configOptions
}

const firstChoice = (option: acp.SessionConfigOption | undefined): string | undefined =>
  option?.type === 'select' ? option.options.flatMap((o) => ('options' in o ? o.options : [o]))[0]?.value : undefined

const setOption = async (link: Link, tuned: Tuned, asked: Wanted): Promise<void> => {
  const { configId, forModel } = asked
  const value = asked.value ?? firstChoice(tuned.configOptions.find((o) => o.id === configId))
  const wanted = { ...asked, value }
  if (typeof value !== 'string') link.shell.fail(`${configId} must be a string`)
  const option = tuned.configOptions.find((o) => o.id === configId)
  if (option === undefined) link.shell.fail(noOption(configId, forModel))
  if (option?.type === 'select') checkSelect(link.shell.fail, wanted, option.options)
  await sendOption(link, tuned, wanted)
}

const surfaceOf = (link: Link, tuned: Tuned, wanted: { forModel: string; first: boolean }): Surface => ({
  fail: link.shell.fail,
  forModel: wanted.forModel,
  find: (configId) => {
    const option = tuned.configOptions.find((o) => o.id === configId)
    return option && { reserved: isReserved(option.id, option.category) }
  },
  settable: () => tuned.configOptions.filter((o) => !isReserved(o.id, o.category)).map((o) => o.id),
  warn: (title) => {
    if (wanted.first) link.shell.out({ sessionId: link.sessionId, update: { sessionUpdate: 'notice', severity: 'warning', title } })
  },
  set: (configId, value) => setOption(link, tuned, { configId, value, forModel: wanted.forModel }),
})

export const configure = async (
  link: Link,
  tuning: Tuning,
  session: { opened: Opened; first: boolean },
): Promise<acp.SessionConfigOption[]> => {
  const { modeId, options, extra } = tuning
  if (modeId) await applyMode(link, modeId, session.opened.modes)
  const tuned: Tuned = { configOptions: session.opened.configOptions ?? [] }
  const model = env.RELAY_MODEL
  if (model) await sendOption(link, tuned, { configId: 'model', value: model, forModel: '' })
  const forModel = modelSuffix(tuned.configOptions.find((o) => o.id === 'model'))
  await tune(surfaceOf(link, tuned, { forModel, first: session.first }), options, extra)
  if (modeId && Object.keys(options).length > 0) await applyMode(link, modeId, session.opened.modes)
  return tuned.configOptions
}
