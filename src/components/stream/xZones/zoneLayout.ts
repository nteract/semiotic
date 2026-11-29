/**
 * How zones share the plot width.
 *
 * Pure geometry: given the declared zones and the visible axis extent, which
 * zones are in view, what share of the width each takes, and where each sits.
 */
import type { ResolvedXZone, XZone } from "../xZoneTypes"

const DEFAULT_MIN_SHARE = 0.15
const DEFAULT_FOCUS_SHARE = 0.6
/** A zone that is not next to the focused one gives up more of its width. */
const FAR_ZONE_WEIGHT = 0.55

/** A zone's visible span, or `null` when it is outside the axis extent. */
export interface ZoneSpan {
  index: number
  zone: XZone
  from: number
  to: number
}

/** Clip each declared zone to the axis extent; zones with no span left are dropped. */
export function visibleZoneSpans(
  zones: readonly XZone[],
  domain: readonly [number, number]
): ZoneSpan[] {
  const [min, max] = domain[0] <= domain[1] ? domain : [domain[1], domain[0]]
  const spans: ZoneSpan[] = []
  let start = min
  zones.forEach((zone, index) => {
    const last = index === zones.length - 1
    const end = last || typeof zone.to !== "number" || !Number.isFinite(zone.to)
      ? max
      : zone.to
    const from = Math.max(start, min)
    const to = Math.min(end, max)
    if (to > from) spans.push({ index, zone, from, to })
    // A zone can only move the cursor forward: an out-of-order `to` is empty.
    if (end > start) start = end
  })
  return spans
}

/**
 * Raise every share to at least its floor, taking the difference from the
 * others in proportion. Floors that cannot all fit are scaled down together.
 */
function applyFloors(shares: number[], floors: number[], total: number): number[] {
  const floorSum = floors.reduce((sum, floor) => sum + floor, 0)
  const scale = floorSum > total && floorSum > 0 ? total / floorSum : 1
  const limits = floors.map((floor) => floor * scale)
  const out = shares.slice()
  const pinned = new Array<boolean>(out.length).fill(false)
  for (let pass = 0; pass < out.length; pass++) {
    let pinnedSum = 0
    let freeSum = 0
    for (let i = 0; i < out.length; i++) {
      if (pinned[i]) pinnedSum += limits[i]
      else freeSum += shares[i]
    }
    const remaining = total - pinnedSum
    let changed = false
    for (let i = 0; i < out.length; i++) {
      if (pinned[i]) {
        out[i] = limits[i]
        continue
      }
      out[i] = freeSum > 0 ? (shares[i] / freeSum) * remaining : remaining / out.length
      if (out[i] < limits[i]) {
        pinned[i] = true
        changed = true
      }
    }
    if (!changed) break
  }
  return out
}

/**
 * The share of the plot width each visible zone takes, in span order, summing
 * to 1. Shares start from `weight` (or the visible span), are floored at
 * `minShare`, and then make room for the first focused zone.
 */
export function zoneShares(spans: readonly ZoneSpan[]): number[] {
  if (spans.length === 0) return []
  const raw = spans.map(({ zone, from, to }) =>
    typeof zone.weight === "number" && zone.weight > 0 ? zone.weight : to - from
  )
  const rawSum = raw.reduce((sum, value) => sum + value, 0) || 1
  const floors = spans.map(({ zone }) =>
    typeof zone.minShare === "number" && zone.minShare >= 0
      ? Math.min(1, zone.minShare)
      : DEFAULT_MIN_SHARE
  )
  const rest = applyFloors(raw.map((value) => value / rawSum), floors, 1)

  const focusAt = spans.findIndex(({ zone }) => zone.focus === true ||
    (typeof zone.focus === "number" && zone.focus > 0))
  if (focusAt < 0 || spans.length === 1) return rest
  const wanted = spans[focusAt].zone.focus
  const focus = Math.max(
    rest[focusAt],
    Math.min(1, wanted === true ? DEFAULT_FOCUS_SHARE : (wanted as number))
  )
  // Neighbours keep more of their width than zones further away.
  const giveWay = rest.map((share, i) =>
    i === focusAt ? 0 : share * (Math.abs(i - focusAt) === 1 ? 1 : FAR_ZONE_WEIGHT)
  )
  const others = applyFloors(
    giveWay.filter((_share, i) => i !== focusAt),
    floors.filter((_floor, i) => i !== focusAt),
    1 - focus
  )
  let next = 0
  return rest.map((_share, i) => (i === focusAt ? focus : others[next++]))
}

/**
 * Place the visible zones along the pixel range. `range` runs in axis
 * direction (it is reversed when time runs right to left); each zone reports
 * its left edge and width whichever way that is.
 */
export function placeZones(
  spans: readonly ZoneSpan[],
  shares: readonly number[],
  range: readonly [number, number]
): { zones: ResolvedXZone[]; stops: number[]; pixels: number[] } {
  const length = range[1] - range[0]
  const zones: ResolvedXZone[] = []
  const stops: number[] = []
  const pixels: number[] = []
  let cumulative = 0
  spans.forEach((span, i) => {
    const start = range[0] + length * cumulative
    cumulative += shares[i]
    // The last edge lands exactly on the range end, whatever the rounding.
    const end = i === spans.length - 1 ? range[1] : range[0] + length * cumulative
    if (i === 0) {
      stops.push(span.from)
      pixels.push(start)
    }
    stops.push(span.to)
    pixels.push(end)
    zones.push({
      index: span.index,
      label: span.zone.label,
      from: span.from,
      to: span.to,
      x: Math.min(start, end),
      width: Math.abs(end - start),
      share: shares[i],
      focused: span.zone.focus === true ||
        (typeof span.zone.focus === "number" && span.zone.focus > 0)
    })
  })
  return { zones, stops, pixels }
}

/**
 * What decides the target shares apart from the axis extent. When this
 * changes (a zone gains focus, a weight changes), the frame eases to the new
 * layout; when only the extent drifts, it follows without easing.
 */
export function zoneSignature(spans: readonly ZoneSpan[]): string {
  return spans
    .map(({ index, zone }) => `${index}:${zone.focus ?? ""}:${zone.weight ?? ""}:${zone.minShare ?? ""}`)
    .join("|")
}
