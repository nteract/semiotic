import { resolveHiddenAxisMargins, resolveXYAxisChrome } from "../../legendLayout"
import type { BarStyle } from "../../realtime/types"

const positive = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined

/**
 * `barWidth` and `roundedTop` as the frame's bar style. Shared by the
 * component and the server config so both draw the same bar.
 */
export function histogramBarGeometry(props: {
  barWidth?: unknown
  roundedTop?: unknown
}): Pick<BarStyle, "widthRatio" | "minWidth" | "maxWidth" | "roundedTop"> {
  const out: Pick<BarStyle, "widthRatio" | "minWidth" | "maxWidth" | "roundedTop"> = {}
  const { barWidth } = props
  if (typeof barWidth === "number") {
    const ratio = positive(barWidth)
    if (ratio !== undefined) out.widthRatio = Math.min(1, ratio)
  } else if (barWidth !== null && typeof barWidth === "object") {
    const { ratio, min, max } = barWidth as { ratio?: unknown; min?: unknown; max?: unknown }
    const minWidth = positive(min)
    const maxWidth = positive(max)
    // Pixel limits apply to a bar sized by ratio; alone, they limit a full-width bar.
    out.widthRatio = Math.min(1, positive(ratio) ?? 1)
    if (minWidth !== undefined) out.minWidth = minWidth
    if (maxWidth !== undefined) out.maxWidth = maxWidth
  }
  const rounded = positive(props.roundedTop)
  if (rounded !== undefined) out.roundedTop = rounded
  return out
}

/** Frame props the histogram sets itself; dropped from a caller's `frameProps`. */
const OWNED_FRAME_PROPS = [
  "chartType", "runtimeMode", "data", "size", "timeAccessor", "valueAccessor",
  "categoryAccessor", "binSize", "binBoundaries", "binAlign", "binAggregation", "minBarWidth",
  "xZones", "windowMode", "windowSize"
] as const

/** `frameProps` without the keys the histogram owns. */
export function histogramFrameProps<T extends object>(frameProps: T | undefined): Partial<T> {
  if (!frameProps) return {}
  const out = { ...frameProps } as Record<string, unknown>
  for (const key of OWNED_FRAME_PROPS) delete out[key]
  return out as Partial<T>
}

/**
 * The histogram's axes: `showTimeAxis`/`showValueAxis` defaults, or the
 * explicit `axes`, whose entries win. An orientation the explicit axes leave
 * out still follows its visibility flag, so `axes={[{ orient: "bottom",
 * tickValues }]}` with `showValueAxis={false}` hides the value axis the frame
 * would otherwise draw by default.
 */
export function resolveHistogramAxes(props: {
  axes?: import("../../stream/xyFrameAxisTypes").XYFrameAxisConfig[]
  showTimeAxis?: boolean
  showValueAxis?: boolean
}): import("../../stream/xyFrameAxisTypes").XYFrameAxisConfig[] {
  if (!props.axes) {
    return [
      { orient: "bottom", visible: props.showTimeAxis !== false },
      { orient: "left", visible: props.showValueAxis !== false }
    ]
  }
  const has = (...orients: string[]) => props.axes!.some((axis) => orients.includes(axis.orient))
  const hideTime = props.showTimeAxis === false && !has("bottom", "top")
  const hideValue = props.showValueAxis === false && !has("left", "right")
  if (!hideTime && !hideValue) return props.axes
  return [
    ...props.axes,
    ...(hideTime ? [{ orient: "bottom" as const, visible: false }] : []),
    ...(hideValue ? [{ orient: "left" as const, visible: false }] : [])
  ]
}

export function histogramMarginDefaults(
  defaults: { top: number; right: number; bottom: number; left: number },
  axes: import("../../stream/xyFrameAxisTypes").XYFrameAxisConfig[],
  showAxes: boolean,
  hasTitle = false
) {
  const chrome = resolveXYAxisChrome({ axes, showAxes })
  return {
    ...resolveHiddenAxisMargins(defaults, axes, hasTitle),
    ...(!chrome.hasAxis && { bottom: 0 }),
    ...(!chrome.leftAxis?.hasAxis && { left: 0 })
  }
}
