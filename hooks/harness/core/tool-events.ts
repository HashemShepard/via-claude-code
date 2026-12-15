import { isRecord } from '../../shared/json'
import { cap, clip, outputOf, partsOf, relative, tail } from './events'
import type { Norm } from './norm'
import type { SessionState, Update } from './session-state'

const TERMINAL_BYTES = 8192
const STREAMED_CHARS = 4000

const bytesOf = (data: unknown): Uint8Array => {
  if (typeof data !== 'string') return new Uint8Array()
  try {
    return Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  } catch {
    return new Uint8Array()
  }
}

const appended = (before: Uint8Array | undefined, more: Uint8Array): Uint8Array => {
  const all = new Uint8Array((before?.length ?? 0) + more.length)
  all.set(before ?? new Uint8Array())
  all.set(more, before?.length ?? 0)
  return all.slice(-TERMINAL_BYTES)
}

const refer = (state: SessionState, call: string, items: unknown) => {
  for (const item of Array.isArray(items) ? items.filter(isRecord) : [])
    if (item.type === 'terminal' && typeof item.terminalId === 'string')
      state.terminals.set(item.terminalId, (state.terminals.get(item.terminalId) ?? new Set()).add(call))
}

const terminalsOf = (s: SessionState, call: string) =>
  [...s.terminals].flatMap(([terminal, owners]) => (owners.has(call) ? [terminal] : []))

export const toolCallContentChunk = (state: SessionState, update: Update<'tool_call_content_chunk'>, cwd: string): Norm[] => {
  if (typeof update.toolCallId !== 'string' || state.ended.has(update.toolCallId)) return []
  const id = update.toolCallId
  refer(state, id, [update.content])
  const before = state.streamed.get(id) ?? state.reported.get(id) ?? ''
  const more = before.length >= STREAMED_CHARS ? '' : partsOf([update.content], cwd, state.from).join('\n')
  state.streamed.set(id, more ? (before ? `${before}\n${more}` : more) : before)
  return []
}

export const terminalUpdate = (state: SessionState, update: Update<'terminal_update'>): Norm[] => {
  if (typeof update.terminalId !== 'string') return []
  const terminal = update.terminalId
  const snapshot = isRecord(update.output) ? update.output.data : undefined
  if (update.output === null) state.terminalBytes.delete(terminal)
  if (typeof snapshot === 'string') state.terminalBytes.set(terminal, appended(undefined, bytesOf(snapshot)))
  const code = isRecord(update.exitStatus) ? update.exitStatus.exitCode : undefined
  if (update.exitStatus === null) state.terminalExit.delete(terminal)
  if (typeof code === 'number') state.terminalExit.set(terminal, code)
  return []
}

export const terminalOutputChunk = (state: SessionState, update: Update<'terminal_output_chunk'>): Norm[] => {
  if (typeof update.terminalId !== 'string') return []
  const terminal = update.terminalId
  state.terminalBytes.set(terminal, appended(state.terminalBytes.get(terminal), bytesOf(update.data)))
  return []
}

const noteCall = (state: SessionState, id: string, update: Update<'tool_call_update'>) => {
  if (typeof update.title === 'string') state.titles.set(id, update.title)
  if (typeof update.kind === 'string') state.kinds.set(id, update.kind)
  const where = Array.isArray(update.locations) ? update.locations.find((l) => isRecord(l)) : undefined
  if (typeof where?.path === 'string') state.paths.set(id, where.path)
}

const noteOutput = (state: SessionState, id: string, update: Update<'tool_call_update'>, report: Record<string, unknown>) => {
  const delta = isRecord(report.terminal_output_delta) ? report.terminal_output_delta.data : undefined
  const whole = isRecord(report.terminal_output) ? report.terminal_output.data : undefined
  if (typeof whole === 'string') {
    state.printed.set(id, tail((state.printed.get(id) ?? '') + whole, 2000))
    state.terminalOutputs.add(id)
  } else if (typeof delta === 'string') state.printed.set(id, tail((state.printed.get(id) ?? '') + delta, 2000))
  const raw = isRecord(update.rawOutput) ? (update.rawOutput as Record<string, unknown>).exit_code : undefined
  const exit = isRecord(report.terminal_exit) ? report.terminal_exit.exit_code : raw
  const reportedExit = state.terminalOutputs.has(id) && /exited with code -?\d+\.?$/.test((state.printed.get(id) ?? '').trim())
  if (typeof exit === 'number' && !reportedExit) state.exits.set(id, exit)
}

const noteContent = (state: SessionState, id: string, call: Update<'tool_call_update'>, cwd: string) => {
  if (call.content === null || (Array.isArray(call.content) && call.content.some((item) => isRecord(item) && item.type === 'terminal'))) {
    state.streamed.delete(id)
    state.reported.delete(id)
  }
  if (Array.isArray(call.content)) {
    refer(state, id, call.content)
    const rendered = partsOf(call.content, cwd, state.from).join('\n')
    if (state.streamed.has(id) && rendered) state.streamed.set(id, rendered.slice(0, STREAMED_CHARS))
  }
  const now = Array.isArray(call.content) && call.content.length > 0 ? outputOf(call, cwd, state.from) : ''
  if (now) state.reported.set(id, now)
}

const callOf = (state: SessionState, id: string, cwd: string): Norm => {
  const path = state.paths.get(id)
  return {
    k: 'call',
    id,
    kind: state.kinds.get(id) ?? 'other',
    title: clip(relative(state.titles.get(id) ?? 'tool', cwd)),
    ...(path ? { path } : {}),
  }
}

const opened = (state: SessionState, id: string, cwd: string): Norm[] => {
  if (state.shown.has(id)) return []
  state.shown.add(id)
  return [callOf(state, id, cwd)]
}

const printedBy = (state: SessionState, id: string) => {
  const text = terminalsOf(state, id)
    .map((terminal) => new TextDecoder().decode(state.terminalBytes.get(terminal)))
    .join('')
  return state.printed.get(id) ?? tail(text, 2000)
}

const outputBy = (state: SessionState, id: string, update: Update<'tool_call_update'>, cwd: string) => {
  const gathered = state.streamed.get(id)
  const own =
    gathered === undefined
      ? outputOf(update, cwd, state.from)
      : cap(gathered.trim(), 2000) || outputOf({ rawOutput: update.rawOutput }, cwd, state.from)
  const said = own || state.reported.get(id) || printedBy(state, id).trim()
  const code = state.exits.get(id) ?? terminalsOf(state, id).flatMap((t) => state.terminalExit.get(t) ?? [])[0]
  return code && !said.includes(`exit code ${code}`) ? `${said}${said ? '\n' : ''}exit code ${code}` : said
}

const release = (state: SessionState, id: string) => {
  for (const held of [
    state.titles,
    state.paths,
    state.kinds,
    state.printed,
    state.reported,
    state.exits,
    state.streamed,
    state.terminalOutputs,
  ])
    held.delete(id)
  for (const terminal of terminalsOf(state, id)) {
    const owners = state.terminals.get(terminal)
    owners?.delete(id)
    if (owners?.size === 0) {
      state.terminals.delete(terminal)
      state.terminalBytes.delete(terminal)
      state.terminalExit.delete(terminal)
    }
  }
}

const closed = (state: SessionState, id: string, update: Update<'tool_call_update'>, cwd: string): Norm[] => {
  state.ended.add(id)
  const called: Norm = {
    k: 'called',
    id,
    output: outputBy(state, id, update, cwd) || (update.status === 'cancelled' ? 'cancelled' : ''),
    failed: update.status !== 'completed',
  }
  release(state, id)
  return [called]
}

export const toolCallUpdate = (
  state: SessionState,
  update: Update<'tool_call_update'>,
  cwd: string,
  report: Record<string, unknown>,
): Norm[] => {
  if (typeof update.toolCallId !== 'string' || state.ended.has(update.toolCallId)) return []
  const id = update.toolCallId
  noteCall(state, id, update)
  noteOutput(state, id, update, report)
  noteContent(state, id, update, cwd)
  if (update.status === 'in_progress') return opened(state, id, cwd)
  if (update.status === 'completed' || update.status === 'failed' || update.status === 'cancelled')
    return [...opened(state, id, cwd), ...closed(state, id, update, cwd)]
  return []
}
