import type { Adapter } from '../adapter'
import { present } from '../core/quota'
import { relayEvents } from '../core/relay-events'
import type { QuotaMeter, QuotaPool } from '../core/wire-relay'
import { type AcpSpec, acpStart } from '../spec'

const MODELS = ['deepseek-flash-starter', 'glm-5.3-flash-starter', 'standard', 'pro']

const shim = (root: string) => ['node', `${root}/relay/perch-acp.mjs`]

const perchSpec = (root: string): AcpSpec => {
  const plan = { policy: 'deny', command: [...shim(root), '--permission', 'plan'] } as const
  const review = { policy: 'ask', command: [...shim(root), '--permission', 'auto_review'] } as const
  const wheel = { policy: 'allow', command: [...shim(root), '--permission', 'take_the_wheel'] } as const
  return {
    name: 'perch',
    command: plan.command,
    steer: 'prompt',
    thinking: 'effort',
    modes: { readOnly: plan, dontAsk: plan, default: review, acceptEdits: review, bypassPermissions: wheel, auto: wheel },
  }
}

const number = (text: string | undefined) => Number(text?.replaceAll(',', ''))

const windowOf = (meterId: string, rest: string): QuotaMeter | undefined => {
  const resets = /resets in (.+?)\s*$/.exec(rest)?.[1]
  const percent = /(\d+(?:\.\d+)?)%\s*·\s*used/.exec(rest)?.[1]
  if (percent === undefined) return undefined
  const window = meterId === '5h' ? 'PT5H' : 'P7D'
  const name = meterId === '5h' ? '5 hours' : 'Weekly'
  return present({ meterId, label: resets === undefined ? name : `${name}, resets in ${resets}`, usedPercent: Number(percent), window })
}

const monthOf = (rest: string): QuotaMeter | undefined => {
  const found = /([\d,]+)\s*PT\s*\/\s*([\d,]+)\s*PT\s*·\s*(\d+(?:\.\d+)?)%/.exec(rest)
  if (!found) return undefined
  return {
    meterId: 'month',
    label: 'Month',
    used: number(found[1]),
    limit: number(found[2]),
    unit: 'PT',
    usedPercent: Number(found[3]),
    window: 'P1M',
  }
}

const METER = /^\s*-\s+(5h|Weekly|Month)\s+(.*)$/

function meterOf(line: string): QuotaMeter[] {
  const found = METER.exec(line)
  if (!found) return []
  const [, name = '', rest = ''] = found
  const meter = name === 'Month' ? monthOf(rest) : windowOf(name.toLowerCase(), rest)
  return meter ? [meter] : []
}

export function perchPools(stdout: string): readonly QuotaPool[] | undefined {
  const lines = stdout.split(/\r?\n/)
  const meters = lines.flatMap(meterOf)
  if (meters.length === 0) return undefined
  const description = lines.find((line) => /^\s*-\s+Plan:/.test(line))?.replace(/^\s*-\s+Plan:\s*/, '')
  return [present({ poolId: 'perch', label: 'Perch Tokens', description, meters })]
}

export const perch = {
  name: 'perch',
  bin: 'perch',
  about:
    "Perch CLI agent: Perch's models on the user's Perch sign-in, with its own tools (it edits files and runs commands). It writes a .perch folder into the work folder. Perch cannot ask for approval headless: default and acceptEdits modes run in auto_review, which stops a run it would ask about. It has no read-only mode.",
  catalogue: { argv: ['perch', '--version'], ids: () => MODELS },
  readOnly: 'none',
  plan: 'native',
  thinking: 'offered',
  defaultModel: false,
  models: 'deepseek-flash-starter, glm-5.3-flash-starter, standard or pro; what your Perch plan offers decides which answer.',
  start: ({ choice, prompt, session, root, steering, files, mode }) =>
    acpStart(perchSpec(root), {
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
  usage: { request: ({ root }) => ({ argv: [...shim(root), 'usage'], env: {} }), pools: perchPools },
  events: () => relayEvents('perch'),
} as const satisfies Adapter
