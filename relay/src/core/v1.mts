import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type * as v1 from '@agentclientprotocol/sdk/unstable'

export type OpenedSession = {
  readonly modes?: v1.SessionModeState | null
  readonly configOptions?: readonly v1.SessionConfigOption[] | null
}

export type Translator = {
  sessionOpened(sessionId: string, opened: OpenedSession): void
  update(notification: v1.SessionNotification): v2.UpdateSessionNotification[]
  promptStarted(sessionId: string): v2.UpdateSessionNotification[]
  promptEnded(sessionId: string, stopReason: v1.StopReason, usage?: v1.Usage | null): v2.UpdateSessionNotification[]
  promptFailed(sessionId: string, error: v1.Error): v2.UpdateSessionNotification[]
}

type ChunkKind = 'user_message_chunk' | 'agent_message_chunk' | 'agent_thought_chunk'

type Session = {
  options: v2.SessionConfigOption[] | null
  readonly open: Record<ChunkKind, string | null>
  readonly counts: Record<ChunkKind, number>
}

const MESSAGE_NAME: Record<ChunkKind, string> = {
  user_message_chunk: 'user_message',
  agent_message_chunk: 'agent_message',
  agent_thought_chunk: 'agent_thought',
}

const MODE_OPTION_ID = 'mode'
const MODE_OPTION_NAME = 'Session Mode'
const LEGACY_PLAN_ID = 'plan-1'
const DIFF_META_KEY = 'via/v1Diff'

const selectOptions = (options: v1.SessionConfigSelectOptions): v2.SessionConfigSelectOptions => {
  const grouped = (all: v1.SessionConfigSelectOptions): all is v1.SessionConfigSelectGroup[] => all.some((one) => 'group' in one)
  if (!grouped(options)) return options
  return options.map(({ group, ...rest }) => ({ ...rest, groupId: group }))
}

const configOption = (option: v1.SessionConfigOption): v2.SessionConfigOption => {
  if (option.type === 'boolean') {
    const { id, ...rest } = option
    return { ...rest, configId: id }
  }
  const { id, options, ...rest } = option
  return { ...rest, configId: id, options: selectOptions(options) }
}

const modeOption = (modes: v1.SessionModeState): v2.SessionConfigOption => ({
  configId: MODE_OPTION_ID,
  name: MODE_OPTION_NAME,
  category: 'mode',
  type: 'select',
  currentValue: modes.currentModeId,
  options: modes.availableModes.map(({ id, ...rest }) => ({ value: id, ...rest })),
})

const isModeOption = (option: v2.SessionConfigOption) => option.category === 'mode' && option.type === 'select'

const withMode = (options: readonly v2.SessionConfigOption[], currentValue: string): v2.SessionConfigOption[] =>
  options.map((option) => (isModeOption(option) && option.type === 'select' ? { ...option, currentValue } : option))

const toolCallContent = (content: v1.ToolCallContent): v2.ToolCallContent[] => {
  switch (content.type) {
    case 'content':
    case 'session':
      return [content]
    case 'diff': {
      const { path, oldText, newText, _meta } = content
      const meta = { ..._meta, [DIFF_META_KEY]: { oldText: oldText ?? null, newText } }
      return [
        {
          type: 'diff',
          changes: [oldText == null ? { operation: 'add', path, fileType: 'text' } : { operation: 'modify', path, fileType: 'text' }],
          _meta: meta,
        },
      ]
    }
    case 'terminal':
      return []
    default:
      return content satisfies never
  }
}

const received = <T,>(value: unknown): T => value as T

const idleState = (stopReason: v1.StopReason, usage: v1.Usage | null | undefined): v2.StateUpdate => {
  const extra = usage != null ? { usage } : {}
  switch (stopReason) {
    case 'end_turn':
      return { state: 'idle', stopReason, ...extra }
    case 'max_tokens':
      return { state: 'idle', stopReason, ...extra }
    case 'max_turn_requests':
      return { state: 'idle', stopReason, ...extra }
    case 'refusal':
      return { state: 'idle', stopReason, ...extra }
    case 'cancelled':
      return { state: 'idle', stopReason, ...extra }
    default:
      return received<v2.StateUpdate>({ state: 'idle', stopReason, ...extra })
  }
}

const ENDS: Record<ChunkKind, readonly ChunkKind[]> = {
  user_message_chunk: ['agent_message_chunk', 'agent_thought_chunk'],
  agent_message_chunk: ['user_message_chunk'],
  agent_thought_chunk: ['user_message_chunk'],
}

const noneOpen = (): Record<ChunkKind, string | null> => ({
  user_message_chunk: null,
  agent_message_chunk: null,
  agent_thought_chunk: null,
})

const closeMessages = (session: Session) => {
  Object.assign(session.open, noneOpen())
}

type Of<Kind extends v1.SessionUpdate['sessionUpdate']> = Extract<v1.SessionUpdate, { sessionUpdate: Kind }>
type Said = v2.UpdateSessionNotification[]
type Report = { readonly [key: string]: unknown } | null

const say = (n: v1.SessionNotification, update: v2.SessionUpdate, report?: Report): Said => [
  { ...n, update, ...(report != null && { _meta: { ...n._meta, ...report } }) },
]

const messageId = (session: Session, kind: ChunkKind, supplied: string | null | undefined): string => {
  for (const other of ENDS[kind]) session.open[other] = null
  if (supplied != null) {
    session.open[kind] = null
    return supplied
  }
  const open = session.open[kind]
  if (open != null) return open
  session.counts[kind] += 1
  const id = `${MESSAGE_NAME[kind]}-${session.counts[kind]}`
  session.open[kind] = id
  return id
}

const toolCallUpdate = (u: v1.ToolCall | v1.ToolCallUpdate): v2.SessionUpdate => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: u.toolCallId,
  ...(u.name != null && { name: u.name }),
  ...(u.title != null && { title: u.title }),
  ...(u.kind != null && { kind: u.kind }),
  ...(u.status != null && { status: u.status }),
  ...(u.content != null && { content: u.content.flatMap(toolCallContent) }),
  ...(u.locations != null && { locations: u.locations }),
  ...(u.rawInput != null && { rawInput: u.rawInput }),
  ...(u.rawOutput != null && { rawOutput: u.rawOutput }),
})

const planUpdate = (n: v1.SessionNotification, u: Of<'plan'>): Said =>
  say(n, {
    sessionUpdate: 'plan_update',
    plan: { type: 'items', planId: LEGACY_PLAN_ID, entries: u.entries },
    ...(u._meta != null && { _meta: u._meta }),
  })

const commandsUpdate = (n: v1.SessionNotification, u: Of<'available_commands_update'>): Said =>
  say(n, {
    ...u,
    availableCommands: u.availableCommands.map(({ input, ...command }) => ({
      type: 'command',
      ...command,
      ...(input != null && { input: { type: 'text', ...input } }),
    })),
  })

const configUpdate = (notification: v1.SessionNotification, session: Session, update: Of<'config_option_update'>): Said => {
  session.options = update.configOptions.map(configOption)
  return say(notification, { ...update, configOptions: session.options })
}

const modeUpdate = (notification: v1.SessionNotification, session: Session, update: Of<'current_mode_update'>): Said => {
  if (!session.options?.some(isModeOption)) return []
  session.options = withMode(session.options, update.currentModeId)
  return say(notification, {
    sessionUpdate: 'config_option_update',
    configOptions: session.options,
    ...(update._meta != null && { _meta: update._meta }),
  })
}

const subagentUpdate = (notification: v1.SessionNotification, update: Of<'subagent_update'>): Said => {
  const { state, ...rest } = update
  const child = state != null ? received<v2.StateUpdate>(state) : null
  return [
    ...say(notification, { ...rest, ...(child && { state: child }) }),
    ...(child ? [{ sessionId: update.sessionId, update: { sessionUpdate: 'state_update' as const, ...child } }] : []),
  ]
}

const translate = (notification: v1.SessionNotification, session: Session): Said => {
  const update = notification.update
  switch (update.sessionUpdate) {
    case 'user_message_chunk':
    case 'agent_message_chunk':
    case 'agent_thought_chunk':
      return say(notification, { ...update, messageId: messageId(session, update.sessionUpdate, update.messageId) })
    case 'tool_call':
    case 'tool_call_update':
      closeMessages(session)
      return say(notification, toolCallUpdate(update), update._meta)
    case 'plan':
      return planUpdate(notification, update)
    case 'available_commands_update':
      return commandsUpdate(notification, update)
    case 'config_option_update':
      return configUpdate(notification, session, update)
    case 'current_mode_update':
      return modeUpdate(notification, session, update)
    case 'subagent_update':
      return subagentUpdate(notification, update)
    case 'cursor_update':
    case 'session_rewound':
      return say(notification, received(update))
    case 'plan_update':
    case 'plan_removed':
    case 'session_info_update':
    case 'usage_update':
    case 'notice':
    case 'compaction_update':
    case 'compaction_summary_chunk':
    case 'session_message':
    case 'session_message_chunk':
    case 'prompt_suggestions_update':
      return say(notification, update)
    default:
      return update satisfies never
  }
}

export function translator(): Translator {
  const sessions = new Map<string, Session>()

  const sessionOf = (sessionId: string): Session => {
    const known = sessions.get(sessionId)
    if (known) return known
    const made: Session = {
      options: null,
      open: noneOpen(),
      counts: { user_message_chunk: 0, agent_message_chunk: 0, agent_thought_chunk: 0 },
    }
    sessions.set(sessionId, made)
    return made
  }

  return {
    sessionOpened(sessionId, opened) {
      const session = sessionOf(sessionId)
      const listed = (opened.configOptions ?? []).map(configOption)
      const withModes = opened.modes && !listed.some(isModeOption) ? [...listed, modeOption(opened.modes)] : listed
      session.options = withModes.length > 0 ? withModes : null
    },
    update(notification) {
      return translate(notification, sessionOf(notification.sessionId))
    },
    promptStarted(sessionId) {
      closeMessages(sessionOf(sessionId))
      return [{ sessionId, update: { sessionUpdate: 'state_update', state: 'running' } }]
    },
    promptFailed(sessionId, error) {
      closeMessages(sessionOf(sessionId))
      return [{ sessionId, update: { sessionUpdate: 'state_update', state: 'idle', stopReason: 'error', error } }]
    },
    promptEnded(sessionId, stopReason, usage) {
      closeMessages(sessionOf(sessionId))
      return [{ sessionId, update: { sessionUpdate: 'state_update', ...idleState(stopReason, usage) } }]
    },
  }
}
