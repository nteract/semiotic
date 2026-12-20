export interface SourceIdentity { readonly scope: string; readonly id: number | string }
export type LinkedFilter =
  | { readonly min: number; readonly max: number; readonly values?: never }
  | { readonly values: readonly (string | number)[]; readonly min?: never; readonly max?: never }
export interface LinkedState {
  readonly scope: string
  readonly revision: number
  readonly pin: SourceIdentity | null
  readonly hover: SourceIdentity | null
  readonly filters: Readonly<Record<string, LinkedFilter | undefined>>
  matches(row: object): boolean
}
export interface LinkedUpdate {
  pin?: SourceIdentity | null
  hover?: SourceIdentity | null
  filters?: Readonly<Record<string, LinkedFilter | null>>
}
export function createLinkedSelection(scope: string): {
  snapshot(): SourceIdentity | null
  select(identity: SourceIdentity | null): boolean
  subscribe(listener: (selected: SourceIdentity | null) => void): () => void
  state(): LinkedState
  update(patch: LinkedUpdate | LinkedState): boolean
  subscribeState(listener: (state: LinkedState) => void): () => void
}
