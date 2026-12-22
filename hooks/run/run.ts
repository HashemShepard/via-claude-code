import type { Child, EngineInterface, ProcessSpawnRequest, TurnStepChunk } from 'claude-code'
import type { Adapter, Choice, Fork, Mode } from '../harness/adapter'
import { nearestModels } from '../harness/core/prompt'
import { hostFrom, type RelayRequest } from '../harness/core/remote'
import type { InboxLine, RelayEnv } from '../harness/core/wire-relay'
import { closeChildren, nestedFor, route } from '../nested/core/children'
import type { Inbox } from '../questions/state'
import { answerAsk, closeInbox, undeliveredNotice, undeliveredSteers } from '../questions/steer'
import { dataDir } from '../shared/data'
import type { World } from '../world'
import { type EngineHost, engine, type RunResult } from './core/engine'
import type { Mark } from './core/jobs'
import type { StepUsage } from './core/step'
import { failPeers, listPeers } from './peer'
import { endInput, feedOf, type Pipe, pipe, sendLine, sendText, terminate } from './pipe'
import { remoteRequest } from './remote'

const STOP_LINE = JSON.stringify({ stop: true } satisfies InboxLine)
const STOPPED = 'the harness run was stopped'

const notActive = (name: string) =>
  `The via plugin did not run this task, so ${name} did not answer it. Check the plugin is loaded in /plugin and restart Claude Code.`
export const cutOff = (name: string) =>
  `This ${name} run was cut off before it answered, as happens when the session is sent to the background. Send the task again to run it.`
export const notActivePrompt = (name: string) =>
  `You are not ${name}: this plugin did not take this step. Use no tools and do not attempt the task. Reply with exactly this and nothing else:\n\n${notActive(name)}`
export type { RunResult }
export type RunInput = {
  agentId: string
  choice: Choice
  prompt: string
  signal: AbortSignal
  inbox: Inbox | undefined
  session: string | undefined
  fork?: Fork | undefined
  block?: number
  guard: Readonly<Record<string, string>> | undefined
  mode: Mode
  installed?: string
  models?: readonly string[]
  save(session: string, folder?: string): Promise<void>
  used(usage: StepUsage): void
}

function opened($: Pick<EngineInterface, 'process'>, line: Pipe, requested: Promise<ProcessSpawnRequest>): Promise<Child> {
  const opening = requested.then(async ({ input, ...request }) => ({ input, ...(await $.process.open(request)) }))
  const token = opening.then(
    (child) => child.token,
    () => undefined,
  )
  line.begin(
    token,
    opening.then((child) => sendText($, child.token, `${JSON.stringify(child.input ?? '')}\n`)),
  )
  return opening.then((child) => child.token)
}

async function relayed(
  $: Pick<EngineInterface, 'clock' | 'env' | 'plugin' | 'process' | 'fs'>,
  world: Pick<World, 'records' | 'peerMessages' | 'remotes'>,
  run: { readonly agentId: string; readonly host?: string; readonly fork?: Fork | undefined },
  request: ProcessSpawnRequest,
): Promise<ProcessSpawnRequest> {
  const { agentId, host, fork } = run
  const title = world.records.get(agentId)?.description
  const data = host === undefined && (await $.env.get('VIA_TRACE')) === '1' ? await dataDir($) : undefined
  const extra = {
    ...(fork ? { RELAY_FORK: fork.session, ...(fork.folder ? { RELAY_FORK_FOLDER: fork.folder } : {}) } : {}),
    ...(world.peerMessages ? { RELAY_PEER: '1' as const } : {}),
    ...(title ? { RELAY_TITLE: `via: ${title}` } : {}),
    ...(data ? { RELAY_TRACE: `${data}/traces/${agentId}-${await $.clock.now()}.jsonl` } : {}),
  } satisfies RelayEnv
  if (host !== undefined) {
    const { env, ...rest } = request
    const remote = { ...request, env: { ...env, ...extra } }
    return { ...rest, ...(await remoteRequest($, world, hostFrom(host), remote)) }
  }
  return {
    ...request,
    env: {
      ...request.env,
      ...extra,
    },
  }
}

type Hosted = Pick<RunInput, 'agentId' | 'inbox' | 'save'> & { line: Pipe; models: readonly string[]; host: string | undefined }

function hostOf(
  world: World,
  adapter: Adapter,
  $: Pick<EngineInterface, 'process' | 'clock' | 'ui' | 'agent' | 'store'>,
  hosted: Hosted,
): EngineHost {
  const { agentId, inbox, save, line, models, host } = hosted
  const at = host === undefined ? undefined : hostFrom(host)
  return {
    name: adapter.name,
    ...(at ? { where: at.folder ? `${at.dest} in ${at.folder}` : at.dest } : {}),
    timeoutMinutes: world.timeoutMinutes,
    after: (ms, wake) => $.clock.after(ms, wake),
    save,
    answer: (ask) => void answerAsk($, { inboxes: world.inboxes, agentId, inbox, ask, harness: adapter.name }),
    failPeers: () => failPeers($, world, { agentId, line }),
    listPeers: ({ id, child }) =>
      void listPeers($, world, {
        agentId: (child === undefined ? undefined : nestedFor(world.nested, agentId, child)) ?? agentId,
        line,
        id,
      }),
    close: async (stopped) => {
      if (world.stdins.get(agentId) === line) {
        world.stdins.delete(agentId)
        closeChildren(world, agentId, stopped === undefined ? undefined : STOPPED)
      }
      if (inbox) closeInbox(agentId, inbox, world.inboxes)
    },
    interrupt: () => inbox?.interrupt,
    askStop: () =>
      sendLine($, line, STOP_LINE).then(
        () => true,
        () => false,
      ),
    endInput: () => endInput($, line),
    terminate: () => terminate($, line),
    steersLeft: (steered) => undeliveredSteers(inbox, steered),
    undelivered: (steered) => undeliveredNotice(inbox, steered, adapter.name),
    nearest: (model) => nearestModels(model, models),
  }
}

function withoutLogin(request: RelayRequest): RelayRequest {
  const { RELAY_LOGIN_UNLESS: _, ...env } = request.env ?? {}
  return { ...request, env }
}

export async function* run(
  world: World,
  adapter: Adapter,
  $: Pick<EngineInterface, 'process' | 'clock' | 'plugin' | 'fs' | 'env' | 'ui' | 'agent' | 'store'>,
  { agentId, choice, prompt, signal, inbox, session, fork, block = 0, guard, mode, installed, models = [], save, used }: RunInput,
): AsyncGenerator<TurnStepChunk | Mark, RunResult> {
  const started = adapter.start({
    choice,
    prompt,
    session,
    agentId,
    root: $.plugin.root,
    steering: inbox !== undefined,
    files: inbox?.files,
    guard,
    mode,
    installed,
    peer: world.peerMessages,
    ...(fork ? { fork } : {}),
  })
  const request = world.interactive ? started : withoutLogin(started)
  const type = `${$.plugin.name}:${adapter.name}`
  const line = inbox?.pipe ?? pipe()
  if (world.stdins.has(agentId)) closeChildren(world, agentId, STOPPED)
  world.stdins.set(agentId, line)
  const feed = feedOf($, opened($, line, relayed($, world, { agentId, host: choice.host, fork }, request)))
  return yield* engine(feed, hostOf(world, adapter, $, { agentId, inbox, save, line, models, host: choice.host }), {
    ports: {
      name: adapter.name,
      interrupted: () => {
        if (inbox) inbox.interrupt = undefined
      },
      used,
      route: (event) => route(world, agentId, type, event),
    },
    parse: adapter.events(),
    block,
    prompt,
    model: choice.model,
    models,
    signal,
  })
}
