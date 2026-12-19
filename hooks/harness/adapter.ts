import type { ProcessSpawnRequest } from 'claude-code'

export type { Ask, Mode, Norm, Question } from './core/norm'

import type { Mode, Norm } from './core/norm'
import type { QuotaPool } from './core/wire-relay'

export type Choice = {
  model?: string
  tools?: string
  thinking?: string
  config?: Readonly<Record<string, string>>
}

export type Adapter = {
  readonly name: string
  readonly bin: string
  readonly about: string
  readonly catalogue: {
    readonly argv: readonly string[]
    ids(stdout: string): string[]
    readonly preferred?: { readonly file: string; pick(text: string): string | undefined }
  }
  readonly readOnly: 'enforced' | 'none'
  readonly plan?: 'native'
  readonly tools?: readonly string[]
  readonly toolList?: string
  readonly thinking: readonly string[] | 'offered'
  readonly options?: true
  readonly steer: boolean
  readonly defaultModel: boolean
  readonly models?: string
  readonly unsafeReadOnly?: { readonly folder: string; readonly harmless: readonly string[]; readonly why: string; readonly own?: boolean }
  readonly readOnlyGuard?: {
    readonly argv: readonly string[]
    env(stdout: string): Record<string, string> | undefined
    readonly why: string
  }
  readonly relay?: {
    readonly install?: { readonly package: string; readonly folder: string; readonly entry: string; readonly latest?: string }
  }
  readonly reopen?: {
    argv(session: string): readonly string[]
    readonly midRun: boolean
    readonly note?: string
    readonly service?: { readonly argv: readonly string[]; running(stdout: string): boolean; readonly why: string }
  }
  readonly forget?: {
    request(config: { root: string; session: string; installed?: string }): { argv: readonly string[]; env: Record<string, string> }
    readonly note?: string
  }
  readonly usage?: {
    request(config: { root: string; installed?: string }): { argv: readonly string[]; env: Record<string, string> }
    pools(stdout: string): readonly QuotaPool[] | undefined
  }
  start(config: {
    choice: Choice
    prompt: string
    session?: string
    agentId: string
    root: string
    steering?: boolean
    files?: string
    guard?: Readonly<Record<string, string>>
    mode: Mode
    installed?: string
    models?: readonly string[]
    peer?: boolean
  }): ProcessSpawnRequest
  events(session: string | undefined): (line: string) => Norm[]
}

export type PromptAdapter = Pick<Adapter, 'name' | 'readOnly' | 'thinking' | 'tools' | 'toolList' | 'options'>
export type HelpAdapter = PromptAdapter & Pick<Adapter, 'bin' | 'about' | 'plan' | 'steer' | 'defaultModel' | 'models'>
