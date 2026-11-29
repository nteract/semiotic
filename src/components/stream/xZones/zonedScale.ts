/**
 * A piecewise x scale: each zone maps its own span linearly onto its own
 * share of the plot.
 *
 * The frame, brush, hover lookup, and annotations all read an x scale's
 * `domain()` and `range()` as two endpoints, so this is a closure around a
 * multi-stop d3 scale that reports only the ends. Overriding methods on the d3
 * scale itself would not survive `copy()`, which rebuilds from `domain()`.
 */
import { scaleLinear, scaleUtc, type ScaleLinear } from "d3-scale"
import { X_SCALE_EXTENSION, type XScaleExtension } from "../xScaleExtension"
import type { ResolvedXZone } from "../xZoneTypes"
import { renderZoneChrome, type ZoneChromeStyle } from "./zoneChrome"

/** Labels this many px or closer to a zone edge are dropped. */
const EDGE_CLEARANCE = 16
/** Target spacing between ticks inside a zone, in px. */
const TICK_SPACING = 70
/** Ticks asked of a zone when the axis sets no count; the frame's own default. */
const DEFAULT_ZONE_TICKS = 5

const ends = <T,>(values: T[]): [T, T] => [values[0], values[values.length - 1]]

/** Ticks for each zone from its own span and width, so a narrow zone is not crowded. */
function zoneTicks(
  inner: ScaleLinear<number, number>,
  zones: readonly ResolvedXZone[],
  count: number | undefined,
  calendar: boolean
): number[] {
  if (count === 0) return []
  const total = zones.reduce((sum, zone) => sum + zone.width, 0) || 1
  const values: number[] = []
  for (const zone of zones) {
    const most = Math.floor(zone.width / TICK_SPACING)
    if (most < 1) continue
    const placed = (wanted: number): number[] => {
      const ticks: Array<number | Date> = calendar
        ? scaleUtc().domain([zone.from, zone.to]).ticks(wanted)
        : scaleLinear().domain([zone.from, zone.to]).ticks(wanted)
      return ticks.map(Number).filter((value) => {
        const px = inner(value)
        return px >= zone.x + EDGE_CLEARANCE && px <= zone.x + zone.width - EDGE_CLEARANCE
      })
    }
    // A requested count is shared out by width. Without one, the zone is
    // ticked as its own short axis.
    let wanted = Math.min(
      most,
      count === undefined ? DEFAULT_ZONE_TICKS : Math.max(1, Math.round(count * (zone.width / total)))
    )
    // Round steps can miss a short zone altogether: its only candidates sit
    // on its edges. Ask for finer steps until one lands, then thin to fit.
    let ticks = placed(wanted)
    while (ticks.length === 0 && wanted < most * 2 + 1) ticks = placed(++wanted)
    const stride = Math.ceil(ticks.length / most)
    values.push(...(stride > 1 ? ticks.filter((_tick, i) => i % stride === 0) : ticks))
  }
  return values
}

/**
 * Wrap a d3 scale whose domain and range already carry one stop per zone
 * edge. `zones` describes the same layout for the axis and for callers.
 */
export function createZonedScale(
  inner: ScaleLinear<number, number>,
  zones: readonly ResolvedXZone[],
  style: ZoneChromeStyle
): ScaleLinear<number, number> {
  const scale = ((value: number) => inner(value)) as unknown as ScaleLinear<number, number>
  const extension: XScaleExtension = {
    zones,
    ticks: (count, calendar) => zoneTicks(inner, zones, count, calendar),
    chrome: (options) => renderZoneChrome(zones, style, options)
  }
  // Closures, not methods: callers detach `invert` and call it bare.
  const methods = {
    domain: (next?: number[]) => (next === undefined ? ends(inner.domain()) : scale),
    range: (next?: number[]) => {
      if (next === undefined) return ends(inner.range())
      // Keep each zone's share: move the interior stops with the ends.
      const current = inner.range()
      const [from, to] = ends(current)
      const span = to - from || 1
      inner.range(current.map((px) => next[0] + ((px - from) / span) * (next[1] - next[0])))
      return scale
    },
    rangeRound: () => scale,
    invert: (px: number) => inner.invert(px),
    ticks: (count?: number) => inner.ticks(count),
    tickFormat: (count?: number, specifier?: string) => inner.tickFormat(count, specifier),
    nice: () => scale,
    clamp: (next?: boolean) => (next === undefined ? inner.clamp() : (inner.clamp(next), scale)),
    interpolate: () => scale,
    unknown: () => scale,
    copy: () => createZonedScale(inner.copy(), zones, style)
  }
  Object.assign(scale, methods)
  Object.defineProperty(scale, X_SCALE_EXTENSION, { value: extension, enumerable: false })
  return scale
}
