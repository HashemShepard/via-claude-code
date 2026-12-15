import type { EngineInterface } from 'claude-code'
import type { World } from '../world'
import { cancelHanded } from './steer'

const NEWEST_ROWS = 4

export async function cancelRefused(
  $: Pick<EngineInterface, 'process' | 'session'>,
  world: Pick<World, 'inboxes' | 'handed' | 'jobs'>,
  agentId: string,
): Promise<void> {
  const toolUseId = world.handed.get(agentId)?.[0]?.sent
  if (toolUseId === undefined) return
  const rows = await $.session.messages({ agentId, last: NEWEST_ROWS }).catch(() => undefined)
  if (!Array.isArray(rows)) return
  const refused = rows.some((row) => row.toolResults?.some((result) => result.tool_use_id === toolUseId && result.isError))
  if (refused) await cancelHanded($, world, { agentId, toolUseId })
}
