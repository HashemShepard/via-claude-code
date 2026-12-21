import { isRecord } from '../../shared/json'
import type { Adapter, Norm } from '../adapter'
import { amount, present, text } from '../core/quota'
import { relayEvents } from '../core/relay-events'
import type { QuotaMeter, QuotaPool } from '../core/wire-relay'
import { type AcpSpec, acpStart } from '../spec'

const AGY_WINDOWS: Readonly<Record<string, string>> = { weekly: 'P7D' }

function agyMeter(bucket: unknown): QuotaMeter[] {
  const meterId = isRecord(bucket) ? text(bucket.id) : undefined
  const left = isRecord(bucket) ? amount(bucket.remaining_fraction) : undefined
  if (!isRecord(bucket) || meterId === undefined || left === undefined) return []
  const window = text(bucket.window)
  return [
    present({
      meterId,
      label: window === undefined ? undefined : `${window} limit`,
      usedPercent: Math.round((1 - Math.min(1, Math.max(0, left))) * 1000) / 10,
      window: window === undefined ? undefined : AGY_WINDOWS[window],
      resetsAt: text(bucket.reset_time),
    }),
  ]
}

function agyPools(stdout: string): readonly QuotaPool[] | undefined {
  const said = ((): unknown => {
    try {
      return JSON.parse(stdout)
    } catch {
      return undefined
    }
  })()
  const command = isRecord(said) ? said.command : undefined
  const data = isRecord(command) ? command.data : undefined
  const groups = isRecord(data) ? data.groups : undefined
  if (!Array.isArray(groups)) return undefined
  const pools = groups.flatMap((group): QuotaPool[] => {
    const name = isRecord(group) ? text(group.name) : undefined
    if (!isRecord(group) || name === undefined || !Array.isArray(group.buckets)) return []
    const meters = group.buckets.flatMap(agyMeter)
    return meters.length === 0 ? [] : [present({ poolId: name, label: name, description: text(group.description), meters })]
  })
  return pools.length === 0 && groups.length > 0 ? undefined : pools
}

const AGY: AcpSpec = {
  name: 'agy',
  command: ['agy', 'acp', '--sandbox'],
  steer: 'prompt',
  login: 'agy acp --login',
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
