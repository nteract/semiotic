import type { ReactNode } from "react"
import type { StreamScales } from "./types"
import { resolveXYAxes } from "./resolveXYAxes"
import { getMinMax } from "../charts/shared/minMax"
import { ticksForMode, type AxisExtentMode } from "../charts/shared/axisExtent"
import type { AxisTickFormatter, XYFrameAxisConfig } from "./xyFrameAxisTypes"
import {
  resolveAxisTickCount,
  filterTicksByPixelDistance,
  isTextTickLabel,
  dropRepeatedTickLabels
} from "./axisTickUtils"
import { scaleUtc } from "d3-scale"
import {
  formatCalendarTick,
  isEpochMsDomain,
  isEpochTickFormatter,
  makeDateTickFormatter
} from "./xyDateTicks"
import { numericTickFormatter } from "../charts/shared/numericTickFormatter"
import { isTimeLandmark } from "./hitTestUtils"
import { xScaleExtension } from "./xScaleExtension"
import { horizontalTickLabelLeft, resolveHorizontalTickAnchor, resolveHorizontalTickLabelShift } from "./svgOverlayUtils"
import { numericTickValue } from "../charts/shared/temporalStrings"
import {
  heatmapBandIndex,
  heatmapBandTicks,
  type HeatmapBandTick
} from "./heatmapBandTicks"

export interface AxisTick {
  value: number | Date | string
  pixel: number
  label: ReactNode
  /**
   * Original data key when `value` is only a band-scale cell index.
   * Landmark detection reads this so a date column is not passed as 0, 1, 2.
   */
  dataValue?: string | number | Date
}

/** Key passed to landmark detection. Non-band ticks only have `value`. */
export function axisTickDataValue(tick: AxisTick): string | number | Date {
  return tick.dataValue ?? tick.value
}

export function isAxisLandmark(
  landmarkTicks: XYFrameAxisConfig["landmarkTicks"],
  tick: AxisTick,
  index: number,
  ticks: AxisTick[],
): boolean {
  if (!landmarkTicks) return false
  const value = axisTickDataValue(tick)
  if (typeof landmarkTicks === "function") {
    return landmarkTicks(value, index)
  }
  const previous = index > 0 ? axisTickDataValue(ticks[index - 1]) : undefined
  return isTimeLandmark(value, previous)
}

type AxisScale = {
  (value: number | Date): number
  domain(): (number | Date)[]
  ticks(count?: number): (number | Date)[]
}

function labelWidth(label: ReactNode): number {
  return isTextTickLabel(label)
    ? String(label).length * 6.5
    : 60
}

/**
 * The gap two neighbouring horizontal labels need: the room each reaches
 * toward the other plus 8px, and never under 55px. A centred label reaches
 * half its width; an edge-anchored first label starts at its tick and an
 * edge-anchored last label ends at its tick, so each reaches its whole width.
 */
function collidingTick(
  ticks: AxisTick[],
  axis?: XYFrameAxisConfig,
  bounds?: { min: number; max: number },
  fontSize = 12
): number {
  // Walk left to right even when the scale's range is reversed.
  const last = ticks.length - 1
  const reversed = last > 0 && ticks[0].pixel > ticks[last].pixel
  let previousRight = -Infinity
  let previousPixel = -Infinity
  for (let i = 0; i <= last; i++) {
    const index = reversed ? last - i : i
    const tick = ticks[index]
    const { label, pixel } = tick
    const text = isTextTickLabel(label)
    // React labels live in centered, 60px-wide foreignObjects on both renderers.
    const anchor = resolveHorizontalTickAnchor(text ? axis?.tickAnchor : undefined, i === 0, i === last)
    const size = isAxisLandmark(axis?.landmarkTicks, tick, index, ticks) ? fontSize + 1 : fontSize
    const width = text ? labelWidth(label) * size / 12 : 60
    const shift = text && bounds ? resolveHorizontalTickLabelShift(anchor, pixel, label, size, bounds) : 0
    const left = horizontalTickLabelLeft(anchor, pixel + shift, width)
    if ((axis && pixel - previousPixel < 55) || left - previousRight < 8) {
      // Prefer the final edge over its adjacent interior label.
      if (i === last) return reversed ? 1 : last - 1
      return index
    }
    previousPixel = pixel
    previousRight = left + width
  }
  return -1
}

/** Use actual neighboring gaps: log scales and explicit ticks need not fill the axis. */
export function axisTicksNeedRotation(ticks: AxisTick[]): boolean {
  return collidingTick(ticks) !== -1
}

/** Shared tick selection for live axes, canvas underlays, and static exports. */
export function generateXYTicks(options: {
  scale: AxisScale
  axis?: XYFrameAxisConfig
  size: number
  horizontal?: boolean
  format?: AxisTickFormatter
  axisExtent?: AxisExtentMode
  labelBounds?: { min: number; max: number }
  tickFontSize?: number
}): AxisTick[] {
  const { scale, axis, size, horizontal = false, axisExtent } = options
  const extentMode = axis?.extent ?? axisExtent
  const domain = scale.domain()
  const count = resolveAxisTickCount({ axis, size, orientation: horizontal ? "horizontal" : "vertical", axisExtent })
  const bandTicks = heatmapBandTicks(scale)
  // A zoned x scale spaces ticks by each zone's own width.
  const zoned = horizontal && extentMode !== "exact" ? xScaleExtension(scale) : undefined
  // Zones differ in span, so their ticks differ in precision: place them on
  // the calendar and, unless the caller formats them, label each by its own.
  const autoFormat = !options.format || isEpochTickFormatter(options.format)
  const zonedCalendar = !!zoned &&
    (domain[0] instanceof Date || isEpochMsDomain(domain) || isEpochTickFormatter(options.format))
  // Explicit ticks are data keys. Band scales position cell indices, so map
  // each requested key to its column or row and keep the key for the label.
  const explicitBand = bandTicks && axis?.tickValues
    ? axis.tickValues.flatMap((requested) => {
        const index = heatmapBandIndex(bandTicks, requested)
        return index == null ? [] : [{ requested, index }]
      })
    : null
  const values = explicitBand
    ? explicitBand.map((tick) => tick.requested)
    : bandTicks
      // A zero count is an explicit request for no labels. Every other count
      // still shows the category keys; pixel thinning applies afterwards.
      ? count === 0
        ? []
        : bandTicks.map((tick) => tick.value)
      : (axis?.tickValues ?? (zoned
          ? zoned.ticks(axis?.ticks ?? axis?.tickCount, zonedCalendar)
          : extentMode !== "exact" && isEpochTickFormatter(options.format)
            // Epoch-ms on a linear scale: calendar ticks, numeric positions.
            ? scaleUtc()
                .domain([+domain[0], +domain[domain.length - 1]])
                .ticks(count)
                .map(Number)
            : ticksForMode(scale, count, extentMode)
        )).filter(
          (value): value is number | Date => typeof value !== "string"
        )
  const candidates: AxisTick[] = []
  values.forEach((value, index) => {
    const band = explicitBand?.[index]
    const pixel = scale(band ? band.index : value as number | Date)
    if (!Number.isFinite(pixel)) return
    const tick: AxisTick = { value, pixel, label: null }
    if (bandTicks) tick.dataValue = band?.requested ?? bandTicks[index].label
    candidates.push(tick)
  })
  if (horizontal && axis?.tickValues) {
    // Hand-picked values need not arrive in scale order. Label, deduplicate
    // and thin actual neighbours, retaining the scale's domain direction.
    const direction = scale(domain[0]) > scale(domain[domain.length - 1]) ? -1 : 1
    candidates.sort((a, b) => direction * (a.pixel - b.pixel))
  }
  const tickNumbers = (list: AxisTick[]) => list.map(tick => numericTickValue(axisTickDataValue(tick)))
  const rawValues = tickNumbers(candidates)
  const formatter: AxisTickFormatter =
    axis?.tickFormat ||
    (zonedCalendar && autoFormat ? formatCalendarTick : options.format) ||
    (bandTicks
      ? heatmapBandTickFormatter(bandTicks)
      : domain[0] instanceof Date || values[0] instanceof Date
        ? makeDateTickFormatter([
            +domain[0],
            +domain[domain.length - 1]
          ])
        : numericTickFormatter(rawValues))
  // Preserve the existing value-only vertical formatter contract.
  // Band ticks format the category or date label, not the cell index.
  const labelTicks = (list: AxisTick[], rendered: number[]) => {
    list.forEach((tick, index) => {
      const value = axisTickDataValue(tick)
      tick.label = horizontal ? formatter(value, index, rendered) : formatter(value)
    })
  }
  labelTicks(candidates, rawValues)
  // A cropped band domain can place a key outside the plot. Automatic ticks
  // stay inside it. An explicit tickValues list is left where it was requested.
  const visible = !explicitBand && bandTicks
    ? candidates.filter((tick) => tick.pixel >= 0 && tick.pixel <= size)
    : candidates
  let minPx = 22
  if (horizontal) {
    const width = visible.reduce(
      (max, tick) => Math.max(max, labelWidth(tick.label)),
      0
    )
    minPx = axis?.autoRotate
      ? Math.max(20, Math.min(width + 8, 55))
      : Math.max(55, width + 8)
  }
  // Index-aware user formatters (adaptiveTimeTicks) label a tick against its
  // neighbours, so they relabel whatever survives thinning, against the
  // rendered ticks, before duplicates are dropped and again at the end.
  // Built-in formatters keep their candidate labels.
  const relabel = (list: AxisTick[]) => {
    if (horizontal && (axis?.tickFormat || options.format)) labelTicks(list, tickNumbers(list))
  }
  // Explicit horizontal ticks are the caller's choice: all of them stay when
  // each pair of labels, as drawn, fits by its own widths.
  const explicitAxis = horizontal && axis?.tickValues && !axis.autoRotate ? axis : undefined
  const collision = (list: AxisTick[]) => explicitAxis
    ? collidingTick(list, explicitAxis, options.labelBounds, options.tickFontSize)
    : -1
  const keepsExplicit = explicitAxis && collision(visible) === -1
  let ticks = keepsExplicit ? visible : filterTicksByPixelDistance(visible, minPx)
  if (ticks.length !== candidates.length) relabel(ticks)
  const labeledCount = ticks.length
  ticks = dropRepeatedTickLabels(ticks)
  // Explicit values already lock the endpoints; exact ticks include them.
  if (
    (axis?.includeMin || axis?.includeMax) &&
    !bandTicks &&
    ticks.length > 0 &&
    extentMode !== "exact" &&
    !axis.tickValues
  ) {
    for (const atStart of [true, false]) {
      if (!(atStart ? axis.includeMin : axis.includeMax)) continue
      const value = atStart ? domain[0] : domain[domain.length - 1]
      if (value == null) continue
      const pixel = scale(value)
      const distance = Math.abs(pixel - ticks[atStart ? 0 : ticks.length - 1].pixel)
      if (distance > 1) {
        const label = horizontal ? formatter(value, atStart ? 0 : ticks.length, rawValues) : formatter(value)
        const remove = distance < minPx && ticks.length > 1 ? 1 : 0
        ticks.splice(atStart ? 0 : ticks.length - remove, remove, { value, pixel, label })
      }
    }
  }
  if (ticks.length !== labeledCount || (!axis?.tickValues && (axis?.includeMin || axis?.includeMax))) relabel(ticks)
  // Deduplication and contextual formatting can change the widths and edge
  // anchors of the survivors. Keep the existing two-endpoint policy.
  if (explicitAxis && (!keepsExplicit || ticks.length !== candidates.length)) {
    while (ticks.length > 2) {
      const index = collision(ticks)
      if (index < 0) break
      ticks.splice(index, 1)
      relabel(ticks)
    }
  }
  return ticks
}

/** Primary axis labels and grid positions used by the live and static renderers. */
export function primaryXYTicks(
  scales: StreamScales | null,
  layout: { width: number; height: number },
  config: {
    axes?: XYFrameAxisConfig[]
    axisExtent?: AxisExtentMode
    xFormat?: AxisTickFormatter
    yFormat?: AxisTickFormatter
  },
  labelBounds: { min: number; max: number },
  tickFontSize: number
) {
  const { axes, axisExtent, xFormat, yFormat } = config
  const primary = resolveXYAxes(axes)
  const xTicks = scales ? generateXYTicks({
    scale: scales.x, axis: primary.xAxis, size: layout.width, horizontal: true,
    format: xFormat, axisExtent, labelBounds, tickFontSize
  }) : []
  const yTicks = scales ? generateXYTicks({
    scale: scales.y, axis: primary.yAxis, size: layout.height, format: yFormat, axisExtent
  }) : []
  return { primary, xTicks, yTicks, labelBounds, tickFontSize }
}

function heatmapBandTickFormatter(ticks: HeatmapBandTick[]): AxisTickFormatter {
  // generateXYTicks already passes the key, not the cell index.
  const labels = ticks.map((tick) => tick.label)
  if (labels.length > 0 && labels.every((label) => label instanceof Date)) {
    const format = makeDateTickFormatter(getMinMax(labels, Number))
    return (value) =>
      value instanceof Date || Number.isFinite(value)
        ? format(value)
        : String(value)
  }
  if (labels.every(Number.isFinite)) {
    const format = numericTickFormatter(labels as number[])
    return (value) => format(Number(value))
  }
  return (value) => String(value)
}
