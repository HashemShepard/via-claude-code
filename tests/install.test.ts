import { expect, test } from 'claude-code/testing'
import { codex } from '../hooks/harness/adapters/codex'
import { relayReady } from '../hooks/harness/install'
import { DATA, ROOT, testWorld } from './helpers'

const PIN = '9.4.2'
const LOCK = JSON.stringify({ packages: { 'node_modules/@agentclientprotocol/codex-acp': { version: PIN } } })
const INSTALL = `${DATA}/acp/codex-acp-${PIN}`
const ENTRY = `${INSTALL}/node_modules/@agentclientprotocol/codex-acp/dist/index.js`
const MARK = `${INSTALL}/installed`

function under(paths: Iterable<string>, root: string) {
  return [...paths].filter((path) => path === root || path.startsWith(`${root}/`))
}

function fake(
  given: {
    hold?: boolean
    npm?: number
    npmStderr?: string
    npmThrows?: string
    afterRemove?: (removed: string, put: (path: string, text: string) => void) => void
  } = {},
) {
  const files = new Map<string, string>()
  const folders = new Map<string, number>()
  const base = Date.now()
  let newest = 0
  const addFolder = (path: string, mtimeMs?: number) => {
    if (path === '' || folders.has(path)) return
    newest += 1
    folders.set(path, mtimeMs ?? base + newest)
    addFolder(path.slice(0, path.lastIndexOf('/')))
  }
  const putFile = (path: string, text: string) => {
    files.set(path, text)
    addFolder(path.slice(0, path.lastIndexOf('/')))
  }
  const put = (path: string, text: string, mtimeMs?: number) => {
    putFile(path, text)
    if (mtimeMs !== undefined) folders.set(path.slice(0, path.lastIndexOf('/')), mtimeMs)
  }
  const removeTree = (root: string) => {
    for (const path of under(files.keys(), root)) files.delete(path)
    for (const path of under(folders.keys(), root)) folders.delete(path)
  }
  const moveTree = (from: string, to: string) => {
    for (const path of under(files.keys(), from)) {
      const text = files.get(path) as string
      files.delete(path)
      putFile(`${to}${path.slice(from.length)}`, text)
    }
    for (const path of under(folders.keys(), from).reverse()) {
      const mtimeMs = folders.get(path) as number
      folders.delete(path)
      folders.set(`${to}${path.slice(from.length)}`, mtimeMs)
    }
    addFolder(to)
  }

  const installs: { argv: string[]; cwd: string }[] = []
  const renames: { from: string; to: string }[] = []
  const removals: string[][] = []
  let releaseInstalls!: () => void
  const held = given.hold
    ? new Promise<void>((resolve) => {
        releaseInstalls = resolve
      })
    : Promise.resolve()
  let bothInstallingNow!: () => void
  const bothInstalling = given.hold
    ? new Promise<void>((resolve) => {
        bothInstallingNow = resolve
      })
    : Promise.resolve()
  const ran = (exitCode: number, stdout = '', stderr = '') => ({
    exitCode,
    stdout,
    stderr,
    isStdoutTruncated: false,
    isStderrTruncated: false,
  })

  const $ = {
    env: { get: async () => undefined },
    plugin: { root: ROOT },
    fs: {
      write: async (path: string, text: string) => putFile(path, text),
      read: async (path: string) => {
        const heldText = files.get(path)
        if (heldText !== undefined) return heldText
        if (path.endsWith('/relay/codex-acp/package-lock.json')) return LOCK
        if (path.endsWith('/relay/codex-acp/package.json')) return '{ "private": true }\n'
        throw new Error('ENOENT')
      },
      stat: async (path: string) => {
        const text = files.get(path)
        if (text !== undefined) return { kind: 'file' as const, size: text.length, mtimeMs: 0, isLink: false }
        if (folders.has(path)) return { kind: 'dir' as const, size: 0, mtimeMs: folders.get(path) ?? 0, isLink: false, realPath: path }
        throw new Error('ENOENT')
      },
      list: async (path?: string) =>
        [...folders.entries()]
          .filter(([entry]) => entry.slice(0, entry.lastIndexOf('/')) === path)
          .map(([entry, mtimeMs]) => ({
            name: entry.slice(entry.lastIndexOf('/') + 1),
            kind: 'dir' as const,
            size: 0,
            mtimeMs,
            isLink: false,
          })),
    },
    process: {
      hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: DATA }),
      run: async (argv: readonly string[], init?: { cwd?: string }) => {
        const args = [...argv]
        if (args[0] === 'node' && args[1] === '-p') return ran(0, '26.12.1 strip\n')
        if (args[0] === 'npm' && args[1] === 'ci') {
          const cwd = init?.cwd ?? ''
          installs.push({ argv: args, cwd })
          if (installs.length === 2) bothInstallingNow()
          await held
          if (given.npmThrows !== undefined) {
            putFile(`${cwd}/node_modules/@agentclientprotocol/codex-acp/dist/index.js`, 'partial\n')
            throw new Error(given.npmThrows)
          }
          if (given.npm !== undefined && given.npm !== 0) {
            putFile(`${cwd}/node_modules/@agentclientprotocol/codex-acp/dist/index.js`, 'partial\n')
            return ran(given.npm, '', given.npmStderr ?? 'npm boom\n')
          }
          putFile(`${cwd}/node_modules/@agentclientprotocol/codex-acp/dist/index.js`, 'the relay\n')
          return ran(0)
        }
        if (args[0] === 'node' && args[1] === '-e') {
          const script = args[2] ?? ''
          if (script.includes('renameSync')) {
            const from = args[3] ?? ''
            const to = args[4] ?? ''
            renames.push({ from, to })
            if (!folders.has(from) && !files.has(from)) return ran(1, '', `ENOENT: no such file or directory, rename '${from}' -> '${to}'`)
            if (under(files.keys(), to).length > 0) return ran(1, '', `EEXIST: file already exists, rename '${from}' -> '${to}'`)
            removeTree(to)
            moveTree(from, to)
            return ran(0)
          }
          if (script.includes('rmSync')) {
            const targets = args.slice(3)
            removals.push(targets)
            for (const target of targets) removeTree(target)
            for (const target of targets) given.afterRemove?.(target, putFile)
            return ran(0)
          }
          return ran(0)
        }
        return ran(0)
      },
    },
  } as unknown as Parameters<typeof relayReady>[1]

  return { $, bothInstalling, files, folders, installs, put, releaseInstalls: () => releaseInstalls(), removals, renames }
}

test('two sessions installing the same pinned codex-acp at once each stage their own folder, and both end with the shared install', async () => {
  const { $, bothInstalling, files, installs, releaseInstalls, removals, renames } = fake({ hold: true })

  const first = relayReady(testWorld(), $, codex, false)
  const second = relayReady(testWorld(), $, codex, false)
  await bothInstalling
  releaseInstalls()
  const [firstResult, secondResult] = await Promise.all([first, second])

  expect(firstResult).toEqual({ installed: ENTRY })
  expect(secondResult).toEqual({ installed: ENTRY })
  const foldersUsed = installs.map((install) => install.cwd)
  expect(foldersUsed).toHaveLength(2)
  expect(new Set(foldersUsed).size).toBe(2)
  expect(foldersUsed).not.toContain(INSTALL)
  for (const folder of foldersUsed) expect(folder.startsWith(`${INSTALL}.`)).toBe(true)
  expect(renames.map((rename) => rename.to)).toEqual([INSTALL, INSTALL])
  expect(new Set(renames.map((rename) => rename.from))).toEqual(new Set(foldersUsed))
  expect(removals.flat()).toHaveLength(1)
  expect(foldersUsed).toContain(removals.flat()[0])
  expect(files.get(MARK)).toBe('')
  expect(files.has(ENTRY)).toBe(true)
  for (const folder of foldersUsed) expect(under(files.keys(), folder)).toEqual([])
})

test('an unmarked install folder already there is replaced by the staged install, and no staging folder is left', async () => {
  const { $, files, folders, installs, put, removals } = fake()
  put(`${INSTALL}/package.json`, '{ "private": true }\n')
  put(ENTRY, 'half finished\n')

  const result = await relayReady(testWorld(), $, codex, false)

  expect(result).toEqual({ installed: ENTRY })
  expect(files.get(MARK)).toBe('')
  expect(files.get(ENTRY)).toBe('the relay\n')
  expect(removals.flat()).toContain(INSTALL)
  const staged = installs[0]?.cwd ?? ''
  expect(staged.startsWith(`${INSTALL}.staging-`)).toBe(true)
  expect(folders.has(staged)).toBe(false)
  expect(under(files.keys(), staged)).toEqual([])
  expect([...folders.keys()].some((folder) => folder.includes('.staging-'))).toBe(false)
})

test('when another session places a finished install while this one replaces an unmarked folder, this one uses it', async () => {
  let placed = false
  const { $, files, folders, installs, put } = fake({
    afterRemove: (removed, putFile) => {
      if (removed !== INSTALL || placed) return
      placed = true
      putFile(ENTRY, "the other session's relay\n")
      putFile(MARK, '')
    },
  })
  put(ENTRY, 'half finished\n')

  const result = await relayReady(testWorld(), $, codex, false)

  expect(result).toEqual({ installed: ENTRY })
  expect(files.get(ENTRY)).toBe("the other session's relay\n")
  const staged = installs[0]?.cwd ?? ''
  expect(folders.has(staged)).toBe(false)
})

test('npm ci failing removes the staging folder and reports the failure', async () => {
  const { $, files, folders, installs, removals } = fake({ npm: 1, npmStderr: 'npm boom\n' })

  const result = await relayReady(testWorld(), $, codex, false)

  expect(String(result)).toContain('could not install codex-acp-9.4.2 (npm ci): npm boom')
  const staged = installs[0]?.cwd ?? ''
  expect(staged.startsWith(`${INSTALL}.staging-`)).toBe(true)
  expect(removals.flat()).toContain(staged)
  expect(folders.has(staged)).toBe(false)
  expect(under(files.keys(), staged)).toEqual([])
  expect(files.has(MARK)).toBe(false)
})

const OFFLINE = [
  'npm error code ECONNREFUSED',
  'npm error syscall connect',
  'npm error errno ECONNREFUSED',
  'npm error FetchError: request to http://127.0.0.1:9/zod/-/zod-3.25.76.tgz failed, reason: connect ECONNREFUSED 127.0.0.1:9',
  'npm error     at ClientRequest.<anonymous> (/Users/sean/.local/share/mise/installs/node/26.15.1/lib/node_modules/npm/node_modules/minipass-fetch/lib/index.js:130:14)',
  'npm error }',
  'npm error',
  "npm error If you are behind a proxy, please make sure that the 'proxy' config is set properly.  See: 'npm help config'",
  'npm error A complete log of this run can be found in: /home/u/.npm/_logs/2026-12-22T05_03_45_386Z-debug-0.log',
].join('\n')

const DENIED = [
  'npm error code EACCES',
  'npm error syscall mkdir',
  'npm error path /data/acp/node_modules',
  'npm error errno -13',
  "npm error Error: EACCES: permission denied, mkdir '/data/acp/node_modules'",
  'npm error',
  'npm error The operation was rejected by your operating system.',
  'npm error It is likely you do not have the permissions to access this file as the current user',
  'npm error A complete log of this run can be found in: /home/u/.npm/_logs/2026-12-22T05_03_46_089Z-debug-0.log',
].join('\n')

test('an install that fails offline or on permissions says which error npm hit, without the log path', async () => {
  const failed = async (npmStderr: string) => String(await relayReady(testWorld(), fake({ npm: 1, npmStderr }).$, codex, false))
  const said = 'codex could not install codex-acp-9.4.2 (npm ci): '

  expect(await failed(OFFLINE)).toBe(
    `${said}code ECONNREFUSED; FetchError: request to http://127.0.0.1:9/zod/-/zod-3.25.76.tgz failed, reason: connect ECONNREFUSED 127.0.0.1:9; If you are behind a proxy, please make sure that the 'proxy' config is set properly.  See: 'npm help config'`,
  )
  expect(await failed(DENIED)).toBe(
    `${said}code EACCES; path /data/acp/node_modules; Error: EACCES: permission denied, mkdir '/data/acp/node_modules'`,
  )
})

test('npm ci throwing, as a timeout does, removes the staging folder and reports the failure', async () => {
  const { $, files, folders, installs, removals } = fake({ npmThrows: 'npm ci timed out' })

  const result = await relayReady(testWorld(), $, codex, false)

  expect(String(result)).toContain('npm ci timed out')
  const staged = installs[0]?.cwd ?? ''
  expect(staged.startsWith(`${INSTALL}.staging-`)).toBe(true)
  expect(removals.flat()).toContain(staged)
  expect(folders.has(staged)).toBe(false)
  expect(under(files.keys(), staged)).toEqual([])
  expect(files.has(MARK)).toBe(false)
})

test('prune removes a staging folder more than an hour old and keeps a fresh one', async () => {
  const oldStaging = `${INSTALL}.staging-oldone`
  const freshStaging = `${INSTALL}.staging-fresh1`
  const { $, files, folders, put } = fake()
  put(`${oldStaging}/package.json`, '{ "private": true }\n', Date.now() - 7_200_000)
  put(`${freshStaging}/package.json`, '{ "private": true }\n', Date.now())

  const result = await relayReady(testWorld(), $, codex, false)

  expect(result).toEqual({ installed: ENTRY })
  for (let tick = 0; tick < 100 && folders.has(oldStaging); tick++) await Promise.resolve()
  expect(folders.has(oldStaging)).toBe(false)
  expect(under(files.keys(), oldStaging)).toEqual([])
  expect(folders.has(freshStaging)).toBe(true)
  expect(files.has(`${freshStaging}/package.json`)).toBe(true)
  expect(files.get(MARK)).toBe('')
})
