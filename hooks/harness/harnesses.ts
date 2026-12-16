import { agy } from './adapters/agy'
import { claude } from './adapters/claude'
import { codex } from './adapters/codex'
import { mcode } from './adapters/mcode'
import { muse } from './adapters/muse'
import { opencode } from './adapters/opencode'
import { pi } from './adapters/pi'
import { vibe } from './adapters/vibe'

export const HARNESSES = [pi, codex, agy, opencode, muse, mcode, claude, vibe] as const
