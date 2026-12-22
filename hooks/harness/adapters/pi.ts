import type { Adapter } from '../adapter'
import { relayEvents } from '../core/relay-events'
import { type AcpSpec, acpForget, acpStart } from '../spec'

const READ_TOOLS = new Set(['read', 'grep', 'find', 'ls'])
const readsOnly = (tools: string) => tools.split(',').every((tool) => READ_TOOLS.has(tool.trim()))

export const PI: AcpSpec = {
  name: 'pi',
  command: ['pi-acp'],
  steer: 'steering',
  login: 'pi auth login <provider>',
  dialogs: 'pi-ui-',
  thinking: 'thought_level',
  modes: {
    readOnly: { policy: 'deny' },
    bypassPermissions: { policy: 'allow' },
    dontAsk: { policy: 'deny' },
    default: { policy: 'ask' },
    acceptEdits: { policy: 'ask' },
    auto: { policy: 'ask' },
  },
}

export const pi = {
  name: 'pi',
  bin: 'pi',
  about: "pi CLI agent: any provider's model, with its own tools (it edits files).",
  catalogue: {
    argv: ['pi', '--list-models'],
    preferred: {
      file: '.pi/agent/settings.json',
      pick: (text: string) => {
        try {
          const settings = JSON.parse(text) as { defaultProvider?: unknown; defaultModel?: unknown }
          return typeof settings.defaultProvider === 'string' && typeof settings.defaultModel === 'string'
            ? `${settings.defaultProvider}/${settings.defaultModel}`
            : undefined
        } catch {
          return undefined
        }
      },
    },
    ids: (stdout: string) =>
      stdout
        .split('\n')
        .slice(1)
        .map((line) => line.trim().split(/\s+/))
        .filter((cells) => cells.length >= 2)
        .map(([provider, model]) => `${provider}/${model}`),
  },
  readOnly: 'enforced',
  toolList: `passed to pi as its tool list: comma-separated, with no spaces. ${[...READ_TOOLS].join(',')} or fewer of them is read-only; any other, such as -bash,read, can edit, except in plan mode, and loads the project's .pi extensions.`,
  thinking: 'offered',
  steer: true,
  defaultModel: true,
  models: 'pi --list-models <search> finds patterns.',
  relay: {
    install: {
      package: 'pi-acp',
      folder: 'relay/pi-acp',
      entry: 'node_modules/pi-acp/dist/index.js',
    },
  },
  start: ({ choice, prompt, session, root, steering, files, mode, installed, peer }) => {
    if (installed === undefined) throw new Error('pi-acp is not installed')
    return acpStart(PI, {
      root,
      prompt,
      readOnly: choice.tools ? readsOnly(choice.tools) : false,
      mode,
      steering,
      files,
      session,
      model: choice.model,
      thinking: choice.thinking,
      command: ['node', installed],
      env: {
        PI_SKIP_VERSION_CHECK: '1',
        ...(choice.tools || peer ? { PI_ACP_PI_COMMAND: `${root}/relay/pi-tools.sh` } : {}),
        ...(choice.tools
          ? {
              VIA_PI_TOOLS: choice.tools,
              ...(readsOnly(choice.tools) ? { VIA_PI_NA: '1' } : {}),
            }
          : {}),
      },
    })
  },
  reopen: { argv: (session) => ['pi', '--session', session], midRun: false },
  forget: {
    request: ({ root, session, installed }) => {
      if (installed === undefined) throw new Error('pi-acp is not installed')
      return acpForget(PI, { root, session, command: ['node', installed] })
    },
  },
  events: () => relayEvents('pi'),
} as const satisfies Adapter
