import { agy } from './adapters/agy'
import { claude } from './adapters/claude'
import { codex } from './adapters/codex'
import { mcode } from './adapters/mcode'
import { muse } from './adapters/muse'
import { omp } from './adapters/omp'
import { opencode } from './adapters/opencode'
import { perch } from './adapters/perch'
import { pi } from './adapters/pi'
import { vibe } from './adapters/vibe'

export const HARNESSES = [pi, omp, codex, agy, opencode, muse, mcode, claude, vibe, perch] as const
