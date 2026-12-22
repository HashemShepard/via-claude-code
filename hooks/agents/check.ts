import { checkCommand, checked, HOST_VALUE, type Host, hostFrom, ssh } from '../harness/core/remote'
import { HARNESSES } from '../harness/harnesses'
import { keepHosted } from '../harness/hosted'
import { onPath } from '../harness/install'
import { type Engine, failed, listed, type Outcome } from './subject'

type Reach = Pick<Engine, 'process' | 'env' | 'fs' | 'store'>

const OLDEST_NODE = 22
const NPM_USERS = listed(HARNESSES.filter((harness) => 'install' in harness).map((harness) => harness.name))

async function onlyThere($: Reach, dest: string, names: readonly string[], canRun: boolean): Promise<string[]> {
  const here = await Promise.all(HARNESSES.map(async ({ name, bin }) => !names.includes(name) || (await onPath($, bin))))
  const absent = HARNESSES.filter((_, at) => !here[at]).map(({ name }) => name)
  const saved =
    canRun &&
    (await keepHosted($, dest, absent).then(
      () => true,
      () => false,
    ))
  const agent = (name: string) => {
    if (!canRun) return `fix node there and check again to get a via:${name} agent for it.`
    return saved
      ? `via offers a via:${name} agent for it from your next Claude Code session on.`
      : `via could not save that, so check again to get a via:${name} agent for it.`
  }
  return absent.map((name) => `${name} is on ${dest} but not on this machine: ${agent(name)}`)
}

const majorOf = (found: ReadonlyMap<string, string>) => Number.parseInt(found.get('node')?.slice(1) ?? '', 10)

function problems(found: ReadonlyMap<string, string>, folder: string | undefined, harnesses: number): string[] {
  const node = found.get('node')
  return [
    node === undefined ? 'node is not on the PATH ssh commands get there: no run can start.' : '',
    majorOf(found) < OLDEST_NODE ? `node there is ${node}: a run needs ${OLDEST_NODE} or later.` : '',
    found.has('npm') ? '' : `npm is not on that PATH: ${NPM_USERS} runs install their ACP server with it.`,
    found.has('folder') ? '' : `${folder ?? 'The home folder'} is not a folder that login can open.`,
    harnesses === 0 ? 'No harness via drives is on that PATH.' : '',
  ].filter(Boolean)
}

async function reportOn($: Reach, { dest, folder }: Host, found: ReadonlyMap<string, string>): Promise<Outcome> {
  const harnesses = Object.fromEntries(
    HARNESSES.flatMap(({ name, bin }) => {
      const at = found.get(bin)
      return at === undefined ? [] : [[name, at]]
    }),
  )
  const names = Object.keys(harnesses)
  const report = {
    host: dest,
    ssh: 'connected',
    node: found.get('node'),
    npm: found.get('npm'),
    folder: found.get('folder'),
    harnesses,
    problems: [...problems(found, folder, names.length), ...(await onlyThere($, dest, names, majorOf(found) >= OLDEST_NODE))],
    unchecked: "whether each harness is signed in there: a run's first turn says so if it isn't.",
  }
  return { result: JSON.stringify(report, null, 1) }
}

export async function check($: Reach, value: unknown): Promise<Outcome> {
  if (typeof value !== 'string' || !HOST_VALUE.test(value.trim()))
    return failed('check needs a host: machine[:folder], as in a `host:` line.')
  const host = hostFrom(value.trim())
  const bins = HARNESSES.map((harness) => harness.bin)
  const ran = await $.process
    .run(ssh(host.dest, checkCommand(host.folder, bins)), { timeoutMs: 30_000 })
    .catch((error: unknown) => ({ exitCode: -1, stdout: '', stderr: String(error) }))
  const why = ran.stderr.trim() || `ssh exited with ${ran.exitCode}`
  if (ran.exitCode === 0) {
    const found = checked(ran.stdout)
    if (found.has('done')) return reportOn($, host, found)
    const printed = ran.stdout.trim()
    return failed(
      `The check did not run to its end on ${host.dest}: its login ends or replaces the command. It printed: ${printed.slice(-500) || 'nothing'}`,
    )
  }
  if (ran.exitCode !== 255) return failed(`The check could not run on ${host.dest}: ${why}`)
  return failed(
    `ssh could not connect to ${host.dest}. Runs use key or agent sign-in only, so \`ssh ${host.dest}\` has to work without a question first. ssh said: ${why}`,
  )
}
