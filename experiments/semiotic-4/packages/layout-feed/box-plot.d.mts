import type { BoxSamples } from "./solvers.mjs"

export interface BoxRank {
  value: number
  /** All IDs tied at either contributing rank, in input order. */
  sourceIds: string[]
}

export interface BoxGroup {
  category: string
  count: number
  sourceIds: string[]
  median: BoxRank & { markId: string }
  quartiles: { markId: string; q1: BoxRank; q3: BoxRank }
  whisker: {
    markId: string
    lower: BoxRank & { markId: string }
    upper: BoxRank & { markId: string }
  }
  outliers: { markId: string; sourceId: string; value: number }[]
}

export interface BoxTrace {
  revision: number
  unit: string
  inputs: {
    sourceId: string
    category: string
    value: number | null
    omission?: "filtered" | "missingValue"
  }[]
  groups: BoxGroup[]
}

/** Group signed observations and identify the source rows behind each box reading. */
export function prepareBoxPlot<Row extends object>(options: {
  data: readonly Row[]
  /** Globally unique string field. Defaults to "id". */
  idField?: keyof Row & string
  categoryField: keyof Row & string
  valueField: keyof Row & string
  /** The caller's source revision, independent of the chart's update counter. */
  revision: number
  unit: string
  /** Omit for all observations. An empty array includes none. */
  includeIds?: readonly string[]
  /** Reserve room for outliers at both ends. Must be less than half the available value span. */
  inset?: number
}): { data: BoxSamples; trace: BoxTrace }
