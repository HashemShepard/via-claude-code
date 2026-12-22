export type Policy = 'allow' | 'deny' | 'ask'

export type RelayEnv = {
  readonly RELAY_POLICY?: Policy
  readonly RELAY_ACP?: '2'
  readonly RELAY_STEER?: 'steering' | 'prompt'
  readonly RELAY_FILES?: string
  readonly RELAY_SESSION?: string
  readonly RELAY_FORK?: string
  readonly RELAY_FORK_FOLDER?: string
  readonly RELAY_MODEL?: string
  readonly RELAY_AGENT_MODE?: string
  readonly RELAY_CONFIG?: string
  readonly RELAY_OPTIONS?: string
  readonly RELAY_DELETE?: string
  readonly RELAY_QUOTA?: '1' | 'session'
  readonly RELAY_TITLE?: string
  readonly RELAY_TRACE?: string
  readonly RELAY_PEER?: '1'
  readonly RELAY_PEER_CONFIG?: string
  readonly RELAY_DIALOGS?: string
  readonly RELAY_ASYNC_ASKS?: string
  readonly RELAY_SIGN_IN?: string
  readonly RELAY_LOGIN_UNLESS?: string
  readonly RELAY_LOGIN?: string
  readonly RELAY_SESSION_META?: string
}

export type AskOptionRead = 'optionId' | 'name' | 'kind'

export type AskOption = { readonly [F in AskOptionRead]: string }

export type RelayQuestion =
  | { readonly mode: 'form'; readonly message: string; readonly requestedSchema?: unknown; readonly person?: true }
  | { readonly mode: 'url'; readonly message: string; readonly url: string; readonly elicitationId: string }

export type QuotaMeter = {
  readonly meterId: string
  readonly label?: string | null
  readonly usedPercent?: number | null
  readonly used?: number | null
  readonly limit?: number | null
  readonly remaining?: number | null
  readonly unit?: string | null
  readonly window?: string | null
  readonly resetsAt?: string | null
  readonly status?: string | null
}

export type QuotaPool = {
  readonly poolId: string
  readonly label?: string | null
  readonly description?: string | null
  readonly state?: string | null
  readonly meters: readonly QuotaMeter[]
}

export type RelayLine =
  | { readonly relay: 'session'; readonly sessionId: string; readonly cwd: string }
  | { readonly relay: 'session_lost'; readonly message: string }
  | { readonly relay: 'model'; readonly name: string }
  | { readonly relay: 'steered' }
  | { readonly relay: 'interrupted' }
  | {
      readonly relay: 'ask'
      readonly id: string
      readonly title: string
      readonly kind: string
      readonly command?: string
      readonly message?: string
      readonly dialog?: 'confirm' | 'select'
      readonly options: readonly AskOption[]
    }
  | ({ readonly relay: 'question'; readonly id: string } & RelayQuestion)
  | { readonly relay: 'question_closed'; readonly id: string }
  | { readonly relay: 'agent_exit'; readonly code: number | null }
  | { readonly relay: 'forgotten'; readonly sessionId: string; readonly how: 'archived' | 'deleted' | 'gone' }
  | { readonly relay: 'quota'; readonly pools: readonly QuotaPool[] }
  | { readonly relay: 'peer'; readonly id: string; readonly to: string; readonly message: string; readonly session?: string }
  | { readonly relay: 'peers'; readonly id: string; readonly session?: string }
  | { readonly relay: 'error'; readonly message: string }
  | { readonly relay: 'done'; readonly stopReason: string | null }

export type RelayKind = RelayLine['relay']
export type RelayLineOf<K extends RelayKind> = Extract<RelayLine, { readonly relay: K }>

type Fields<T> = T extends unknown ? keyof T : never
export type Heard = {
  [K in RelayKind]: { readonly relay: K } & { readonly [F in Exclude<Fields<RelayLineOf<K>>, 'relay'>]?: unknown }
}[RelayKind]
export type Unchecked<T> = { readonly [F in keyof T]?: unknown }

export type QuestionReply =
  | { readonly action: 'accept'; readonly content: Readonly<Record<string, unknown>> }
  | { readonly action: 'decline' }
  | { readonly action: 'cancel' }

export type PeerReply = { readonly peer: string; readonly ok: boolean; readonly text: string }

export type InboxLine =
  | string
  | { readonly interrupt: string }
  | { readonly stop: true }
  | { readonly answer: string; readonly optionId: string | null }
  | { readonly question: string; readonly answer: QuestionReply }
  | PeerReply
