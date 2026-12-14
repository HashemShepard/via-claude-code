import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path/posix'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SOURCE = /\.(ts|mts|tsx)$/
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'hooks', 'relay/src', 'mcp', 'types'], {
  cwd: ROOT,
  encoding: 'utf8',
})
  .split('\0')
  .filter((file) => SOURCE.test(file) && !file.includes('/test/') && existsSync(join(ROOT, file)))
const known = new Set(files)

const resolved = (from: string, specifier: string): string | undefined => {
  if (!specifier.startsWith('.')) return undefined
  const base = normalize(join(dirname(from), specifier))
  return [base, `${base}.ts`, `${base}.mts`, `${base}.tsx`, join(base, 'index.ts')].find((candidate) => known.has(candidate))
}

const imports = new Map<string, Set<string>>()
for (const file of files) {
  const parsed = parseSync(file, readFileSync(join(ROOT, file), 'utf8'))
  const specifiers = [
    ...parsed.module.staticImports.map((entry) => entry.moduleRequest.value),
    ...parsed.module.staticExports.flatMap((entry) => entry.entries.flatMap((exported) => exported.moduleRequest?.value ?? [])),
  ]
  imports.set(file, new Set(specifiers.flatMap((specifier) => resolved(file, specifier) ?? [])))
}

const order = new Map<string, number>()
const lowest = new Map<string, number>()
const stack: string[] = []
const onStack = new Set<string>()
const cycles: string[][] = []
const visit = (file: string): void => {
  order.set(file, order.size)
  lowest.set(file, order.get(file) as number)
  stack.push(file)
  onStack.add(file)
  for (const next of imports.get(file) ?? []) {
    if (!order.has(next)) {
      visit(next)
      lowest.set(file, Math.min(lowest.get(file) as number, lowest.get(next) as number))
    } else if (onStack.has(next)) lowest.set(file, Math.min(lowest.get(file) as number, order.get(next) as number))
  }
  if (lowest.get(file) !== order.get(file)) return
  const cycle: string[] = []
  for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
    onStack.delete(member)
    cycle.push(member)
    if (member === file) break
  }
  if (cycle.length > 1) cycles.push(cycle.sort())
}
for (const file of files) if (!order.has(file)) visit(file)

if (cycles.length > 0) {
  console.error('Import cycles, type-only imports included. Move the shared types into a module that both sides import:')
  for (const cycle of cycles) console.error(`  ${cycle.join(' <-> ')}`)
  process.exit(1)
}
