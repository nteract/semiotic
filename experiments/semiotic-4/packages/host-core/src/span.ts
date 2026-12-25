// Two ends on one axis, kept in order, inside their limits and no narrower
// than a least width. The range control and the brush both move ends this way.

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/**
 * Brings a span inside `lo` and `hi` and keeps it `least` wide. `held` is
 * the end being moved. The other one stays where it is unless there is no room.
 */
export function fit([a, b]: readonly [number, number], lo: number, hi: number, least: number, held?: "start" | "end"): [number, number] {
  if (held === "start") {
    b = clamp(b, lo + least, hi)
    return [clamp(a, lo, b - least), b]
  }
  if (held === "end") {
    a = clamp(a, lo, hi - least)
    return [a, clamp(b, a + least, hi)]
  }
  const width = clamp(b - a, least, hi - lo), from = clamp(a, lo, hi - width)
  return [from, from + width]
}
