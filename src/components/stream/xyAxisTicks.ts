import type { ReactNode } from "react"
import { ticksForMode, type AxisExtentMode } from "../charts/shared/axisExtent"
import type { AxisTickFormatter, XYFrameAxisConfig } from "./xyFrameAxisTypes"
import {
  resolveAxisTickCount,
  filterTicksByPixelDistance,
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
import { xScaleExtension } from "./xScaleExtension"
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

type AxisScale = {
  (value: number | Date): number
  domain(): (number | Date)[]
  ticks(count?: number): (number | Date)[]
}

function labelWidth(label: ReactNode): number {
  return typeof label === "string" || typeof label === "number"
    ? String(label).length * 6.5
    : 60
}

/**
 * The gap two neighbouring horizontal labels need: the room each reaches
 * toward the other plus 8px, and never under 55px. A centred label reaches
 * half its width; an edge-anchored first label starts at its tick and an
 * edge-anchored last label ends at its tick, so each reaches its whole width.
 */
function horizontalLabelGap(
  previous: AxisTick,
  current: AxisTick,
  previousStartsAtTick: boolean,
  currentEndsAtTick: boolean
): number {
  const right = labelWidth(previous.label) * (previousStartsAtTick ? 1 : 0.5)
  const left = labelWidth(current.label) * (currentEndsAtTick ? 1 : 0.5)
  return Math.max(55, right + left + 8)
}

/** Whether every neighbouring pair of horizontal labels clears `horizontalLabelGap`. */
function labelsClear(ticks: AxisTick[], edges: boolean): boolean {
  const last = ticks.length - 1
  for (let i = 1; i <= last; i++) {
    const gap = horizontalLabelGap(ticks[i - 1], ticks[i], edges && i === 1, edges && i === last)
    if (Math.abs(ticks[i].pixel - ticks[i - 1].pixel) < gap) return false
  }
  return true
}

/** Use actual neighboring gaps: log scales and explicit ticks need not fill the axis. */
export function axisTicksNeedRotation(ticks: AxisTick[]): boolean {
  for (let i = 1; i < ticks.length; i++) {
    const previous = ticks[i - 1]
    const current = ticks[i]
    if (
      Math.abs(current.pixel - previous.pixel) <
      (labelWidth(previous.label) + labelWidth(current.label)) / 2 + 8
    )
      return true
  }
  return false
}

/** Shared tick selection for live axes, canvas underlays, and static exports. */
export function generateXYTicks(options: {
  scale: AxisScale
  axis?: XYFrameAxisConfig
  size: number
  horizontal?: boolean
  format?: AxisTickFormatter
  axisExtent?: AxisExtentMode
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
  const labelByValue = !explicitBand && bandTicks
    ? new Map(bandTicks.map((tick) => [tick.value, tick.label]))
    : null
  const displayValue = (value: number | Date | string): string | number | Date =>
    labelByValue?.get(Number(value)) ?? value
  const rawValues = values.map((value) => Number(displayValue(value)))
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
  const format = (value: number | Date | string, index: number) => {
    const shown = displayValue(value)
    return horizontal ? formatter(shown, index, rawValues) : formatter(shown)
  }
  const candidates = values.map((value, index) => {
    // Non-band strings were filtered above. Explicit band keys map to indexes.
    const pixel = scale(explicitBand ? explicitBand[index].index : value as number | Date)
    const tick: AxisTick = {
      value,
      pixel,
      label: format(value, index)
    }
    if (bandTicks) {
      // Positioning stays on the cell index. Landmarks need the data key.
      tick.dataValue = explicitBand
        ? explicitBand[index].requested
        : bandTicks[index].label
    }
    return tick
  })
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
  const relabel =
    horizontal && (axis?.tickFormat || options.format)
      ? (list: AxisTick[]) => {
          const rendered = list.map((tick) => Number(displayValue(tick.value)))
          return list.map((tick, index) => ({
            ...tick,
            label: formatter(displayValue(tick.value), index, rendered)
          }))
        }
      : undefined
  // Explicit horizontal ticks are the caller's choice: all of them stay when
  // each pair of labels, as drawn, fits by its own widths.
  const keepsExplicit =
    horizontal &&
    !axis?.autoRotate &&
    !!axis?.tickValues &&
    labelsClear(relabel ? relabel(visible) : visible, axis.tickAnchor === "edges")
  let ticks = keepsExplicit ? visible : filterTicksByPixelDistance(visible, minPx)
  if (relabel) ticks = relabel(ticks)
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
        const label = format(value, atStart ? 0 : ticks.length)
        const remove = distance < minPx && ticks.length > 1 ? 1 : 0
        ticks.splice(atStart ? 0 : ticks.length - remove, remove, { value, pixel, label })
      }
    }
  }
  return relabel ? relabel(ticks) : ticks
}

function heatmapBandTickFormatter(ticks: HeatmapBandTick[]): AxisTickFormatter {
  // generateXYTicks already passes the key, not the cell index.
  const labels = ticks.map((tick) => tick.label)
  if (labels.length > 0 && labels.every((label) => label instanceof Date)) {
    // A loop, not Math.min(...times): a long date axis exceeds the argument limit.
    let min = Infinity
    let max = -Infinity
    for (let i = 0; i < labels.length; i++) {
      const time = +labels[i]
      if (time < min) min = time
      if (time > max) max = time
    }
    const format = makeDateTickFormatter([min, max])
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
