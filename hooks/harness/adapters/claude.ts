import type { Adapter } from '../adapter'
import { relayPools } from '../core/quota'
import { relayEvents } from '../core/relay-events'
import { type AcpSpec, acpForget, acpStart, acpUsage } from '../spec'

const CLAUDE: AcpSpec = {
  name: 'claude',
  command: ['claude-agent-acp'],
  env: { CLAUDE_CODE_EXECUTABLE: 'claude' },
  steer: 'prompt',
  login: 'claude auth login',
  loginUnless: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'],
  acp: 2,
  modes: {
    readOnly: { agentMode: 'plan', policy: 'deny' },
    plan: { agentMode: 'plan', policy: 'deny' },
    bypassPermissions: { agentMode: 'bypassPermissions', policy: 'allow' },
    dontAsk: { agentMode: 'default', policy: 'deny' },
    default: { agentMode: 'default', policy: 'ask' },
    acceptEdits: { agentMode: 'acceptEdits', policy: 'ask' },
    auto: { agentMode: 'auto', policy: 'ask' },
  },
  thinking: 'effort',
  quota: 'session',
  sessionMeta: { claudeCode: { options: { settings: { remoteControlAtStartup: false }, settingsDelivery: 'argv' } } },
}

const ALIASES = ['fable', 'opus', 'sonnet', 'haiku']

export const claude = {
  name: 'claude',
  bin: 'claude',
  about:
    "Claude Code agent: Claude's models on the user's Claude Code login, as a separate Claude Code session with its own tools, settings and plugins. It has no read-only mode.",
  catalogue: { argv: ['claude', '--version'], ids: () => ALIASES },
  readOnly: 'none',
  plan: 'native',
  thinking: 'offered',
  options: true,
  forks: 'anywhere',
  optionExample: 'fast=true',
  defaultModel: false,
  models: 'A full model id works too.',
  install: {
    package: '@agentclientprotocol/claude-agent-acp',
    folder: 'relay/claude-agent-acp',
    entry: 'node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js',
  },
  start: ({ choice, prompt, session, root, steering, files, mode, installed }) => {
    if (installed === undefined) throw new Error('claude-agent-acp is not installed')
    return acpStart(CLAUDE, {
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
      command: ['node', installed],
    })
  },
  reopen: { argv: (session) => ['claude', '--resume', session], midRun: false },
  forget: {
    request: ({ root, session, installed }) => {
      if (installed === undefined) throw new Error('claude-agent-acp is not installed')
      return acpForget(CLAUDE, { root, session, command: ['node', installed] })
    },
  },
  usage: {
    request: ({ root, installed }) => {
      if (installed === undefined) throw new Error('claude-agent-acp is not installed')
      return acpUsage(CLAUDE, { root, command: ['node', installed] })
    },
    pools: relayPools,
  },
  events: () => relayEvents('claude'),
} as const satisfies Adapter
