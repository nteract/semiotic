/** Shared lazy forecast/anomaly processing, keyed to the current input rows. */
"use client"
import { useEffect, useMemo, useState } from "react"
import type { Datum } from "./datumTypes"
import type { Accessor } from "./types"
import type {
  ForecastConfig,
  AnomalyConfig,
  createSegmentLineStyle
} from "./statisticalOverlays"
import { buildSeriesFeaturesLazy, RESOLVED_X_FIELD, RESOLVED_Y_FIELD } from "./statisticalOverlaysLazy"
import { useStableShallow } from "../../stream/useStableShallow"

const EMPTY_ANNOTATIONS: Datum[] = []

export interface SeriesFeaturesOptions {
  /** Sparse-filtered chart data (the HOC's `safeData`). */
  data: Datum[]
  /** x accessor — string or function. */
  xAccessor: Accessor<number | Date | string>
  /** y accessor — string or function. */
  yAccessor: Accessor<number>
  /** Optional forecast configuration. When set, the hook adds
   *  segment-tagged future points to `effectiveData` and appends
   *  envelope/forecast-line annotations. */
  forecast?: ForecastConfig | undefined
  /** Optional anomaly configuration (band + dot overlay). */
  anomaly?: AnomalyConfig | undefined
  /** When the consuming HOC supports grouped series (e.g. LineChart's
   *  `lineBy`), pass the grouping field name so the overlay pipeline
   *  can do group-aware boundary duplication. Required when the same
   *  data array carries multiple metric series interleaved by x. Also scopes
   *  anomaly-only processing when it follows a grouped forecast. */
  groupBy?: Accessor<string> | undefined
}

export interface SeriesFeaturesResult {
  /** Data to forward to the frame. When forecast adds future points,
   *  this is the augmented set; with `anomaly`, each flagged row is a
   *  copy carrying `ANOMALY_FIELD`; otherwise the original `data`. */
  effectiveData: Datum[]
  /** Applies forecast segment styling from the same module that produced the rows. */
  segmentStyle?: typeof createSegmentLineStyle
  /** Annotations the chart should merge into its own annotations
   *  array (envelope, anomaly band, anomaly dots). Empty when
   *  forecast/anomaly are unset or still loading. */
  statisticalAnnotations: Datum[]
  /** True when forecast is active and processedData differs from
   *  the input data. Useful for HOC-side branches (e.g. LineChart's
   *  compound-group accessor). */
  hasForecast: boolean
  /** Resolved string key for the x axis — either the user's string
   *  accessor or a synthetic key written by the bake step. The
   *  forecast/anomaly pipeline reads through this key. */
  xAccessorKey: string
  /** Resolved string key for the y axis (mirror of xAccessorKey). */
  yAccessorKey: string
}

/**
 * Build series feature overlays (forecast + anomaly) for a chart.
 * Returns the effective data + annotations to merge into the
 * chart's stream-frame props. Returns the input data unchanged when
 * neither prop is set.
 *
 * @example
 * ```tsx
 * const { effectiveData, statisticalAnnotations } = useSeriesFeatures({
 *   data: safeData, xAccessor, yAccessor, forecast, anomaly,
 * })
 * const mergedAnnotations = [...(annotations || []), ...statisticalAnnotations]
 * // forward effectiveData + mergedAnnotations to the frame
 * ```
 */
export function useSeriesFeatures(
  options: SeriesFeaturesOptions
): SeriesFeaturesResult {
  const { data, xAccessor, yAccessor, groupBy } = options
  const forecast = useStableShallow(options.forecast)
  const anomaly = useStableShallow(options.anomaly)

  const request = useMemo(
    () => ({ data, xAccessor, yAccessor, forecast, anomaly, groupBy }),
    [data, xAccessor, yAccessor, forecast, anomaly, groupBy]
  )
  const [completed, setCompleted] = useState<{
    request: typeof request
    result: Awaited<ReturnType<typeof buildSeriesFeaturesLazy>>
  } | null>(null)

  useEffect(() => {
    if (!request.forecast && !request.anomaly) {
      setCompleted(null)
      return
    }
    let cancelled = false
    buildSeriesFeaturesLazy(request)
      .then((result) => {
        if (!cancelled) setCompleted({ request, result })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (process.env.NODE_ENV !== "production") {
          console.warn(
            "[Semiotic] Unable to compute statistical overlays:",
            error
          )
        }
        setCompleted(null)
      })
    return () => {
      cancelled = true
    }
  }, [request])

  // Never forward rows or annotations computed for a different request. Equal
  // inline configs retain the same request and therefore the completed overlay.
  const current = completed?.request === request ? completed.result : undefined
  return {
    segmentStyle: current?.segmentStyle,
    effectiveData: current?.processedData ?? data,
    statisticalAnnotations: current?.annotations ?? EMPTY_ANNOTATIONS,
    hasForecast: !!current && !!forecast,
    xAccessorKey: typeof xAccessor === "string" ? xAccessor : RESOLVED_X_FIELD,
    yAccessorKey: typeof yAccessor === "string" ? yAccessor : RESOLVED_Y_FIELD
  }
}
