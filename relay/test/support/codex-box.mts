import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { installed, sandbox } from './relay-run.mts'

const lock = JSON.parse(readFileSync(new URL('../../codex-acp/package-lock.json', import.meta.url), 'utf8')) as {
  packages: Record<string, { version?: string }>
}
const pinned = lock.packages['node_modules/@agentclientprotocol/codex-acp']?.version
const local = join(homedir(), `.claude/plugins/data/via-inline/acp/codex-acp-${pinned}`)
export const codexAcp = process.env.CODEX_ACP ?? join(local, 'node_modules/@agentclientprotocol/codex-acp/dist/index.js')
const unset = process.env.CODEX_ACP === undefined && !existsSync(join(local, 'installed'))
export const skip = !installed('codex')
  ? 'codex is not on PATH'
  : unset
    ? `set CODEX_ACP, or let a --plugin-dir via run install codex-acp ${pinned} (no finished install at ${local})`
    : !existsSync(codexAcp)
      ? `codex-acp is not at ${codexAcp}`
      : false

export function codexBox(baseUrl: string, features: string[] = []) {
  const b = sandbox()
  const codexHome = join(b.root, 'codex-home')
  mkdirSync(codexHome)
  writeFileSync(
    join(codexHome, 'config.toml'),
    [
      'model = "gpt-5.5"',
      'model_provider = "fake"',
      'web_search = "disabled"',
      '[model_providers.fake]',
      'name = "fake"',
      `base_url = "${baseUrl}"`,
      'wire_api = "responses"',
      '[features]',
      'plugins = false',
      ...features,
      '',
    ].join('\n'),
  )
  return { ...b, env: { HOME: b.home, CODEX_HOME: codexHome, CODEX_PATH: 'codex', RELAY_TITLE: 'Relay test', RELAY_ACP: '2' } }
}

export function otherModel(env: Readonly<Record<string, string>>): string {
  const listed = spawnSync('codex', ['debug', 'models'], { encoding: 'utf8', timeout: 20_000, env: { PATH: process.env.PATH, ...env } })
  const { models = [] } = JSON.parse(listed.stdout) as { models?: { slug?: unknown; visibility?: unknown }[] }
  const other = models.find((m) => m.visibility === 'list' && typeof m.slug === 'string' && m.slug !== 'gpt-5.5')?.slug
  if (typeof other !== 'string') throw new Error(`codex debug models lists no model but the default: ${listed.stderr}`)
  return other
}
