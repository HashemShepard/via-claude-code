import { fileURLToPath } from 'node:url'
import type { RelayEnv } from '../../hooks/harness/core/wire-relay.ts'
import { type RemoteRun, runOf } from './core/spec.mts'

const dash = process.argv.indexOf('--')
const at = process.argv.slice(0, dash < 0 ? undefined : dash).indexOf('--spec')
export const spec: RemoteRun | 'invalid' | undefined = at < 0 ? undefined : (runOf(process.argv[at + 1] ?? '') ?? 'invalid')
if (typeof spec === 'object') {
  Object.assign(process.env, spec.env)
  for (const [key, name] of Object.entries(spec.files ?? {})) process.env[key] = fileURLToPath(new URL(name, import.meta.url))
}

export const env = process.env as RelayEnv
