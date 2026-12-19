import type { RelayEnv } from './wire-relay'

export type Host = { readonly dest: string; readonly folder?: string }
export type RelayRequest = { readonly argv: readonly string[]; readonly env?: Readonly<Record<string, string>> }

export const HOST_VALUE = /^[A-Za-z0-9_][A-Za-z0-9_.@-]*(:\S+)?$/

export const hostFrom = (value: string): Host => {
  const at = value.indexOf(':')
  return at < 0 ? { dest: value } : { dest: value.slice(0, at), folder: value.slice(at + 1) }
}

export const quote = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)

export const ssh = (dest: string, command: string): string[] => ['ssh', '-T', '-o', 'BatchMode=yes', '--', dest, command]

const folderWord = (folder: string) => (folder === '~' ? '~' : folder.startsWith('~/') ? `~/${quote(folder.slice(2))}` : quote(folder))

export const sshOpen = (host: Host, argv: readonly string[]): string => {
  const command = argv.map(quote).join(' ')
  return `ssh -t ${quote(host.dest)} ${quote(host.folder ? `cd ${folderWord(host.folder)} && ${command}` : command)}`
}

const DIR = '"$HOME"/.cache/via-relay'
export const RELAY_FILES = ['relay.mjs', 'peer.mjs'] as const

export const placedTest = (hash: string) => `test -f ${DIR}/${hash}/peer.mjs`

const PLACE = [
  'let s="";process.stdin.setEncoding("utf8").on("data",(d)=>{s+=d}).on("end",()=>{',
  'const fs=require("fs"),f=JSON.parse(s),d=require("os").homedir()+"/.cache/via-relay/"+process.argv[1];',
  'fs.mkdirSync(d,{recursive:true});',
  'for(const n of ["relay.mjs","peer.mjs"]){const t=d+"/."+process.pid+"."+n;fs.writeFileSync(t,f[n]);fs.renameSync(t,d+"/"+n)}})',
].join('')

export const placeCommand = (hash: string) => `node -e ${quote(PLACE)} ${hash}`

const DROPPED: readonly string[] = ['RELAY_FILES', 'RELAY_TRACE'] satisfies (keyof RelayEnv)[]

const base64 = (text: string) => btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''))

export const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')

export function onHost(request: RelayRequest, host: Host, hash: string): { argv: string[] } | string {
  const dash = request.argv.indexOf('--')
  if (dash < 0) return 'it is not a relay request'
  const env = Object.fromEntries(Object.entries(request.env ?? {}).filter(([key]) => !DROPPED.includes(key)))
  const spec = { env, ...(host.folder ? { cwd: host.folder } : {}), argv: request.argv.slice(dash + 1) }
  return { argv: ssh(host.dest, `node ${DIR}/${hash}/relay.mjs --spec ${base64(JSON.stringify(spec))}`) }
}
