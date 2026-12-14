import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import type { Norm } from '../../../hooks/harness/core/norm.ts'
import type { Printed } from './relay-run.mts'

type RelayEvents = (from?: string) => (line: string) => Norm[]

const bundled = await build({
  entryPoints: [fileURLToPath(new URL('../../../hooks/harness/core/relay-events.ts', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node22',
})
export const { relayEvents } = (await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0]?.text ?? '').toString('base64')}`
)) as { relayEvents: RelayEvents }

export const readByClaude = (events: readonly Printed[]): Norm[] => {
  const read = relayEvents()
  return events.flatMap((printed) => read(JSON.stringify(printed)))
}
