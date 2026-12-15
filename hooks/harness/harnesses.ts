import { agy } from './adapters/agy'
import { codex } from './adapters/codex'
import { mcode } from './adapters/mcode'
import { muse } from './adapters/muse'
import { opencode } from './adapters/opencode'
import { pi } from './adapters/pi'

export const HARNESSES = [pi, codex, agy, opencode, muse, mcode] as const
export type HarnessName = (typeof HARNESSES)[number]['name']
