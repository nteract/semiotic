import type { Omission } from "./record-trace.mjs"

/** Structural subset of prepareV3Bars(...).trace and of a traceRecords or joinTraces result. Only single-series sums, or sums of sums, are comparable. */
type Identity = string | number
export interface TotalTrace<Id extends Identity = string> {
  revision: number
  unit: string
  aggregate: string
  through?: readonly string[]
  /** A record in several overlapping windows is refused. */
  inputs: readonly (TotalInput<Id> & { sourceId: Id; markId?: Id; markIds?: readonly Id[] })[]
  groups: readonly { markId: Id; category: Id; value: number; sourceIds: readonly Id[] }[]
}

interface TotalInput<Id> {
  /** Null when the record is in no row, such as an observation still held. */
  category: Id | null
  value: number | null
  omission?: Omission
}

export interface TotalChangeRequest<Id extends Identity = string> {
  before: TotalTrace<Id>
  after: TotalTrace<Id>
  left: Id
  right: Id
}

interface TotalReading<Id> {
  revision: number
  left: number | null
  right: number | null
  /** Left total minus right total. Null when either is missing. */
  margin: number | null
  leader: Id | null
}

interface TotalPair<Id> {
  left: Id
  right: Id
  unit: string
  before: TotalReading<Id>
  after: TotalReading<Id>
}

export type TotalChange<Id extends Identity = string> = TotalPair<Id> & (
  | { status: "unavailable"; reason: "missing-category" }
  | {
      status: "answered"
      /** After margin minus before margin. Positive favors the left category. */
      shift: number
      /** Difference between the observed shift and the sum of record shifts. */
      residual: number
      changes: Array<{
        sourceId: Id
        before: TotalInput<Id> | null
        after: TotalInput<Id> | null
        leftDelta: number
        rightDelta: number
        shift: number
      }>
    }
)

export function explainTotalChange<Id extends Identity = string>(request: TotalChangeRequest<Id>): TotalChange<Id>
