import type { Norm } from '../../harness/core/norm'
import type { Mark } from '../../run/core/jobs'
import type { Timer } from '../../run/core/step'
import { CHILD_CALL } from '../../run/core/steps'

type Queued =
  Norm | { readonly k: 'end'; readonly failure?: string; readonly cancelled?: boolean } | { readonly k: 'spawn'; readonly child: string }
export type Channel = {
  readonly key: string
  readonly type: string
  title: string
  role?: string
  prompt?: string
  model?: string
  readonly queue: Queued[]
  wake?: () => void
  spawned: boolean
  ended: boolean
  read: boolean
  closed: boolean
}
export type Children = {
  channels: Map<string, Channel>
  nested: Map<string, string>
  parents: Map<string, string>
}

const put = (channel: Channel, item: Queued) => {
  channel.queue.push(item)
  channel.wake?.()
}

const isWorking = (event: Extract<Norm, { k: 'child' | 'of' }>) =>
  (event.k === 'of' && event.norm.k !== 'model') || (event.k === 'child' && event.state === 'running')

function channelFor(world: Children, key: string, type: string, event: Extract<Norm, { k: 'child' | 'of' }>): Channel | undefined {
  const channel = world.channels.get(key)
  const working = isWorking(event)
  const announced = event.k === 'child' && event.title !== undefined
  const opens = channel === undefined ? working || announced || event.k === 'of' : channel.ended && working
  if (!opens) return channel
  const assignment = `${key}#${channel ? Number(channel.key.slice(channel.key.lastIndexOf('#') + 1)) + 1 : 1}`
  const next: Channel = {
    key: assignment,
    type,
    title: channel?.title ?? 'subagent',
    ...(channel?.role ? { role: channel.role } : {}),
    ...(channel?.model ? { model: channel.model } : {}),
    queue: [],
    spawned: false,
    ended: false,
    read: false,
    closed: false,
  }
  world.channels.set(key, next)
  world.channels.set(assignment, next)
  return next
}

function spawnsOn(event: Extract<Norm, { k: 'child' | 'of' }>, told: string | undefined): boolean {
  return told !== undefined || (event.k === 'of' && event.norm.k !== 'model') || (event.k === 'child' && event.state === 'idle')
}

function announce(world: Children, agentId: string, key: string, channel: Channel): Mark[] {
  channel.spawned = true
  const owner = world.parents.get(key)
  const parent = owner === undefined ? undefined : world.channels.get(`${agentId}/${owner}`)
  if (parent?.spawned && !parent.ended && !parent.read) {
    put(parent, { k: 'spawn', child: channel.key })
    return []
  }
  return [spawnMark(channel)]
}

function file(channel: Channel, event: Extract<Norm, { k: 'child' | 'of' }>): void {
  if (event.k === 'of') {
    if (event.norm.k === 'model') channel.model = event.norm.name
    put(channel, event.norm)
  } else if (event.state === 'idle' && !channel.ended) {
    channel.ended = true
    put(channel, { k: 'end', ...(event.failure ? { failure: event.failure } : {}), ...(event.cancelled ? { cancelled: true } : {}) })
  }
}

function describe(channel: Channel, event: Extract<Norm, { k: 'child' | 'of' }>): void {
  if (event.k !== 'child' || channel.spawned) return
  if (event.title !== undefined) channel.title = event.title
  if (event.description !== undefined) channel.role = event.description
}

export function route(world: Children, agentId: string, type: string, event: Extract<Norm, { k: 'child' | 'of' }>): Mark[] {
  const id = event.k === 'child' ? event.id : event.child
  const key = `${agentId}/${id}`
  if (event.k === 'child') world.parents.set(key, event.parent)
  const channel = channelFor(world, key, type, event)
  if (channel === undefined) return []
  describe(channel, event)
  const told = event.k === 'of' && event.norm.k === 'told' ? event.norm.t : undefined
  let marks: Mark[] = []
  if (!channel.spawned) {
    if (told !== undefined) channel.prompt = told
    if (spawnsOn(event, told)) marks = announce(world, agentId, key, channel)
    if (told !== undefined) return marks
  }
  file(channel, event)
  return marks
}

export function spawnMark(channel: Channel): Extract<Mark, { kind: 'spawn' }> {
  const { key, type, title, role, prompt } = channel
  return {
    kind: 'spawn',
    child: key,
    type,
    title: role && role !== 'default' ? `${title} (${role})` : title,
    ...(prompt ? { prompt } : {}),
  }
}

const FRAMING = [
  '[SYSTEM NOTIFICATION',
  'This is an automated background-task event',
  'Do NOT interpret this as user',
  'No human input has been received',
  'Another Claude session sent a message',
  'That "other Claude session" is an agent',
]

export function woken(text: string, nested: ReadonlyMap<string, unknown>): string | undefined {
  let found = false
  const rest = text
    .replace(/<task-notification>[\s\S]*?<\/task-notification>/g, (block) => {
      if (!block.includes(CHILD_CALL)) return block
      found = true
      return ''
    })
    .replace(/<agent-message\s+from="([^"]+)"[^>]*>[\s\S]*?<\/agent-message>/g, (block, from: string) => {
      if (!nested.has(from)) return block
      found = true
      return ''
    })
  if (!found) return undefined
  return rest
    .split('\n')
    .filter((line) => !FRAMING.some((frame) => line.startsWith(frame)))
    .join('\n')
    .trim()
}

export function closeChildren(world: Children, agentId: string, failure?: string): void {
  for (const key of world.parents.keys()) if (key.startsWith(`${agentId}/`)) world.parents.delete(key)
  for (const [key, channel] of world.channels) {
    if (!key.startsWith(`${agentId}/`)) continue
    channel.closed = true
    if (channel.read || !channel.spawned) world.channels.delete(key)
    else if (!channel.ended) {
      channel.ended = true
      put(channel, { k: 'end', ...(failure ? { failure } : {}) })
    }
  }
}

export async function waitChild(world: Children, key: string, after: (wake: () => void) => Timer): Promise<void> {
  const channel = world.channels.get(key)
  if (!channel) throw new Error('its event channel is no longer available')
  if (channel.queue.length > 0) return
  let timer: Timer | undefined
  try {
    await new Promise<void>((resolve) => {
      channel.wake = resolve
      timer = after(resolve)
    })
  } finally {
    channel.wake = undefined
    timer?.cancel()
  }
}

export const nestedFor = (nested: ReadonlyMap<string, string>, owner: string, child: string): string | undefined =>
  [...nested].reverse().find(([, key]) => key.startsWith(`${owner}/${child}#`))?.[0]
