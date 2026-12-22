import type { ProcessSpawnRequest } from 'claude-code'
import type { Mode } from './core/norm'
import type { Policy, RelayEnv } from './core/wire-relay'

export type { Policy }

const relayArgv = (root: string, agent: readonly string[]) => ['node', `${root}/relay/relay.mjs`, '--', ...agent]

function relayEnv(config: {
  acp?: 2
  steering?: boolean
  files?: string
  steer: 'steering' | 'prompt'
  session?: string
  model?: string
  agentMode?: string
  policy: Policy
  config?: Record<string, string | null>
  options?: Readonly<Record<string, string>>
}): RelayEnv {
  return {
    RELAY_POLICY: config.policy,
    ...(config.acp === 2 ? { RELAY_ACP: '2' } : {}),
    ...(config.steering ? { RELAY_STEER: config.steer } : {}),
    ...(config.files ? { RELAY_FILES: config.files } : {}),
    ...(config.session ? { RELAY_SESSION: config.session } : {}),
    ...(config.model ? { RELAY_MODEL: config.model } : {}),
    ...(config.agentMode ? { RELAY_AGENT_MODE: config.agentMode } : {}),
    ...(config.config && Object.keys(config.config).length > 0 ? { RELAY_CONFIG: JSON.stringify(config.config) } : {}),
    ...(config.options && Object.keys(config.options).length > 0 ? { RELAY_OPTIONS: JSON.stringify(config.options) } : {}),
  }
}

export type AcpMode = {
  readonly agentMode?: string
  readonly policy: Policy
  readonly command?: readonly string[]
  readonly config?: Readonly<Record<string, string>>
}

type AcpModes = { readonly readOnly: AcpMode; readonly plan?: AcpMode } & { readonly [M in Exclude<Mode, 'plan'>]: AcpMode }

export type AcpSpec = {
  readonly name: string
  readonly command: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  readonly steer: 'steering' | 'prompt'
  readonly acp?: 2
  readonly modes: AcpModes
  readonly thinking?: string
  readonly quota?: '1' | 'session'
  readonly dialogs?: string
  readonly asyncAsks?: string
  readonly signIn?: string
  readonly login?: string
  readonly loginUnless?: readonly string[]
  readonly sessionMeta?: Readonly<Record<string, unknown>>
}

const sessionMetaEnv = (spec: AcpSpec): Record<string, string> =>
  spec.sessionMeta ? ({ RELAY_SESSION_META: JSON.stringify(spec.sessionMeta) } satisfies RelayEnv) : {}

export type AcpRun = {
  readonly root: string
  readonly prompt: string
  readonly readOnly: boolean
  readonly mode: Mode
  readonly steering?: boolean
  readonly files?: string
  readonly session?: string
  readonly model?: string
  readonly thinking?: string
  readonly command?: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  readonly config?: Readonly<Record<string, string | null>>
  readonly options?: Readonly<Record<string, string>>
}

export function acpMode(spec: AcpSpec, readOnly: boolean, mode: Mode): AcpMode {
  if (readOnly) return spec.modes.readOnly
  if (mode === 'plan') return spec.modes.plan ?? spec.modes.readOnly
  return (spec.modes as Partial<Record<string, AcpMode>>)[mode] ?? spec.modes.default
}

export function acpForget(
  spec: AcpSpec,
  config: { root: string; session: string; command?: readonly string[] },
): { argv: readonly string[]; env: Record<string, string> } {
  return {
    argv: relayArgv(config.root, config.command ?? spec.command),
    env: { ...({ RELAY_DELETE: config.session, ...(spec.acp === 2 ? { RELAY_ACP: '2' } : {}) } satisfies RelayEnv), ...(spec.env ?? {}) },
  }
}

export function acpUsage(
  spec: AcpSpec,
  config: { root: string; command?: readonly string[] },
): { argv: readonly string[]; env: Record<string, string> } {
  return {
    argv: relayArgv(config.root, config.command ?? spec.command),
    env: {
      ...({ RELAY_QUOTA: spec.quota ?? '1', ...(spec.acp === 2 ? { RELAY_ACP: '2' } : {}) } satisfies RelayEnv),
      ...sessionMetaEnv(spec),
      ...(spec.env ?? {}),
    },
  }
}

export function acpStart(spec: AcpSpec, run: AcpRun): ProcessSpawnRequest {
  const { agentMode, policy, command, config: modeConfig } = acpMode(spec, run.readOnly, run.mode)
  const config = {
    ...(modeConfig ?? {}),
    ...(run.config ?? {}),
    ...(run.thinking && spec.thinking ? { [spec.thinking]: run.thinking } : {}),
  }
  return {
    argv: relayArgv(run.root, run.command ?? command ?? spec.command),
    env: {
      ...relayEnv({
        acp: spec.acp,
        steering: run.steering,
        files: run.files,
        steer: spec.steer,
        session: run.session,
        model: run.model,
        agentMode,
        policy,
        config,
        options: run.options,
      }),
      ...((spec.dialogs ? { RELAY_DIALOGS: spec.dialogs } : {}) satisfies RelayEnv),
      ...((spec.asyncAsks ? { RELAY_ASYNC_ASKS: spec.asyncAsks } : {}) satisfies RelayEnv),
      ...((spec.signIn ? { RELAY_SIGN_IN: spec.signIn } : {}) satisfies RelayEnv),
      ...((spec.loginUnless ? { RELAY_LOGIN_UNLESS: spec.loginUnless.join(' ') } : {}) satisfies RelayEnv),
      ...((spec.login ? { RELAY_LOGIN: spec.login } : {}) satisfies RelayEnv),
      ...sessionMetaEnv(spec),
      ...(spec.env ?? {}),
      ...(run.env ?? {}),
    },
    input: run.prompt,
  }
}
