import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

type Bundled = { readonly name: string; readonly version: string; readonly folder: string }

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const BUNDLES = ['relay', 'peer']
const MODULES = 'node_modules/'
const LICENCE_FILE = /^(licen[cs]e|copying)(\.[a-z]+)?$/i

const bundledFiles = async (bundle: string) => {
  const { metafile } = await build({
    absWorkingDir: ROOT,
    entryPoints: [`relay/src/${bundle}.mts`],
    outfile: `relay/${bundle}.mjs`,
    bundle: true,
    minify: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    legalComments: 'inline',
    metafile: true,
    write: false,
  })
  return Object.values(metafile.outputs).flatMap((output) =>
    Object.entries(output.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([path]) => path),
  )
}

const packageFolder = (path: string) => {
  const at = path.lastIndexOf(MODULES)
  if (at === -1) return undefined
  const [first = '', second = ''] = path.slice(at + MODULES.length).split('/')
  return join(ROOT, path.slice(0, at + MODULES.length), first.startsWith('@') ? `${first}/${second}` : first)
}

const bundledPackage = (folder: string): Bundled => {
  const { name, version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { name: string; version: string }
  return { name, version, folder }
}

const licenceText = ({ folder }: Bundled) => {
  const [file] = readdirSync(folder)
    .filter((entry) => LICENCE_FILE.test(entry))
    .sort()
  return file === undefined ? undefined : readFileSync(join(folder, file), 'utf8').trim()
}

const files = (await Promise.all(BUNDLES.map(bundledFiles))).flat()
const folders = [...new Set(files.map(packageFolder).filter((folder) => folder !== undefined))]
const packages = [...new Map(folders.map(bundledPackage).map((bundled) => [`${bundled.name} ${bundled.version}`, bundled])).entries()].sort(
  ([left], [right]) => (left < right ? -1 : 1),
)
const sections = packages.map(([title, bundled]) => ({ title, text: licenceText(bundled) }))
const unlicensed = sections.filter((section) => section.text === undefined)
if (unlicensed.length > 0) {
  console.error(`no LICENSE, LICENCE or COPYING file in: ${unlicensed.map((section) => section.title).join(', ')}`)
  process.exit(1)
}
const covered = BUNDLES.map((bundle) => `relay/${bundle}.mjs`).join(' and ')
writeFileSync(
  join(ROOT, 'relay/THIRD_PARTY_LICENSES'),
  `${[`Built by pnpm build:relay from what ${covered} bundle; do not edit.`, `${covered} bundle these packages.`, ...sections.map((section) => `== ${section.title}\n\n${section.text}`)].join('\n\n')}\n`,
)
