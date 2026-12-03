export interface SourceIdentity { readonly scope: string; readonly id: number | string }
export function createLinkedSelection(scope: string): {
  snapshot(): SourceIdentity | null
  select(identity: SourceIdentity | null): boolean
  subscribe(listener: (selected: SourceIdentity | null) => void): () => void
}
