import type { EngineInterface } from 'claude-code'
import { dataDir } from '../shared/data'
import type { Adapter } from './adapter'
import { lockedVersion } from './core/lock'
import { pathCandidates } from './core/path'

type Engine = Pick<EngineInterface, 'process' | 'env' | 'fs' | 'plugin'>
export type Installs = {
  node?: Promise<string | undefined>
  installs: Map<string, Promise<string>>
}

function isFile($: Engine, path: string): Promise<boolean> {
  return $.fs.stat(path).then(
    (s) => s.kind === 'file',
    () => false,
  )
}

const PINNED = ['package.json', 'package-lock.json']
const INSTALLED = 'installed'
const STAGING = '.staging-'

async function pinOf($: Engine, install: { readonly package: string; readonly folder: string }): Promise<string | undefined> {
  const text = await $.fs.read(`${$.plugin.root}/${install.folder}/package-lock.json`).catch(() => undefined)
  return text === undefined ? undefined : lockedVersion(text, install.package)
}

async function prune($: Engine, root: string, dir: string): Promise<void> {
  const family = dir.replace(/\d.*$/, '')
  const entries = await $.fs.list(root).catch(() => [])
  const stale = entries
    .filter(
      (entry) =>
        entry.kind === 'dir' && entry.name.startsWith(family) && entry.name.includes(STAGING) && Date.now() - entry.mtimeMs > 3_600_000,
    )
    .map((entry) => `${root}/${entry.name}`)
  const old = entries
    .filter((entry) => entry.kind === 'dir' && entry.name !== dir && entry.name.startsWith(family) && !entry.name.includes(STAGING))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(1)
    .map((entry) => `${root}/${entry.name}`)
  const outdated = [...stale, ...old]
  if (outdated.length === 0) return
  const remove = "for (const d of process.argv.slice(1)) require('fs').rmSync(d, { recursive: true, force: true })"
  await $.process.run(['node', '-e', remove, ...outdated], { timeoutMs: 60_000 }).catch(() => undefined)
}

type Target = {
  readonly install: { readonly package: string; readonly folder: string }
  readonly latest: boolean
  readonly root: string
  readonly dir: string
  readonly entry: string
  readonly done: string
  readonly pin: string
}

const FLAGS = ['--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund']

function stagingTarget(target: Target): Target {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const dir = `${target.dir}${STAGING}${suffix}`
  return { ...target, dir, entry: `${dir}/${target.entry.slice(target.dir.length + 1)}`, done: `${dir}/${INSTALLED}` }
}

async function removeFolder($: Engine, path: string): Promise<void> {
  const script = "require('fs').rmSync(process.argv[1], { recursive: true, force: true })"
  await $.process.run(['node', '-e', script, path], { timeoutMs: 60_000 }).catch(() => undefined)
}

async function moveFolder($: Engine, from: string, to: string) {
  const script = "require('fs').renameSync(process.argv[1], process.argv[2])"
  return $.process
    .run(['node', '-e', script, from, to], { timeoutMs: 60_000 })
    .catch((error: unknown) => ({ exitCode: -1, stderr: String(error) }))
}

async function place($: Engine, target: Target, staged: Target): Promise<void> {
  const moved = await moveFolder($, staged.dir, target.dir)
  if (moved.exitCode === 0) return
  if (await isFile($, target.done)) {
    await removeFolder($, staged.dir)
    return
  }
  await removeFolder($, target.dir)
  const retried = await moveFolder($, staged.dir, target.dir)
  if (retried.exitCode === 0) return
  await removeFolder($, staged.dir)
  if (await isFile($, target.done)) return
  throw new Error(retried.stderr.trim().split('\n').slice(-3).join(' ') || `could not rename ${staged.dir} into ${target.dir}`)
}

async function prepared($: Engine, target: Target): Promise<string[]> {
  if (target.latest) {
    await $.fs.write(`${target.dir}/package.json`, '{ "private": true }\n')
    return ['npm', 'install', ...FLAGS, `${target.install.package}@latest`]
  }
  for (const file of PINNED) await $.fs.write(`${target.dir}/${file}`, await $.fs.read(`${$.plugin.root}/${target.install.folder}/${file}`))
  return ['npm', 'ci', ...FLAGS]
}

async function installed($: Engine, target: Target): Promise<string> {
  if (!target.latest && (await isFile($, target.done))) return target.entry
  const staged = target.latest ? target : stagingTarget(target)
  const argv = await prepared($, staged)
  const ran = await $.process
    .run(argv, { cwd: staged.dir, timeoutMs: 300_000 })
    .catch((error: unknown) => ({ exitCode: -1, stderr: String(error) }))
  if (ran.exitCode !== 0 && target.latest && (await isFile($, target.entry))) return target.entry
  if (ran.exitCode !== 0) {
    if (!target.latest) await removeFolder($, staged.dir)
    throw new Error(ran.stderr.trim().split('\n').slice(-3).join(' ') || `npm ci exited with ${ran.exitCode}`)
  }
  if (target.latest) return target.entry
  await $.fs.write(staged.done, '')
  await place($, target, staged)
  void prune($, target.root, target.pin)
  return target.entry
}

export async function relayReady(world: Installs, $: Engine, adapter: Adapter, latest: boolean): Promise<{ installed?: string } | string> {
  world.node ??= $.process.run(['node', '-p', "process.versions.node + ' ' + process.features.typescript"], { timeoutMs: 15_000 }).then(
    (r) => (r.exitCode === 0 ? r.stdout.trim() : undefined),
    () => undefined,
  )
  const [version, typescript] = (await world.node)?.split(' ') ?? []
  if (typescript !== 'strip' && typescript !== 'transform')
    return `via needs a Node that runs TypeScript by default, 22.18 or later (23.6 or later on Node 23), on PATH to run ${adapter.name}${version ? `, not ${version}` : ''}. Install a current Node LTS and restart Claude Code.`
  const install = adapter.relay?.install
  if (!install) return {}
  const name = install.package.split('/').at(-1) as string
  const data = await dataDir($)
  if (!data) return `${adapter.name} could not get via's plugin data folder from Claude Code to install ${name} into.`
  const pinned = latest ? undefined : await pinOf($, install)
  if (!latest && pinned === undefined)
    return `${adapter.name} could not read which ${name} version to install from ${install.folder}/package-lock.json; reinstall the via plugin.`
  const pin = `${name}-${pinned}`
  const root = `${data}/acp`
  const dir = `${root}/${latest ? 'latest' : pin}`
  const entry = `${dir}/${install.entry}`
  const done = `${dir}/${INSTALLED}`
  let installing = world.installs.get(dir)
  if (!installing) {
    installing = installed($, { install, latest, root, dir, entry, done, pin })
    world.installs.set(dir, installing)
  }
  return installing.then(
    (installed) => ({ installed }),
    (error: unknown) => {
      world.installs.delete(dir)
      return `${adapter.name} could not install ${latest ? `${name}@latest` : pin} (npm ci): ${String((error as { message?: unknown })?.message ?? error)}`
    },
  )
}

export async function onPath($: Pick<EngineInterface, 'env' | 'fs'>, bin: string): Promise<boolean> {
  const found = await Promise.all(
    pathCandidates(bin, (await $.env.get('PATH')) ?? '', await $.env.get('PATHEXT')).map((candidate) =>
      $.fs.stat(candidate).then(
        (s) => s.kind === 'file',
        () => false,
      ),
    ),
  )
  return found.includes(true)
}
