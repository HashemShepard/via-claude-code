import type { Adapter, Norm } from '../adapter'
import { agyPools } from '../core/quota'
import { relayEvents } from '../core/relay-events'
import { type AcpSpec, acpStart } from '../spec'

const AGY: AcpSpec = {
  name: 'agy',
  command: ['agy', 'acp', '--sandbox'],
  steer: 'prompt',
  modes: {
    readOnly: { policy: 'deny' },
    plan: { agentMode: 'plan', policy: 'deny' },
    bypassPermissions: { policy: 'allow', command: ['agy', 'acp'] },
    dontAsk: { policy: 'deny' },
    default: { policy: 'ask' },
    acceptEdits: { agentMode: 'accept-edits', policy: 'ask' },
    auto: { agentMode: 'auto', policy: 'ask' },
  },
  thinking: 'thought_level',
}

const EXIT = /^(?:(?:Created|Completed) At: [^\n]*\n)*Command exited with code (-?\d+)\./
const HEADER = new RegExp(`${EXIT.source}\\n\\nCommand output:\\n`)

export const agy = {
  name: 'agy',
  bin: 'agy',
  about:
    'Antigravity CLI agent: Gemini, Claude and GPT-OSS models through a Google account, with its own tools: it edits files and runs commands in its sandbox. It has no read-only mode.',
  catalogue: { argv: ['agy', 'models'], ids: (stdout: string) => stdout.split('\n').map((line) => line.split('\t')[0]?.trim() ?? '') },
  readOnly: 'none',
  plan: 'native',
  thinking: 'offered',
  steer: true,
  defaultModel: false,
  relay: {},
  start: ({ choice, prompt, session, root, steering, files, mode }) =>
    acpStart(AGY, { root, prompt, readOnly: false, mode, steering, files, session, model: choice.model, thinking: choice.thinking }),
  reopen: { argv: (session) => ['agy', '--conversation', session], midRun: false },
  usage: { request: () => ({ argv: ['agy', 'usage', '--json'], env: {} }), pools: agyPools },
  events: () => {
    const read = relayEvents('agy')
    const commands = new Set<string>()
    return (line): Norm[] =>
      read(line).map((norm) => {
        if (norm.k === 'call' && norm.kind === 'execute') commands.add(norm.id)
        if (norm.k !== 'called' || !commands.delete(norm.id)) return norm
        const code = EXIT.exec(norm.output)?.[1]
        return { ...norm, output: norm.output.replace(HEADER, ''), failed: norm.failed || (code !== undefined && code !== '0') }
      })
  },
} as const satisfies Adapter
