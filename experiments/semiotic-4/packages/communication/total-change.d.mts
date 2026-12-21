/** Structural subset of prepareV3Bars(...).trace. Only single-series sums are comparable. */
export interface TotalTrace {
  revision: number
  unit: string
  aggregate: string
  inputs: readonly (TotalInput & { sourceId: string; markId?: string })[]
  groups: readonly { markId: string; category: string; value: number; sourceIds: readonly string[] }[]
}

interface TotalInput {
  category: string
  value: number | null
  omission?: "filtered" | "missingValue"
}

export interface TotalChangeRequest {
  before: TotalTrace
  after: TotalTrace
  left: string
  right: string
}

interface TotalReading {
  revision: number
  left: number | null
  right: number | null
  /** Left total minus right total. Null when either is missing. */
  margin: number | null
  leader: string | null
}

interface TotalPair {
  left: string
  right: string
  unit: string
  before: TotalReading
  after: TotalReading
}

export type TotalChange = TotalPair & (
  | { status: "unavailable"; reason: "missing-category" }
  | {
      status: "answered"
      /** After margin minus before margin. Positive favors the left category. */
      shift: number
      /** Difference between the observed shift and the sum of record shifts. */
      residual: number
      changes: Array<{
        sourceId: string
        before: TotalInput | null
        after: TotalInput | null
        leftDelta: number
        rightDelta: number
        shift: number
      }>
    }
)

export function explainTotalChange(request: TotalChangeRequest): TotalChange
