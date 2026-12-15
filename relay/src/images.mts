import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import type { ImageBlock } from './shell.mts'

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}
const realOrNone = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}
const IMAGE_ROOTS = [process.cwd(), `/tmp/claude-${process.getuid?.() ?? ''}`].flatMap((root) => realOrNone(root) ?? [])
const MAGIC: Record<string, (bytes: Buffer) => boolean> = {
  'image/png': (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  'image/jpeg': (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/gif': (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
}
export const attached = (text: string): ImageBlock[] => {
  const paths = new Set([...text.matchAll(/(?:^|[\s'"`(<])(\/[^\s'"`<>()]+\.(?:png|jpe?g|gif|webp))\b/gi)].map((m) => m[1] as string))
  const blocks: ImageBlock[] = []
  for (const path of paths) {
    if (blocks.length >= 4) break
    const mimeType = IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? '']
    const real = realOrNone(path)
    if (!mimeType || !real || !IMAGE_ROOTS.some((root) => real.startsWith(`${root}/`))) continue
    const bytes = readThroughOneOpenNoLinkNoPipe(real, 5 * 1024 * 1024)
    if (bytes && MAGIC[mimeType]?.(bytes)) blocks.push({ type: 'image', mimeType, data: bytes.toString('base64') })
  }
  return blocks
}

const OPEN_NO_LINK_NO_PIPE = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW
function readThroughOneOpenNoLinkNoPipe(path: string, maxBytes: number): Buffer | undefined {
  let fd: number | undefined
  try {
    fd = openSync(path, OPEN_NO_LINK_NO_PIPE)
    const stat = fstatSync(fd)
    return stat.isFile() && stat.size <= maxBytes ? readFileSync(fd) : undefined
  } catch {
    return undefined
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}
