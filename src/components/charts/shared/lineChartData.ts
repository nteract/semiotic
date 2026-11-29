import type { ForecastConfig } from "./statisticalOverlays"
import type { Accessor, Datum } from "./datumTypes"

const LINE_OBJECT_SERIES_FIELD = "__lineObjectSeries"

/** Unpack coordinate rows before overlays, retaining authored parent metadata. */
export function normalizeLineChartData(
  data: Datum[],
  lineDataAccessor: string,
  lineBy?: Accessor<string>,
) {
  const isLineObjectFormat = data[0]?.[lineDataAccessor] !== undefined
  if (!isLineObjectFormat) return { rows: data, groupAccessor: lineBy, isLineObjectFormat }
  const rows = data.flatMap((line, lineIndex) => {
    const parentGroup = typeof lineBy === "function" ? lineBy(line) : lineBy ? line[lineBy] : undefined
    const group = parentGroup == null ? `line-${lineIndex}` : String(parentGroup)
    const coordinates = Array.isArray(line[lineDataAccessor]) ? line[lineDataAccessor] as Datum[] : []
    return coordinates.map((coordinate) => ({
      ...coordinate,
      [LINE_OBJECT_SERIES_FIELD]: group,
      parentLine: line,
      ...(typeof lineBy === "string" && line[lineBy] !== undefined ? { [lineBy]: line[lineBy] } : {}),
    }))
  })
  return { rows, groupAccessor: LINE_OBJECT_SERIES_FIELD, isLineObjectFormat }
}

export const RESOLVED_X_FIELD = "__semiotic_resolvedX" as const
export const RESOLVED_Y_FIELD = "__semiotic_resolvedY" as const

/** Include forecast envelopes in the default domain in browser and server charts. */
export function forecastYExtent(
  rows: Datum[],
  yAccessor: string | ((d: Datum) => number),
  forecast?: ForecastConfig
): [number, number] | undefined {
  if (!forecast) return undefined
  const readers = [
    yAccessor,
    forecast.upperBounds ?? "__forecastUpper",
    forecast.lowerBounds ?? "__forecastLower"
  ].map((accessor) =>
    typeof accessor === "function" ? accessor : (d: Datum) => d[accessor]
  )
  let hasBounds = false
  let min = Infinity
  let max = -Infinity
  for (const row of rows) {
    const upper = readers[1](row)
    const lower = readers[2](row)
    if (Number.isFinite(upper) || Number.isFinite(lower)) hasBounds = true
    for (const value of [Number(readers[0](row)), upper, lower]) {
      if (Number.isFinite(value)) {
        min = Math.min(min, value)
        max = Math.max(max, value)
      }
    }
  }
  return hasBounds ? [min, max] : undefined
}
