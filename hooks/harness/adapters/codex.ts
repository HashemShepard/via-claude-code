import type { Choice } from '../../../types'
import { isRecord } from '../../shared/json'
import type { Adapter, Mode } from '../adapter'
import { relayEvents } from '../core/relay-events'
import { type AcpMode, type AcpSpec, acpForget, acpMode, acpStart } from '../spec'

export const CODEX: AcpSpec = {
  name: 'codex',
  command: ['codex-acp'],
  env: { CODEX_PATH: 'codex' },
  steer: 'steering',
  acp: 2,
  modes: {
    readOnly: { agentMode: 'read-only', policy: 'deny' },
    plan: { agentMode: 'read-only', policy: 'deny', config: { collaboration_mode: 'plan' } },
    bypassPermissions: { agentMode: 'agent-full-access', policy: 'allow' },
    dontAsk: { agentMode: 'workspace-write', policy: 'deny' },
    default: { agentMode: 'workspace-write', policy: 'ask' },
    acceptEdits: { agentMode: 'workspace-write', policy: 'ask' },
    auto: { agentMode: 'agent', policy: 'ask' },
  },
  thinking: 'reasoning_effort',
}

export function codexMode(choice: Choice, mode: Mode): AcpMode {
  return acpMode(CODEX, choice.tools === 'read', mode)
}

function reopenedOn(guard: Readonly<Record<string, string>> | undefined, model: string | undefined) {
  if (model === undefined) return guard
  const config: unknown = guard?.CODEX_CONFIG ? JSON.parse(guard.CODEX_CONFIG) : {}
  return { ...guard, CODEX_CONFIG: JSON.stringify({ ...(isRecord(config) ? config : {}), model }) }
}

export const codex = {
  name: 'codex',
  bin: 'codex',
  about: "Codex CLI agent: OpenAI's models, with Codex's own tools in its sandbox; it asks before going past the sandbox.",
  catalogue: {
    argv: ['codex', 'debug', 'models'],
    ids: (stdout: string) => {
      try {
        const { models } = JSON.parse(stdout) as { models?: { slug?: unknown; visibility?: unknown; priority?: unknown }[] }
        return (models ?? [])
          .filter((m) => m.visibility === 'list' && typeof m.slug === 'string')
          .sort((a, b) => Number(a.priority ?? 0) - Number(b.priority ?? 0))
          .map((m) => m.slug as string)
      } catch {
        return []
      }
    },
  },
  readOnly: 'enforced',
  plan: 'native',
  tools: ['read'],
  thinking: 'offered',
  options: true,
  steer: true,
  defaultModel: false,
  relay: {
    install: {
      package: '@agentclientprotocol/codex-acp',
      folder: 'relay/codex-acp',
      entry: 'node_modules/@agentclientprotocol/codex-acp/dist/index.js',
    },
  },
  unsafeReadOnly: {
    folder: '.codex',
    harmless: [],
    own: true,
    why: "codex-acp trusts a working folder you haven't marked untrusted, so codex would load this project's .codex config, whose MCP servers and hooks run outside its sandbox",
  },
  readOnlyGuard: {
    argv: ['codex', 'mcp', 'list', '--json', '--disable', 'plugins'],
    why: 'the MCP servers it would run outside its sandbox could not all be listed and switched off',
    env: (stdout) => {
      try {
        const parsed: unknown = JSON.parse(stdout)
        if (!Array.isArray(parsed)) return undefined
        const names = parsed.map((server: unknown) => (isRecord(server) && typeof server.name === 'string' ? server.name : undefined))
        if (names.some((name) => name === undefined)) return undefined
        const servers = Object.fromEntries(names.map((name) => [name, { enabled: false }]))
        return { CODEX_CONFIG: JSON.stringify({ mcp_servers: servers, features: { plugins: false } }) }
      } catch {
        return undefined
      }
    },
  },
  start: ({ choice, prompt, session, root, steering, files, guard, mode, installed, models = [] }) => {
    const readOnly = choice.tools === 'read'
    if (readOnly && guard === undefined) throw new Error('codex cannot prove read-only without its MCP guard')
    if (installed === undefined) throw new Error('codex-acp is not installed')
    return acpStart(CODEX, {
      root,
      prompt,
      readOnly: choice.tools === 'read',
      mode,
      steering,
      files,
      session,
      model: choice.model,
      thinking: choice.thinking,
      options: choice.config,
      command: ['node', installed],
      env: reopenedOn(readOnly ? guard : undefined, session && models.includes(choice.model ?? '') ? choice.model : undefined),
    })
  },
  reopen: { argv: (session) => ['codex', 'resume', session], midRun: true },
  forget: {
    request: ({ root, session, installed }) => {
      if (installed === undefined) throw new Error('codex-acp is not installed')
      return acpForget(CODEX, { root, session, command: ['node', installed] })
    },
    note: 'Codex deletes it for good, archive included.',
  },
  events: () => relayEvents('codex'),
} as const satisfies Adapter
