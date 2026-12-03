import type { EngineSource } from "./transaction.mjs"
export interface RetentionSnapshot { revision: number; capacity: number; ids: number[]; selected: number | null }
export function createRetention(capacity: number, options?: { source?: EngineSource }): Promise<{
  append(id: number, expectedRevision?: number): number
  select(id: number | null, expectedRevision?: number): number
  resize(capacity: number, expectedRevision?: number): number
  snapshot(): RetentionSnapshot
  dispose(): void
}>
