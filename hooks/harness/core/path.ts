const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD'
const FALLBACK_EXTENSIONS = ['.com', '.exe', '.bat', '.cmd']
const WINDOWS_FOLDER = /^(?:[a-zA-Z]:[\\/]|\\\\)/
const HAS_PATH_PREFIX = /^[a-zA-Z]:|[\\/]/
const KNOWN_EXTENSION = /\.(com|exe|bat|cmd)$/i

const windowsExtensions = (pathext: string | undefined): string[] => {
  const parsed = (pathext || DEFAULT_PATHEXT)
    .split(';')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.startsWith('.'))
  return [...new Set(parsed.length > 0 ? parsed : FALLBACK_EXTENSIONS)]
}

const extensionOf = (file: string): string => {
  const slash = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'))
  const base = file.slice(slash + 1)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot).toLowerCase() : ''
}

const windowsNames = (bin: string, extensions: readonly string[]): string[] => {
  const ext = extensionOf(bin)
  const named = ext !== '' && (extensions.includes(ext) || KNOWN_EXTENSION.test(bin)) ? [bin] : []
  return [...named, ...extensions.filter((item) => item !== ext).map((item) => `${bin}${item}`)]
}

const joinDir = (dir: string, name: string): string =>
  dir.endsWith('/') || dir.endsWith('\\') ? `${dir}${name}` : `${dir}${dir.includes('\\') ? '\\' : '/'}${name}`

export function pathCandidates(bin: string, path: string, pathext?: string): string[] {
  const isWindows =
    path.includes(';') || (pathext !== undefined && WINDOWS_FOLDER.test(path.trim().replace(/^"/, ''))) || /^[a-zA-Z]:|\\/.test(bin)
  if (!isWindows) {
    return path
      .split(':')
      .filter(Boolean)
      .flatMap((dir) => [bin, `${bin}.exe`].map((name) => `${dir}/${name}`))
  }
  if (!bin) return []
  const names = windowsNames(bin, windowsExtensions(pathext))
  if (HAS_PATH_PREFIX.test(bin)) return names
  const dirs = path
    .split(';')
    .map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean)
  return dirs.flatMap((dir) => names.map((name) => joinDir(dir, name)))
}
