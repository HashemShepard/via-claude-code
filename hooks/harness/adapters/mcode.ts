import { isRecord } from '../../shared/json'
import type { Adapter } from '../adapter'
import { relayEvents } from '../core/relay-events'
import { type AcpSpec, acpStart } from '../spec'

export const MCODE: AcpSpec = {
  name: 'mcode',
  command: ['mcode', 'acp'],
  steer: 'prompt',
  thinking: 'thinkingEffort',
  modes: {
    readOnly: { policy: 'deny', config: { permissionMode: 'default' } },
    bypassPermissions: { agentMode: 'default', policy: 'allow', config: { permissionMode: 'bypassPermissions' } },
    dontAsk: { agentMode: 'default', policy: 'deny', config: { permissionMode: 'default' } },
    default: { agentMode: 'default', policy: 'ask', config: { permissionMode: 'default' } },
    acceptEdits: { agentMode: 'default', policy: 'ask', config: { permissionMode: 'default' } },
    auto: { agentMode: 'default', policy: 'ask', config: { permissionMode: 'auto' } },
  },
}

const MODELS = (stdout: string): string[] => {
  try {
    const parsed: unknown = JSON.parse(stdout)
    const providers = isRecord(parsed) && Array.isArray(parsed.providers) ? parsed.providers : []
    return providers.flatMap((provider) => {
      if (!isRecord(provider) || provider.enabled === false || typeof provider.providerId !== 'string') return []
      const providerId = provider.providerId === 'minimax_oauth' || provider.providerId === 'minimax_api' ? 'minimax' : provider.providerId
      const models = Array.isArray(provider.models) ? provider.models : []
      return models.flatMap((model) =>
        isRecord(model) && typeof model.modelId === 'string' && model.modelId ? [`${providerId}/${model.modelId}`] : [],
      )
    })
  } catch {
    return []
  }
}

const DEFAULT = (text: string): string | undefined => {
  const line = text.split(/\r?\n/).find((row) => row.startsWith('defaultModel:'))
  const raw = line?.slice('defaultModel:'.length).trim()
  if (!raw) return undefined
  const quoted = /^(?:"([^"]*)"|'([^']*)')(?:\s*(?:#.*)?)?$/.exec(raw)
  const value = quoted ? (quoted[1] ?? quoted[2] ?? '') : raw.replace(/\s+#.*$/, '').trim()
  return /^[A-Za-z0-9_.:/-]+$/.test(value) ? value : undefined
}

export const mcode = {
  name: 'mcode',
  bin: 'mcode',
  about: 'MiniMax Code CLI agent: MiniMax and DeepSeek models on your MiniMax login or API key, with its own tools (it edits files).',
  catalogue: {
    argv: ['mcode', 'provider', 'list', '--json'],
    ids: MODELS,
    preferred: { file: '.minimax/config.yaml', pick: DEFAULT },
  },
  readOnly: 'none',
  thinking: 'offered',
  options: true,
  steer: true,
  defaultModel: false,
  models: 'mcode provider list --json lists custom provider models; built-in MiniMax models are set with a model: line.',
  relay: {},
  start: ({ choice, prompt, session, root, steering, files, mode }) =>
    acpStart(MCODE, {
      root,
      prompt,
      readOnly: false,
      mode,
      steering,
      files,
      session,
      model: choice.model,
      thinking: choice.thinking,
      options: choice.config,
    }),
  reopen: { argv: (session) => ['mcode', '--session', session], midRun: false },
  events: () => relayEvents('mcode'),
} as const satisfies Adapter
