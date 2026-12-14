import type { Datum } from "../charts/shared/datumTypes"
import { coerceDateLikeValue, detectDateAccessor } from "../charts/shared/temporalStrings"
import { resolveRawAccessor, type CoercibleNumber } from "./accessorUtils"
import type { PipelineConfig } from "./pipelineConfig"

/** Keep mode, accessor precedence and diagnostics aligned across store updates and ribbons. */
export function xyAccessors(config: Pick<PipelineConfig,
  "chartType" | "runtimeMode" | "timeAccessor" | "xAccessor" | "valueAccessor" | "yAccessor"
>) {
  const streaming = config.runtimeMode === "streaming" || ["bar", "swarm", "waterfall"].includes(config.chartType)
  return {
    streaming,
    x: (streaming && config.timeAccessor) || config.xAccessor,
    y: (streaming && config.valueAccessor) || config.yAccessor,
  }
}

export interface ResolvedXYXAccessor {
  getX: (d: Datum) => number
  xIsDate: boolean
  xTypeDetected: boolean
  unparseableStringSample?: string
}

/**
 * Resolve an XY frame's x/time accessor against sample rows, detecting whether
 * values are numeric or date-like and capturing the first non-numeric string
 * sample when every inspected row fails numeric/date parsing.
 */
export function resolveXYXAccessor(
  rows: Iterable<Datum>,
  accessor: string | ((d: Datum) => CoercibleNumber) | undefined,
  fallback: string,
): ResolvedXYXAccessor {
  const getRawX = resolveRawAccessor<Datum, unknown>(accessor, fallback)
  let xIsDate = false
  let xTypeDetected = false
  let unparseableStringSample: string | undefined
  for (const row of rows) {
    const raw = getRawX(row)
    const date = detectDateAccessor(raw)
    if (date !== undefined) {
      xIsDate = date
      xTypeDetected = true
      unparseableStringSample = undefined
      break
    }
    if (unparseableStringSample === undefined && typeof raw === "string" && raw.trim() !== "") {
      unparseableStringSample = raw
    }
  }
  const getX = xIsDate
    ? (d: Datum) => coerceDateLikeValue(getRawX(d))
    : (d: Datum) => +(getRawX(d) as number)
  return { getX, xIsDate, xTypeDetected, unparseableStringSample }
}

/** Dev-only warning for continuous axes. Custom layouts choose their own positions. */
export function warnNonNumericXValue(
  config: PipelineConfig,
  sample: string,
): void {
  if (process.env.NODE_ENV === "production") return
  const { chartType } = config
  if (config.customLayout || chartType === "custom" || chartType === "heatmap") return
  const { streaming, x } = xyAccessors(config)
  const prop = streaming && (config.timeAccessor || !config.xAccessor) ? "timeAccessor" : "xAccessor"
  const key = typeof x === "string" ? ' "' + x + '"' : ""
  console.warn(
    `[semiotic] StreamXYFrame (${chartType}): ${prop}${key} cannot position "${sample}" on a continuous axis. ` +
      "Use numbers, Dates or ISO dates with xFormat, or BarChart / BumpChart for categories.",
  )
}
