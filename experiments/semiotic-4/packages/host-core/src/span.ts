// Two ends on one axis, kept in order, inside their limits and no narrower
// than a least width. The range control and the brush both move ends this way.

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Opposite finite endpoints can span more than Number.MAX_VALUE. */
export function spanStep(lo: number, hi: number, count: number) {
  return Number.isFinite(hi - lo) ? (hi - lo) / count : hi / count - lo / count
}

export function spanValue(lo: number, hi: number, fraction: number) {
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
    return [clamp(a, lo, b - least), b]
  }
  if (held === "end") {
    a = clamp(a, lo, hi - least)
    return [a, clamp(b, a + least, hi)]
  }
  if (b - a === Infinity) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return [lo, hi]
    const [start, end] = fit([a / 2, b / 2], lo / 2, hi / 2, least / 2)
    return [start * 2, end * 2]
  }
  const width = clamp(b - a, least, hi - lo), from = clamp(a, lo, hi - width)
  return [from, Math.min(hi, from + width)]
}
