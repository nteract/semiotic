import type { LineChartProps } from "../xy/LineChart"
import type { Datum } from "./datumTypes"
import { detectDateAccessor, coerceDateLikeValue } from "./temporalStrings"
import { forecastYExtent, normalizeLineChartData } from "./lineChartData"
import { filterSparseArray } from "./sparseArray"
import {
  bakeLineAccessors,
  groupForecastRows,
  isPrecomputedMode,
  projectLineForecast,
  tagPrecomputedRows
} from "./lineForecastRows"

export type ForecastExtentOptions<TDatum extends Datum = Datum> = Pick<
  LineChartProps<TDatum>,
  "xAccessor" | "yAccessor" | "forecast" | "lineBy" | "lineDataAccessor"
>

export interface ForecastExtents {
  /** Range of the forecast-augmented rows. Dates are expressed in epoch milliseconds. */
  xExtent: [number, number]
  /** Automatic value extent including the envelope, before a caller override. */
  yExtent: [number, number]
}

/** Compute LineChart's forecast domains synchronously. Returns null without a finite envelope. */
export function forecastExtents<TDatum extends Datum>(
  data: readonly TDatum[],
  {
    xAccessor = "x",
    yAccessor = "y",
    forecast,
    lineBy,
    lineDataAccessor = "coordinates"
  }: ForecastExtentOptions<TDatum> = {}
): ForecastExtents | null {
  if (!forecast) return null
  const { rows, groupAccessor } = normalizeLineChartData(
    filterSparseArray(data),
    lineDataAccessor,
    lineBy
  )
  const baked = bakeLineAccessors(rows, xAccessor, yAccessor)
  const groups = groupAccessor
    ? groupForecastRows(
        baked.rows,
        typeof groupAccessor === "function"
          ? groupAccessor
          : (row) => row[groupAccessor]
      ).values()
    : [baked.rows]
  const extentRows = Array.from(groups).flatMap((group) =>
    isPrecomputedMode(forecast)
      ? tagPrecomputedRows(group, forecast)
      : projectLineForecast(group, baked.xKey, baked.yKey, forecast)?.processedData ?? group
  )
  const yExtent = forecastYExtent(extentRows, baked.yKey, forecast)
  if (!yExtent) return null
  let min = Infinity,
    max = -Infinity
  let dateAxis: boolean | undefined
  for (const row of extentRows) {
    const raw = row[baked.xKey]
    if (raw == null) continue
    dateAxis ??= detectDateAccessor(raw)
    const x = dateAxis ? coerceDateLikeValue(raw) : Number(raw)
    if (Number.isFinite(x)) {
      min = Math.min(min, x)
      max = Math.max(max, x)
    }
  }
  return min <= max ? { xExtent: [min, max], yExtent } : null
}
