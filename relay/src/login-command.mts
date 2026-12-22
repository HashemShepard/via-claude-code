import { once } from 'node:events'
import { stripVTControlCharacters } from 'node:util'
import { spawn } from 'cross-spawn'
import { commandOf, harnessEnv, platform } from './platform.mts'
import type { Shell } from './shell.mts'

const LINK = /https:\/\/\S+(?=\s)/
const CODE = { type: 'object', properties: { code: { type: 'string', title: 'Code' } }, required: ['code'] } as const

const LINK_SAYS = 'Sign in on this page. If it shows a code, copy it for the next question.'
const CODE_SAYS = 'Paste the code the sign-in page shows. If it shows none, wait: the sign-in finishes by itself.'
const DECLINED = 'Sign-in did not complete'
const LINK_MS = 30_000
const CODE_MS = 60_000
const PERSON = { via: { person: true } }

const lastLine = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1) ?? DECLINED

export const runLogin = async (shell: Shell, command: string, sessionId: string): Promise<void> => {
  const [bin = '', ...args] = command.split(' ')
  const child = spawn(commandOf(bin), args, {
    stdio: 'pipe',
    env: harnessEnv({}),
    detached: process.platform !== 'win32',
    windowsHide: true,
  })
  let ended = ''
  const kill = () => {
    if (child.pid !== undefined) platform.killTree(child.pid, child.exitCode !== null)
  }
  const end = (reason: string) => {
    ended ||= reason
    kill()
  }
  let timer: NodeJS.Timeout | undefined
  const limit = (ms: number, reason: string) => {
    clearTimeout(timer)
    timer = setTimeout(end, ms, reason)
  }
  limit(LINK_MS, `\`${command}\` gave no sign-in link`)
  process.once('exit', kill)
  const over = new AbortController()
  let said = ''
  let why = ''
  let asked = false
  child.stdin?.on('error', () => {})
  const ask = async (link: string) => {
    asked = true
    clearTimeout(timer)
    const opened = await shell.elicit({ mode: 'url', sessionId, message: LINK_SAYS, url: link, elicitationId: 'via-login' }, over.signal)
    if (over.signal.aborted) return
    if (opened.action !== 'accept') return end(DECLINED)
    const reply = await shell.elicit({ mode: 'form', sessionId, message: CODE_SAYS, requestedSchema: CODE, _meta: PERSON }, over.signal)
    if (over.signal.aborted) return
    const code = reply.action === 'accept' ? String(reply.content?.code ?? '').trim() : ''
    if (!code) return end(DECLINED)
    child.stdin?.write(`${code}\n`)
    limit(CODE_MS, `\`${command}\` did not finish after the code`)
  }
  const read = (chunk: Buffer) => {
    said += chunk
    const link = asked ? undefined : LINK.exec(stripVTControlCharacters(said))?.[0]
    if (link !== undefined) void ask(link)
  }
  child.stdout?.on('data', read)
  child.stderr?.on('data', (chunk: Buffer) => {
    why += chunk
    read(chunk)
  })
  try {
    const [code] = (await once(child, 'close')) as [number | null]
    if (code === 0 && !ended) return
    throw new Error(ended || lastLine(stripVTControlCharacters(why || said)))
  } finally {
    clearTimeout(timer)
    over.abort()
    process.off('exit', kill)
  }
}
