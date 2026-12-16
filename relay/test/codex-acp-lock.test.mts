import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { lockedVersion } from '../../hooks/harness/core/lock.ts'

for (const name of ['codex-acp', 'claude-agent-acp'])
  test(`via reads the version the committed ${name} lockfile installs, as npm ci installs it`, () => {
    const lock = readFileSync(new URL(`../${name}/package-lock.json`, import.meta.url), 'utf8')
    const installs = (JSON.parse(lock) as { packages: Record<string, { version?: string }> }).packages[
      `node_modules/@agentclientprotocol/${name}`
    ]?.version
    assert.ok(installs, `the lockfile installs no ${name}`)
    assert.equal(lockedVersion(lock, `@agentclientprotocol/${name}`), installs)
  })
