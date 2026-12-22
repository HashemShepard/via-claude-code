import { NPM_FLAGS, PINNED_FILES } from './lock'
import type { RelayEnv } from './wire-relay'

export type Host = { readonly dest: string; readonly folder?: string }
export type RelayRequest = { readonly argv: readonly string[]; readonly env?: Readonly<Record<string, string>> }

export const HOST_VALUE = /^[A-Za-z0-9_][A-Za-z0-9_.@-]*(:\S+)?$/

export const hostFrom = (value: string): Host => {
  const at = value.indexOf(':')
  return at < 0 ? { dest: value } : { dest: value.slice(0, at), folder: value.slice(at + 1) }
}

export const quote = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)

const LOGIN_PATH = [
  't=$(mktemp)',
  '"$SHELL" -lc "printenv PATH" </dev/null >"$t" 2>/dev/null',
  'p=$(tail -n 1 "$t")',
  'rm -f "$t"',
  'test -n "$p" && PATH=$PATH:$p',
  'export PATH',
].join('; ')

export const inLoginPath = (command: string) => `sh -c ${quote(`${LOGIN_PATH}; ${command}`)}`

export const ssh = (dest: string, command: string): string[] => [
  'ssh',
  '-T',
  '-o',
  'BatchMode=yes',
  '-o',
  'ServerAliveInterval=15',
  '-o',
  'ServerAliveCountMax=3',
  '--',
  dest,
  inLoginPath(command),
]

const folderWord = (folder: string) => (folder === '~' ? '~' : folder.startsWith('~/') ? `~/${quote(folder.slice(2))}` : quote(folder))

export const sshOpen = (host: Host, argv: readonly string[]): string => {
  const command = argv.map(quote).join(' ')
  return `ssh -t ${quote(host.dest)} ${quote(inLoginPath(host.folder ? `cd ${folderWord(host.folder)} && ${command}` : command))}`
}

const CHECKED = 'via-check'

export const checkCommand = (folder: string | undefined, bins: readonly string[]) => {
  const say = (what: string, value: string) => `v=$(${value} 2>/dev/null) && printf '${CHECKED} %s %s\\n' ${what} "$v"`
  const script = [
    'echo',
    say('node', 'node -v'),
    say('npm', 'command -v npm'),
    say('folder', folder === undefined ? 'pwd' : `cd ${folderWord(folder)} && pwd`),
    ...bins.map((bin) => say(quote(bin), `command -v ${quote(bin)}`)),
    say('done', 'echo yes'),
  ]
  return script.join('\n')
}

export const checked = (stdout: string): Map<string, string> =>
  new Map(
    stdout
      .split('\n')
      .map((line) => line.split(' '))
      .filter(([mark, what]) => mark === CHECKED && what !== undefined)
      .map(([, what, ...value]) => [what as string, value.join(' ')]),
  )

const DIR = '"$HOME"/.cache/via-relay'
export const RELAY_FILES = ['relay.mjs', 'peer.mjs', 'pi-tools.sh', 'pi-peer.ts', 'omp-peer.yml'] as const

export const placedTest = (hash: string) => RELAY_FILES.map((name) => `test -f ${DIR}/${hash}/${name}`).join(' && ')

const PLACE = [
  'let s="";process.stdin.setEncoding("utf8").on("data",(d)=>{s+=d}).on("end",()=>{',
  'const fs=require("fs"),f=JSON.parse(s),d=require("os").homedir()+"/.cache/via-relay/"+process.argv[1];',
  'fs.mkdirSync(d,{recursive:true});',
  'for(const n in f){const t=d+"/."+process.pid+"."+n;fs.writeFileSync(t,f[n],{mode:0o755});fs.renameSync(t,d+"/"+n)}})',
].join('')

export const placeCommand = (hash: string) => `node -e ${quote(PLACE)} ${hash}`

const ACP = `${DIR}/acp`
const UNPACK = [
  'let s="";process.stdin.setEncoding("utf8").on("data",(d)=>{s+=d}).on("end",()=>{',
  `const fs=require("fs"),f=JSON.parse(s);for(const n of ${JSON.stringify(PINNED_FILES)})fs.writeFileSync(process.argv[1]+"/"+n,f[n])})`,
].join('')
const MOVE = 'require("fs").renameSync(process.argv[1],process.argv[2])'
const FLAGS = NPM_FLAGS.map(quote).join(' ')

const pinnedScript = (pin: string) =>
  [
    `p=${ACP}/${quote(pin)}`,
    `if test -f "$p"/installed; then cat >/dev/null; printf '%s\\n' "$p"; exit 0; fi`,
    `s=${ACP}/.staging-$$`,
    `mkdir -p "$s" && node -e ${quote(UNPACK)} "$s" && (cd "$s" && npm ci ${FLAGS} </dev/null >&2) || { c=$?; rm -rf "$s"; exit "$c"; }`,
    ': > "$s"/installed',
    `move() { node -e ${quote(MOVE)} "$s" "$p" 2>/dev/null; }`,
    'move || test -f "$p"/installed || { rm -rf "$p"; move; } || test -f "$p"/installed || { rm -rf "$s"; echo "could not move $s to $p" >&2; exit 1; }',
    'rm -rf "$s"',
    `printf '%s\\n' "$p"`,
  ].join('\n')

const latestScript = (name: string) =>
  [
    `d=${ACP}/latest`,
    `mkdir -p "$d" && printf '%s\\n' '{ "private": true }' > "$d"/package.json && cd "$d" && npm install ${FLAGS} ${quote(`${name}@latest`)} </dev/null >&2 || exit "$?"`,
    `printf '%s\\n' "$d"`,
  ].join('\n')

export const installCommand = (pin: string, latest?: string) => (latest === undefined ? pinnedScript(pin) : latestScript(latest))

const DROPPED: readonly string[] = ['RELAY_FILES', 'RELAY_TRACE'] satisfies (keyof RelayEnv)[]

const base64 = (text: string) => btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''))

export const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')

function envOnHost(request: RelayRequest, folder: string): { env: Record<string, string>; files?: Record<string, string> } | string {
  const env: Record<string, string> = {}
  const files: Record<string, string> = {}
  for (const [key, value] of Object.entries(request.env ?? {})) {
    if (DROPPED.includes(key)) continue
    const name = value.startsWith(folder) ? value.slice(folder.length) : undefined
    if (name === undefined) env[key] = value
    else if ((RELAY_FILES as readonly string[]).includes(name)) files[key] = name
    else return `${key} names ${name}, which via does not put there`
  }
  return { env, ...(Object.keys(files).length > 0 ? { files } : {}) }
}

export function onHost(request: RelayRequest, host: Host, hash: string): { argv: string[] } | string {
  const dash = request.argv.indexOf('--')
  const relay = request.argv[dash - 1]
  if (!relay?.endsWith('/relay.mjs')) return 'it is not a relay request'
  const settings = envOnHost(request, relay.slice(0, -'relay.mjs'.length))
  if (typeof settings === 'string') return settings
  const spec = { ...settings, ...(host.folder ? { cwd: host.folder } : {}), argv: request.argv.slice(dash + 1) }
  return { argv: ssh(host.dest, `exec node ${DIR}/${hash}/relay.mjs --spec ${base64(JSON.stringify(spec))}`) }
}
