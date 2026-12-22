import type { Adapter, Choice, Mode } from '../adapter'
import { relayEvents } from '../core/relay-events'
import { type AcpSpec, acpForget, acpMode, acpStart, type Policy } from '../spec'

const READ = {
  mode: 'primary',
  description: 'Read-only agent for via',
  permission: {
    '*': 'deny',
    read: { '*': 'allow', '*.env': 'deny', '*.env.*': 'deny', '*.env.example': 'allow' },
    glob: 'allow',
    grep: 'allow',
    list: 'allow',
    lsp: 'allow',
    todoread: 'allow',
    todowrite: 'allow',
  },
}
const OPENCODE: AcpSpec = {
  name: 'opencode',
  command: ['opencode', 'acp'],
  steer: 'prompt',
  login: 'opencode auth login',
  modes: {
    readOnly: { policy: 'deny' },
    plan: { policy: 'deny', config: { mode: 'plan' } },
    bypassPermissions: { policy: 'allow' },
    dontAsk: { policy: 'deny' },
    default: { policy: 'ask' },
    acceptEdits: { policy: 'ask' },
    auto: { policy: 'ask' },
  },
  thinking: 'effort',
}

export function opencodeRun(choice: Choice, mode: Mode, agentId: string): { agent?: string; policy: Policy } {
  const { policy } = acpMode(OPENCODE, choice.tools === 'read', mode)
  return choice.tools === 'read' ? { agent: `via-read-${agentId}`, policy } : { policy }
}

export const opencode = {
  name: 'opencode',
  bin: 'opencode',
  about: "OpenCode CLI agent: any provider's model, including OpenCode's free ones, with its own tools (it edits files).",
  catalogue: { argv: ['opencode', 'models'], ids: (stdout: string) => stdout.split('\n').map((line) => line.trim()) },
  readOnly: 'enforced',
  plan: 'native',
  tools: ['read'],
  thinking: 'offered',
  options: true,
  forks: 'in place',
  defaultModel: false,
  models: 'opencode models lists them.',
  start: ({ choice, prompt, session, root, steering, files, mode, agentId, fork }) => {
    const run = opencodeRun(choice, mode, agentId)
    const injected: Record<string, string> = run.agent
      ? { OPENCODE_CONFIG_CONTENT: JSON.stringify({ lsp: false, agent: { [run.agent]: READ } }) }
      : {}
    return acpStart(OPENCODE, {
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
      ...(run.agent
        ? { config: { mode: run.agent }, env: { ...injected, OPENCODE_DISABLE_PROJECT_CONFIG: '1' } }
        : fork?.readOnly && mode !== 'plan'
          ? { config: { mode: 'build' } }
          : {}),
    })
  },
  reopen: {
    argv: (session) => ['opencode', '-s', session],
    midRun: false,
    note: 'Open it with the same opencode version as the running service: another version replaces the service, and the new one resumes any OpenCode run then in progress (anomalyco/opencode#51213).',
    service: {
      argv: ['opencode', 'service', 'status'],
      running: (stdout) => /^https?:\/\//.test(stdout.trim()),
      why: "OpenCode's background service is not running, and opening the session would start one, which resumes any OpenCode run then in progress as a second owner (anomalyco/opencode#51213). Start it first with `opencode service start`, between runs.",
    },
  },
  forget: { request: ({ root, session }) => acpForget(OPENCODE, { root, session }) },
  events: () => relayEvents('opencode'),
} as const satisfies Adapter
