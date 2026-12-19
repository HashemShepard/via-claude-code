import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import viaPeer from '../pi-peer.ts'

const saved = { url: process.env.VIA_PEER_URL, token: process.env.VIA_PEER_TOKEN }
afterEach(() => {
  for (const [name, value] of [
    ['VIA_PEER_URL', saved.url],
    ['VIA_PEER_TOKEN', saved.token],
  ] as const)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
})

const registered = (env: { url?: string; token?: string }) => {
  delete process.env.VIA_PEER_URL
  delete process.env.VIA_PEER_TOKEN
  if (env.url !== undefined) process.env.VIA_PEER_URL = env.url
  if (env.token !== undefined) process.env.VIA_PEER_TOKEN = env.token
  const servers: [string, unknown][] = []
  viaPeer({ registerMcpServer: (name, config) => servers.push([name, config]) })
  return servers
}

test("with the relay's address and token, the extension registers via's MCP server with its tools declared to the model", () => {
  assert.deepEqual(registered({ url: 'http://127.0.0.1:4321/mcp', token: 'abc' }), [
    ['via', { url: 'http://127.0.0.1:4321/mcp', headers: { Authorization: 'Bearer abc' }, exposure: 'direct' }],
  ])
})

test('without the address or the token, the extension registers nothing', () => {
  assert.deepEqual(registered({}), [])
  assert.deepEqual(registered({ url: 'http://127.0.0.1:4321/mcp' }), [])
  assert.deepEqual(registered({ token: 'abc' }), [])
  assert.deepEqual(registered({ url: '', token: 'abc' }), [])
})

const wrapper = fileURLToPath(new URL('../pi-tools.sh', import.meta.url))
const extension = fileURLToPath(new URL('../pi-peer.ts', import.meta.url))
const onPosix = process.platform === 'win32' ? () => {} : test

const piArgs = (env: Record<string, string>) => {
  const bin = mkdtempSync(join(tmpdir(), 'pi-tools-'))
  writeFileSync(join(bin, 'pi'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  const ran = spawnSync(wrapper, ['--mode', 'rpc'], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH ?? ''}`, ...env } })
  rmSync(bin, { recursive: true, force: true })
  assert.equal(ran.status, 0, ran.stderr)
  return ran.stdout.split('\n').filter(Boolean)
}

onPosix("pi-tools.sh loads the extension and allows via's message and agents tools only when the relay serves them", () => {
  const peer = { VIA_PEER_URL: 'http://127.0.0.1:4321/mcp' }
  assert.deepEqual(piArgs({ VIA_PI_TOOLS: 'read,grep', VIA_PI_NA: '1' }), ['--tools', 'read,grep', '-na', '--mode', 'rpc'])
  assert.deepEqual(piArgs({ VIA_PI_TOOLS: 'read,grep', VIA_PI_NA: '1', ...peer }), [
    '--tools',
    'read,grep,mcp__via__message,mcp__via__agents',
    '-na',
    '-e',
    extension,
    '--mode',
    'rpc',
  ])
  assert.deepEqual(piArgs(peer), ['-e', extension, '--mode', 'rpc'])
  assert.deepEqual(piArgs({ VIA_PI_TOOLS: '+grep', ...peer }), ['--tools', '+grep', '-e', extension, '--mode', 'rpc'])
  assert.deepEqual(piArgs({}), ['--mode', 'rpc'])
})
