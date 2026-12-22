export type Usage = {
  readonly input: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly output: number
}

export type Norm =
  | { readonly k: 'message' }
  | { readonly k: 'heard' }
  | { readonly k: 'session'; readonly id: string; readonly folder?: string }
  | { readonly k: 'model'; readonly name: string }
  | { readonly k: 'text' | 'thinking' | 'tool'; readonly t: string }
  | { readonly k: 'call'; readonly id: string; readonly kind: string; readonly title: string; readonly path?: string }
  | { readonly k: 'called'; readonly id: string; readonly output: string; readonly failed: boolean }
  | { readonly k: 'plan'; readonly entries: readonly { readonly content: string; readonly status: string }[] }
  | { readonly k: 'usage'; readonly usage: Usage }
  | { readonly k: 'used'; readonly used: Usage }
  | { readonly k: 'steered' }
  | { readonly k: 'error'; readonly message: string }
  | { readonly k: 'unfinished'; readonly why: string }
  | { readonly k: 'lost' }
  | { readonly k: 'notice'; readonly t: string }
  | { readonly k: 'interrupted' }
  | { readonly k: 'ask'; readonly ask: Ask }
  | { readonly k: 'question'; readonly question: Question }
  | { readonly k: 'question-closed'; readonly id: string }
  | {
      readonly k: 'child'
      readonly id: string
      readonly parent: string
      readonly title?: string
      readonly description?: string
      readonly state?: string
      readonly failure?: string
      readonly cancelled?: boolean
    }
  | { readonly k: 'of'; readonly child: string; readonly norm: Norm }
  | { readonly k: 'told'; readonly t: string }
  | { readonly k: 'peer'; readonly id: string; readonly to: string; readonly message: string }
  | { readonly k: 'peers'; readonly id: string; readonly child?: string }

export type Ask = {
  readonly id: string
  readonly title: string
  readonly kind: string
  readonly command?: string
  readonly message?: string
  readonly dialog?: 'confirm' | 'select'
  readonly options: readonly { readonly optionId: string; readonly name: string; readonly kind: string }[]
}

export type Question = { readonly id: string; readonly message: string } & (
  | { readonly mode: 'form'; readonly requestedSchema: Readonly<Record<string, unknown>>; readonly person?: true }
  | { readonly mode: 'url'; readonly url: string; readonly elicitationId: string }
)

export type Mode = 'default' | 'acceptEdits' | 'plan' | 'auto' | 'bypassPermissions' | 'dontAsk'

const STRICTEST_FIRST: readonly Mode[] = ['plan', 'dontAsk', 'default', 'acceptEdits', 'auto', 'bypassPermissions']

export function strictest(modes: readonly string[]): Mode | undefined {
  return STRICTEST_FIRST.find((mode) => modes.includes(mode))
}
