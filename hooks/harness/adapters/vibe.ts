import type { Adapter } from '../adapter'
import { relayEvents } from '../core/relay-events'
import { type AcpSpec, acpForget, acpStart } from '../spec'

const VIBE: AcpSpec = {
  name: 'vibe',
  command: ['vibe-acp'],
  steer: 'prompt',
  thinking: 'thinking',
  modes: {
    readOnly: { agentMode: 'ask', policy: 'deny' },
    bypassPermissions: { agentMode: 'auto-approve', policy: 'allow' },
    dontAsk: { agentMode: 'ask', policy: 'deny' },
    default: { agentMode: 'ask', policy: 'ask' },
    acceptEdits: { agentMode: 'accept-edits', policy: 'ask' },
    auto: { agentMode: 'accept-edits', policy: 'ask' },
  },
}

export const vibe = {
  name: 'vibe',
  bin: 'vibe',
  about:
    "Mistral Vibe CLI agent: Mistral's models on the user's Mistral sign-in, with its own tools (it edits files). It has no read-only mode.",
  catalogue: { argv: ['vibe', '--version'], ids: () => [] },
  readOnly: 'none',
  thinking: 'offered',
  steer: true,
  defaultModel: false,
  models:
    "vibe has no command that lists models: it offers those of the person's Mistral plan, and a refused model line names them. Vibe saves a model line as its own default model too.",
  relay: {},
  start: ({ choice, prompt, session, root, steering, files, mode }) =>
    acpStart(VIBE, {
      root,
      prompt,
      readOnly: false,
      mode,
      steering,
      files,
      session,
      model: choice.model,
      thinking: choice.thinking,
    }),
  reopen: { argv: (session) => ['vibe', '--resume', session], midRun: false },
  forget: { request: ({ root, session }) => acpForget(VIBE, { root, session }) },
  events: () => relayEvents('vibe'),
} as const satisfies Adapter
