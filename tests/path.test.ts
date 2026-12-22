import { expect, mock, type TestBody, test } from 'claude-code/testing'

type On = Parameters<TestBody>[1]

function registered(on: On, env: Record<string, string>, files: readonly string[]): string[] {
  mock.env(on, { HOME: '/home/u', ...env })
  on('fs.stat', (_, e) => {
    if (!files.includes(e.path)) throw new Error('ENOENT')
    return { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const names: string[] = []
  on('agent.register', (_, e) => {
    names.push(e.name)
    return { value: { agent: `via:${e.name}` } }
  })
  return names
}

test('a POSIX PATH whose first folder is one letter still finds a harness in a later folder', async ($, on) => {
  const names = registered(on, { PATH: 'a:/opt/bin' }, ['/opt/bin/codex'])
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  expect(names).toContain('codex')
})

test('a POSIX PATH is still split on colons when PATHEXT is set, as a Windows host can pass it through', async ($, on) => {
  const names = registered(on, { PATH: '/usr/local/bin:/opt/bin', PATHEXT: '.COM;.EXE' }, ['/opt/bin/codex'])
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  expect(names).toContain('codex')
})

test('a harness a POSIX PATH folder holds only as codex.exe, as WSL shows a Windows install, is found', async ($, on) => {
  const names = registered(on, { PATH: '/usr/bin:/mnt/c/tools' }, ['/mnt/c/tools/codex.exe'])
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  expect(names).toContain('codex')
})
