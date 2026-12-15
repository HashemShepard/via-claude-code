import type { Adapter } from '../adapter'
import { relayEvents } from '../core/relay-events'
import { type AcpSpec, acpStart } from '../spec'

export const MUSE: AcpSpec = {
  name: 'muse',
  command: ['muse', 'acp'],
  steer: 'prompt',
  modes: {
    readOnly: { agentMode: 'denyUnmatched', policy: 'deny', command: ['muse', 'acp', '--disable-write', '--disable-shell'] },
    bypassPermissions: { agentMode: 'allowAll', policy: 'allow', command: ['muse', 'acp', '--disable-sandbox'] },
    dontAsk: { agentMode: 'denyUnmatched', policy: 'deny' },
    default: { agentMode: 'promptUnmatched', policy: 'ask' },
    acceptEdits: { agentMode: 'promptUnmatched', policy: 'ask' },
    auto: { agentMode: 'onRequest', policy: 'ask' },
  },
}

export const muse = {
  name: 'muse',
  bin: 'muse',
  about: "Muse CLI agent: Meta's Muse models on the user's Muse login, with its own tools in Muse's sandbox.",
  catalogue: {
    argv: ['muse', 'exec', '--list-models'],
    ids: (stdout: string) =>
      stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    preferred: {
      file: '.config/muse/settings.json',
      pick: (text: string) => {
        try {
          const settings = JSON.parse(text) as { model?: unknown }
          return typeof settings.model === 'string' ? settings.model : undefined
        } catch {
          return undefined
        }
      },
    },
  },
  readOnly: 'enforced',
  tools: ['read'],
  thinking: [],
  steer: true,
  defaultModel: false,
  models: 'muse exec --list-models lists them.',
  relay: {},
  unsafeReadOnly: {
    folder: '.mcp.json',
    harmless: [],
    why: "muse loads this project's MCP servers from .mcp.json at session start when the folder is trusted, and they run before any permission applies",
  },
  start: ({ choice, prompt, session, root, steering, files, mode }) =>
    acpStart(MUSE, {
      root,
      prompt,
      readOnly: choice.tools === 'read',
      mode,
      steering,
      files,
      session,
      model: choice.model,
    }),
  reopen: { argv: (session) => ['muse', 'resume', session], midRun: false },
  events: () => relayEvents('muse'),
} as const satisfies Adapter
