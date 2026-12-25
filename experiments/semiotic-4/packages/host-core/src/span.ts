// Two ends on one axis, kept in order, inside their limits and no narrower
// than a least width. The range control and the brush both move ends this way.

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Opposite finite endpoints can span more than Number.MAX_VALUE. */
export function spanStep(lo: number, hi: number, count: number) {
  return Number.isFinite(hi - lo) ? (hi - lo) / count : hi / count - lo / count
}

export function spanValue(lo: number, hi: number, fraction: number) {
  if (fraction === 0) return lo
  if (fraction === 1) return hi
  return Number.isFinite(hi - lo) ? lo + fraction * (hi - lo) : (1 - fraction) * lo + fraction * hi
}

export function spanFraction(value: number, low: number, high: number) {
  const offset = value - low, width = high - low
  return Number.isFinite(offset) && Number.isFinite(width)
    ? offset / width
    : (value / 2 - low / 2) / (high / 2 - low / 2)
}

/**
 * Brings a span inside `lo` and `hi` and keeps it `least` wide. `held` is
 * the end being moved. The other one stays where it is unless there is no room.
 */
export function fit([a, b]: readonly [number, number], lo: number, hi: number, least: number, held?: "start" | "end"): [number, number] {
  if (a >= lo && b <= hi && b - a >= least) return [a, b]
  if (least >= hi - lo) return [lo, hi]
  if (held === "start") {
    b = clamp(b, lo + least, hi)
    return [clamp(a, lo, Math.max(lo, b - least)), b]
  }
  if (held === "end") {
    a = clamp(a, lo, Math.max(lo, hi - least))
    return [a, clamp(b, a + least, hi)]
  }
  if (b - a === Infinity) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return [lo, hi]
    const [start, end] = fit([a / 2, b / 2], lo / 2, hi / 2, least / 2)
    return [start * 2, end * 2]
  }
  const width = Math.max(b - a, least)
  // Subtracting a rounded full width from hi can put the start below lo,
  // even at -Infinity when lo is -Number.MAX_VALUE.
  if (width >= hi - lo) return [lo, hi]
  const from = clamp(a, lo, Math.max(lo, hi - width))
  return [from, Math.min(hi, from + width)]
}

type Span = [number, number]
type Limits = { lo: number; hi: number; least: number }
type Part = "start" | "end" | "range"

/** The last position of the whole-span slider, including its accessible maximum. */
export function lastStart([a, b]: Span, hi: number) {
  return Math.max(a, Number.isFinite(b - a) ? hi - (b - a) : a + (hi - b))
}

/**
 * A brush and the overview range have the same pointer and key commands.
 * Leave space for the width, the pointer delta and two resize steps before
 * doing arithmetic. Scale by a power of two only on extreme domains. The
 * snap grid and the returned positions always use the original units.
 */
export function spanMotion(track: Limits, span: Span, near: (value: number) => number) {
  const unit = Math.max(-track.lo, track.hi) > Number.MAX_VALUE / 8 ? 8 : 1
  const lo = track.lo / unit, hi = track.hi / unit, least = track.least / unit
  const a = span[0] / unit, b = span[1] / unit, width = b - a
  function place(left: number, right: number, held?: "start" | "end"): Span {
    const [start, end] = fit([left, right], lo, hi, least, held)
    return [start * unit, end * unit]
  }
  function snap(at: number) {
    if (at < lo || at > hi) return clamp(at, lo, hi)
    const rounded = near(at * unit)
    return Number.isFinite(rounded) ? rounded / unit : at
  }
  function shift(part: Part, by: number) {
    if (part === "start") return place(snap(a + by), b, part)
    if (part === "end") return place(a, snap(b + by), part)
    const left = snap(a + by)
    return place(left, left + width)
  }
  return {
    move(part: Part, value: number, anchor: number) {
      return shift(part, value / unit - anchor / unit)
    },
    center(value: number) {
      const left = snap(value / unit - width / 2)
      return place(left, left + width)
    },
    key(part: Part, event: KeyboardEvent, small: number, large: number): Span | undefined {
      const { key } = event
      const way = ({ ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1 } as Record<string, number>)[key]
      if (typeof way === "number") return shift(part, way * (event.shiftKey || key.startsWith("Page") ? large : small) / unit)
      if (key === "Home") return part === "start" ? place(lo, b) : part === "end" ? place(a, a, "end") : place(lo, lo + width)
      if (key === "End") return part === "start" ? place(b, b, "start") : part === "end" ? place(a, hi) : [lastStart(span, track.hi), track.hi]
      if (part !== "range") return
      const direction = key === "+" || key === "=" ? -1 : key === "-" || key === "_" ? 1 : 0
      if (!direction) return
      const size = clamp(width + direction * (small / unit) * 2, least, hi - lo)
      const left = snap(a / 2 + b / 2 - size / 2)
      return place(left, left + size)
    }
  }
}
