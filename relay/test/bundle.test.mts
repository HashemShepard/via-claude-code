import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const built = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')

test('the relay bundle leaves the MCP SDK to relay/peer.mjs, so a run without the peer tool never loads it', () => {
  assert.doesNotMatch(built('relay.mjs'), /mcp-session-id/)
  assert.match(built('peer.mjs'), /mcp-session-id/)
})
