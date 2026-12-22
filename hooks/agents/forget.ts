import type { Adapter } from '../harness/adapter'
import { hostFrom } from '../harness/core/remote'
import type { RelayLineOf, Unchecked } from '../harness/core/wire-relay'
import { relayReady } from '../harness/install'
import { remoteReady, remoteRequest } from '../run/remote'
import { isRecord } from '../shared/json'
import type { World } from '../world'
import { type AgentRecord, forgetRecord, freshRecord } from './record'
import { type Engine, failed, live, markedRunning, type Outcome, type Subject } from './subject'

type Forgetting = {
  w: World
  agentId: string
  record: AgentRecord | undefined
  title: string
  adapter: Adapter
  session: string | undefined
  busy: string
}

type Forgotten = RelayLineOf<'forgotten'>
type RelayLine = Unchecked<Forgotten> & Unchecked<RelayLineOf<'error'>>
type Ran = { exitCode: number; stdout: string; stderr: string }

function questionOf(forgetting: Forgetting): string {
  const title = forgetting.title ? `"${forgetting.title}" ` : ''
  const what = forgetting.session
    ? `its ${forgetting.adapter.name} session (${forgetting.session}) and via's record of it`
    : "via's record of it (it has no harness session)"
  return `Forget the ${forgetting.adapter.name} agent ${title}(${forgetting.agentId})? This deletes ${what}, so it can't be resumed.`
}

async function askForget($: Engine, forgetting: Forgetting): Promise<Outcome | undefined> {
  const FORGET = 'Forget it'
  const answer = await $.ui.ask(questionOf(forgetting), { header: 'via', options: [FORGET, 'Keep it'] }).catch(() => undefined)
  if (answer === undefined) return failed(`Not forgotten: nobody answered the question (a -p run, or the dialog was dismissed).`)
  if (answer !== FORGET) return { result: `Not forgotten: the person chose "${answer}".` }
  const now = await freshRecord(forgetting.w, $, forgetting.agentId)
  if (forgetting.record !== undefined && now === undefined) return { result: `${forgetting.agentId} was already forgotten.` }
  const taskRunning = live((await $.agent.list()).find((agent) => agent.id === forgetting.agentId)?.taskStatus)
  if (forgetting.w.jobs.has(forgetting.agentId) || taskRunning || (await markedRunning($, now))) return failed(forgetting.busy)
  if (now?.session !== forgetting.session)
    return failed(`Not forgotten: ${forgetting.agentId}'s session changed while you were asked. Ask again.`)
  return undefined
}

export function relayLines(stdout: string): RelayLine[] {
  return stdout
    .split('\n')
    .flatMap((line): RelayLine[] => {
      try {
        const said: unknown = JSON.parse(line)
        return isRecord(said) ? [said] : []
      } catch {
        return []
      }
    })
    .filter((line) => typeof line.relay === 'string')
}

export function failureWhy(said: readonly RelayLine[], ran: Ran): unknown {
  const lines = ran.stderr.trim().split('\n')
  const last = lines.findLast((line) => line.trim() !== '' && !line.startsWith('acp relay: ')) ?? lines.pop()
  return said.find((line) => line.relay === 'error')?.message ?? (last || `exit ${ran.exitCode}`)
}

const HOW: Readonly<Record<Forgotten['how'], string>> = { archived: 'archived', deleted: 'deleted', gone: 'already gone from' }

const forgot = (line: RelayLine, session: string): line is Forgotten =>
  line.relay === 'forgotten' && line.sessionId === session && typeof line.how === 'string' && Object.hasOwn(HOW, line.how)

function notForgottenWhy(said: readonly RelayLine[], ran: Ran): string {
  const other = ran.exitCode === 0 ? said.find((line) => line.relay === 'forgotten') : undefined
  return other === undefined ? String(failureWhy(said, ran)) : `the relay said ${JSON.stringify(other)}`
}

async function readyOf($: Engine, forgetting: Forgetting, host: string | undefined): Promise<{ installed?: string } | string> {
  const { w, adapter } = forgetting
  if (!adapter.relay) return {}
  const install = adapter.relay.install
  const latest = w.latest.has(adapter.name)
  return host === undefined || install === undefined
    ? relayReady(w, $, adapter, latest)
    : remoteReady($, w, { host: hostFrom(host), install, latest })
}

async function deleteSession($: Engine, forgetting: Forgetting): Promise<Outcome | string> {
  const session = forgetting.session
  const forget = forgetting.adapter.forget
  if (!session || forget === undefined) return 'deleted'
  const host = forgetting.record?.choice?.host
  const ready = await readyOf($, forgetting, host)
  if (typeof ready === 'string') return failed(`Not forgotten: ${ready}`)
  const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))
  const request = forget.request({ root: $.plugin.root, session, installed: ready.installed })
  const ran = await (host === undefined ? Promise.resolve(request) : remoteRequest($, forgetting.w, hostFrom(host), request))
    .then((run) =>
      $.process.run([...run.argv], {
        env: 'env' in run ? run.env : undefined,
        stdin: '',
        ...(home ? { cwd: home } : {}),
        timeoutMs: 60_000,
      }),
    )
    .catch((error: unknown) => ({ exitCode: -1, stdout: '', stderr: String(error) }))
  const said = relayLines(ran.stdout)
  const done = said.find((line): line is Forgotten => forgot(line, session))
  if (ran.exitCode !== 0 || done === undefined) {
    return failed(
      `Not forgotten: ${forgetting.adapter.name} did not delete session ${session}: ${notForgottenWhy(said, ran)}. via kept its record.`,
    )
  }
  return HOW[done.how]
}

function harnessOf(forgetting: Forgetting, how: string): string {
  const session = forgetting.session
  if (!session) return 'it had no harness session'
  const base = `${forgetting.adapter.name} ${how === 'already gone from' ? `session ${session} was already gone` : `session ${session} ${how}`}`
  return forgetting.adapter.forget?.note ? `${base} (${forgetting.adapter.forget.note.replace('<session>', session)})` : base
}

async function finishForget($: Engine, forgetting: Forgetting, how: string): Promise<Outcome> {
  const kept = await forgetRecord(forgetting.w, $, forgetting.agentId).then(
    () => undefined,
    (error: unknown) => String(error),
  )
  const harness = harnessOf(forgetting, how)
  if (kept !== undefined)
    return failed(`Forgot ${forgetting.agentId} only in part: ${harness}, but via could not remove its record (${kept}).`)
  return { result: `Forgot ${forgetting.agentId}: ${harness}, and via's record removed.` }
}

export async function forget($: Engine, world: World, agentId: string, subject: Subject): Promise<Outcome> {
  const adapter = world.adapters.get(subject.harness)
  if (adapter === undefined) return failed(`via no longer drives ${subject.harness}, so it cannot delete this agent's session.`)
  if (subject.nested) return failed(`${agentId} is a subagent of a ${adapter.name} run: its session is part of its parent's.`)
  const busy = `${agentId} is running: stop it, or wait for its answer, before forgetting it.`
  if (world.jobs.has(agentId) || subject.running) return failed(busy)
  const session = subject.record?.session
  if (session === undefined && (subject.record === undefined || subject.record.rebuilt === true))
    return failed(`via has no record of ${agentId}'s ${adapter.name} session, so it can't forget it: delete it in ${adapter.name} itself.`)
  if (session && adapter.forget === undefined)
    return failed(
      `${adapter.name} offers via no way to delete its sessions, so via keeps this agent: its session stays in ${adapter.name}'s history.`,
    )
  const forgetting: Forgetting = { w: world, agentId, record: subject.record, title: subject.title, adapter, session, busy }
  const asked = await askForget($, forgetting)
  if (asked !== undefined) return asked
  const deleted = await deleteSession($, forgetting)
  if (typeof deleted !== 'string') return deleted
  return finishForget($, forgetting, deleted)
}
