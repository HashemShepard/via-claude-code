import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const link = 'https://example.com/oauth?state=x'
process.stdout.write(`Opening browser…\nvisit:\n\u001b]8;;${link}\u0007${link}\u001b]8;;\u0007\nPaste code here if prompted > `)
const store = String(process.env.FAKE_CREDENTIALS)
if (process.env.FAKE_LOGIN === 'browser') {
  writeFileSync(store, 'signed in')
  process.exit(0)
}
createInterface({ input: process.stdin }).once('line', (code) => {
  if (code === 'good') {
    writeFileSync(store, 'signed in')
    process.exit(0)
  }
  console.error("Couldn't log in: That code wasn't accepted.")
  process.exit(1)
})
