import { isRecord } from '../../shared/json'
import type { Adapter } from '../adapter'
import { relayEvents } from '../core/relay-events'
import type { RelayEnv } from '../core/wire-relay'
import { type AcpSpec, acpStart } from '../spec'

const approving = (mode: 'always-ask' | 'yolo') => ['omp', 'acp', '--approval-mode', mode] as const

const READING = [...approving('always-ask'), '--no-tools', '--tools', 'read,grep,glob'] as const

const OMP: AcpSpec = {
  name: 'omp',
  command: approving('always-ask'),
  steer: 'steering',
  thinking: 'thinking',
  modes: {
    readOnly: { policy: 'deny', command: READING },
    bypassPermissions: { policy: 'allow', command: approving('yolo') },
    dontAsk: { policy: 'deny' },
    default: { policy: 'ask' },
    acceptEdits: { policy: 'ask' },
    auto: { policy: 'ask' },
  },
}

const MODELS = (stdout: string): string[] => {
  try {
    const parsed: unknown = JSON.parse(stdout)
    const models = isRecord(parsed) && Array.isArray(parsed.models) ? parsed.models : []
    return models
      .filter(isRecord)
      .toSorted((a, b) => (Number(b.contextWindow) || 0) - (Number(a.contextWindow) || 0))
      .flatMap((model) => (typeof model.selector === 'string' ? [model.selector] : []))
  } catch {
    return []
  }
}

export const omp = {
  name: 'omp',
  bin: 'omp',
  about: "oh-my-pi CLI agent: any provider's model, with its own tools (it edits files).",
  catalogue: { argv: ['omp', 'models', '--json'], ids: MODELS },
  readOnly: 'enforced',
  tools: ['read'],
  thinking: 'offered',
  forks: 'in place',
  defaultModel: false,
  models: 'omp models lists them.',
  start: ({ choice, prompt, session, root, steering, files, mode, peer }) =>
    acpStart(OMP, {
      root,
      prompt,
      readOnly: choice.tools === 'read',
      mode,
      steering,
      files,
      session,
      model: choice.model,
      thinking: choice.thinking,
      ...(peer ? { env: { RELAY_PEER_CONFIG: `${root}/relay/omp-peer.yml` } satisfies RelayEnv } : {}),
    }),
  reopen: { argv: (session) => ['omp', '--session', session], midRun: false },
  events: () => relayEvents('omp'),
} as const satisfies Adapter
