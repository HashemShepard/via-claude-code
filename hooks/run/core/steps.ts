import type { Item, Job, Mark, Send, Steps } from './jobs'
import { drained, lend, next, over, oweAfterRead, pull, type Turn } from './pull'
import { idle, type Quiet } from './quiet'
import { oweNow, reading } from './reading'
import type { StepChunk, StepResult, StepUsage, Timer } from './step'

export function startJob(turnId: string, run: (signal: AbortSignal) => AsyncGenerator<Item, StepResult>): Job {
  const abort = new AbortController()
  return { turnId, gen: run(abort.signal), abort, log: [], reading: reading(), life: { k: 'running' }, count: 0 }
}

export function jobResult(job: Job): StepResult | undefined {
  return job.life.k === 'ended' ? job.life.result : undefined
}

export function jobRunning(job: Job): boolean {
  return job.life.k === 'running' && !job.abort.signal.aborted
}

export function owe(job: Job, ...marks: Mark[]): void {
  job.reading = oweNow(job.reading, marks)
}

export function dropHanded(world: Pick<Steps, 'handed'>, job: Job | undefined, agentId: string, id: string): void {
  const line = world.handed.get(agentId)
  const at = line?.findIndex((h) => h.id === id) ?? -1
  if (line === undefined || at < 0) return
  line.splice(at, 1)
  const [next] = line
  if (next === undefined) world.handed.delete(agentId)
  else if (at === 0 && job !== undefined) oweAfterRead(job, next.send)
}

export const CHILD_CALL = 'toolu_via_child_'
export const STEP_CALL = 'toolu_step_'
export const SEND_CALL = 'toolu_via_send_'
export const PEER_CALL = 'toolu_via_peer_'

export async function waitStep(world: Steps, agentId: string, turnId: string, after: (wake: () => void) => Timer): Promise<void> {
  const job = world.jobs.get(agentId)
  if (job === undefined || job.turnId !== turnId || !jobRunning(job)) return
  let timer: Timer | undefined
  try {
    await Promise.race([
      pull(job).then(
        () => undefined,
        () => undefined,
      ),
      new Promise<void>((resolve) => {
        timer = after(resolve)
      }),
    ])
  } finally {
    timer?.cancel()
  }
}

export function endJob(world: Steps, agentId: string): void {
  const job = world.jobs.get(agentId)
  if (job === undefined) return
  world.jobs.delete(agentId)
  world.handed.delete(agentId)
  for (const [id, call] of world.calls) if (call.agentId === agentId) world.calls.delete(id)
  job.abort.abort()
  void job.gen.return(undefined as never).catch(() => {})
}

type Move = { chunks: StepChunk[]; result?: StepResult }
type Lane = { w: Steps; job: Job; e: Turn; block: (index: number) => number }

const callId = (prefix: string, turnId: string, count: number) => `${prefix}${turnId.replace(/[^A-Za-z0-9_]/g, '_')}_${count}`

type ToolUse = { id: string; name: string; input: unknown; usage: StepUsage | null }

function toolMove(event: Turn, block: number, { id, name, input, usage }: ToolUse): Move {
  return {
    chunks: [
      { kind: 'tool', index: block, id, name },
      { kind: 'input', index: block, json: JSON.stringify(input) },
      { kind: 'stop', stopReason: 'tool_use', usage },
    ],
    result: { turnId: event.turnId, index: event.index, answer: '', toolUses: [{ name, input }], stopReason: 'tool_use', usage },
  }
}

function sendMove({ w: world, job, e: event, block }: Lane, send: Send): Move {
  const head = send.question === undefined ? undefined : world.handed.get(event.agentId ?? '')?.[0]
  if (send.question !== undefined && head?.id !== send.question) return { chunks: [] }
  job.count += 1
  const id = callId(SEND_CALL, event.turnId, job.count)
  if (head !== undefined) head.sent = id
  const input = { to: send.to, summary: send.summary, message: send.message }
  return toolMove(event, block(-1 - job.count), { id, name: 'SendMessage', input, usage: null })
}

function spawnMove({ w: world, job, e: event, block }: Lane, spawn: Extract<Mark, { kind: 'spawn' }>): Move {
  job.count += 1
  const id = callId(CHILD_CALL, event.turnId, job.count)
  world.spawns.set(id, spawn.child)
  const input = { description: spawn.title, prompt: spawn.prompt || spawn.title, subagent_type: spawn.type, run_in_background: true }
  return toolMove(event, block(-1 - job.count), { id, name: 'Agent', input, usage: null })
}

function peerMove({ w: world, job, e: event, block }: Lane, peer: Extract<Mark, { kind: 'peer' }>): Move {
  job.count += 1
  const id = callId(PEER_CALL, event.turnId, job.count)
  world.peers.set(id, { agentId: peer.owner ?? event.agentId ?? '', id: peer.id })
  return toolMove(event, block(-1 - job.count), { id, name: peer.use.name, input: peer.use.input, usage: null })
}

function callStartMove({ w: world, job, e: event, block }: Lane, call: Extract<Mark, { kind: 'call-start' }>): Move {
  job.count += 1
  const id = callId(STEP_CALL, event.turnId, job.count)
  world.calls.set(id, {
    agentId: event.agentId ?? '',
    id: call.id,
    input: call.input,
    ...(call.input.question ? { question: true as const } : {}),
  })
  return toolMove(event, block(-1 - job.count), { id, name: world.tool, input: call.input, usage: call.usage })
}

function move(lane: Lane, item: Item): Move {
  const { w, job, e, block } = lane
  if (item.kind === 'call-end') return { chunks: [] }
  if (item.kind === 'question-closed') {
    dropHanded(w, job, e.agentId ?? '', item.id)
    return { chunks: [] }
  }
  if (item.kind === 'send') return sendMove(lane, item)
  if (item.kind === 'spawn') return spawnMove(lane, item)
  if (item.kind === 'peer') return peerMove(lane, item)
  if (item.kind === 'call-start') return callStartMove(lane, item)
  return { chunks: ['index' in item ? { ...item, index: block(item.index) } : item] }
}

export type PumpInput = { job: Job; e: Turn; signal: AbortSignal; wait: () => Promise<void>; now?: () => Promise<number> }

export async function* pump(world: Steps, { job, e: event, signal, wait, now }: PumpInput): AsyncGenerator<StepChunk, StepResult> {
  const unlend = lend(job, signal)
  const blocks = new Map<number, number>()
  const block = (index: number) => {
    if (!blocks.has(index)) blocks.set(index, blocks.size)
    return blocks.get(index) as number
  }
  let quiet: Quiet
  try {
    for (;;) {
      const item = next(job)
      if (item === undefined) {
        if (over(job)) return drained(world, job, event)
        quiet = yield* idle({ job, wait, now, quiet, block })
        continue
      }
      const moveResult = move({ w: world, job, e: event, block }, item)
      for (const chunk of moveResult.chunks) yield chunk
      if (moveResult.result !== undefined) return moveResult.result
      if (moveResult.chunks.length > 0) quiet = undefined
    }
  } finally {
    unlend()
  }
}
