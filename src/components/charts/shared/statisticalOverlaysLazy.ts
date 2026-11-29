/**
 * Lazy-loaded wrapper for statistical overlays.
 * Only loads the LOESS/forecast logic when forecast or anomaly props are actually used.
 */

export type { ForecastResult } from "./statisticalOverlays"
export type { SegmentType as ForecastSegment } from "./statisticalOverlays"

// Keep field-name imports independent of forecast processing and styling.

/**
 * The row field naming each row's forecast segment (`ForecastSegment`), on
 * every row a `forecast` chart draws. Exported as `FORECAST_SEGMENT_FIELD`.
 */
export const SEGMENT_FIELD = "__forecastSegment" as const

/**
 * Set to `true` on each row the `anomaly` overlay flags as an outlier (a dot);
 * other rows have no such field.
 */
export const ANOMALY_FIELD = "__anomaly" as const

/**
 * Where a function `xAccessor` / `yAccessor`'s value is written on the rows
 * the `forecast` and `anomaly` overlays draw. A computed forecast row carries
 * its x and y only there when the accessors are functions.
 */
export { RESOLVED_X_FIELD, RESOLVED_Y_FIELD } from "./lineChartData"

export async function buildSeriesFeaturesLazy(
  request: import("./useSeriesFeatures").SeriesFeaturesOptions
) {
  const { buildSeriesFeatures } = await import("./statisticalOverlays")
  return buildSeriesFeatures(request)
}
