export const NPM_FLAGS = ['--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund'] as const
export const PINNED_FILES = ['package.json', 'package-lock.json'] as const

export function lockedVersion(lock: string, name: string): string | undefined {
  try {
    const version = (JSON.parse(lock) as { packages?: Record<string, { version?: unknown }> }).packages?.[`node_modules/${name}`]?.version
    return typeof version === 'string' ? version : undefined
  } catch {
    return undefined
  }
}

const NOISE = /^(at|errno|syscall|A complete log of this run) /

export function npmWhy(stderr: string): string {
  const lines = stderr.trim().split('\n')
  const errors = lines
    .filter((line) => line.startsWith('npm error'))
    .map((line) => line.slice('npm error'.length).trim())
    .filter((line) => /[a-z]{2}/i.test(line) && !NOISE.test(line))
  const code = errors.find((line) => line.startsWith('code '))
  const said = code === undefined ? errors.slice(0, 2) : [code, ...errors.filter((line) => line !== code).slice(0, 2)]
  return said.join('; ') || lines.slice(-3).join(' ')
}
