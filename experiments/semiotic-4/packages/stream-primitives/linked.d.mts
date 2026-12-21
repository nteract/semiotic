export interface SourceIdentity { readonly scope: string; readonly id: number | string }
export type LinkedFilter =
  | { readonly min: number; readonly max: number; readonly values?: never }
  | { readonly values: readonly (string | number)[]; readonly min?: never; readonly max?: never }
export type LinkedResolution = "intersect" | "union" | "crossfilter"
export type LinkedClause = Readonly<Record<string, LinkedFilter>>
export interface LinkedState {
  readonly scope: string
  readonly revision: number
  readonly pin: SourceIdentity | null
  readonly hover: SourceIdentity | null
  readonly filters: Readonly<Record<string, LinkedFilter | undefined>>
  readonly clauses: Readonly<Record<string, LinkedClause | undefined>>
  readonly resolution: LinkedResolution
  matches(row: object): boolean
  /** In crossfilter mode only, omit this client's clause. Shared filters still apply. */
  predicateFor(clientId: string): (row: object) => boolean
}
export interface LinkedUpdate {
  pin?: SourceIdentity | null
  hover?: SourceIdentity | null
  filters?: Readonly<Record<string, LinkedFilter | null>>
  /** Replace each named client's complete clause. Null removes just that client. */
  clauses?: Readonly<Record<string, LinkedClause | null>>
  resolution?: LinkedResolution
}
export function createLinkedSelection(scope: string): {
  snapshot(): SourceIdentity | null
  select(identity: SourceIdentity | null): boolean
  subscribe(listener: (selected: SourceIdentity | null) => void): () => void
  state(): LinkedState
  update(patch: LinkedUpdate | LinkedState): boolean
  subscribeState(listener: (state: LinkedState) => void): () => void
}
