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
