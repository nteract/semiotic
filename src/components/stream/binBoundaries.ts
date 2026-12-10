/**
 * Explicit histogram bin edges (`binBoundaries`): bins of any width, such as
 * calendar months or d3's nice ticks, in place of one `binSize`.
 */
import type { BinSizeSpec } from "./xZoneTypes"

/**
 * The finite boundaries in ascending order, each once, or `null` when fewer
 * than two remain (no bin between them).
 */
export function resolveBinBoundaries(boundaries: readonly number[] | undefined): number[] | null {
  if (!Array.isArray(boundaries) || boundaries.length < 2) return null
  const edges = [...new Set<number>(boundaries.filter(Number.isFinite))].sort((a, b) => a - b)
  return edges.length >= 2 ? edges : null
}

/** The span the boundaries cover, `[first, last]`, or `null` when they make no bin. */
export function binBoundariesExtent(boundaries: readonly number[] | undefined): [number, number] | null {
  if (!Array.isArray(boundaries)) return null
  let min = Infinity
  let max = -Infinity
  for (const edge of boundaries) {
    if (!Number.isFinite(edge)) continue
    if (edge < min) min = edge
    if (edge > max) max = edge
  }
  return min < max ? [min, max] : null
}

/** A bar chart bins its rows: by `binSize`, or between `binBoundaries`. */
export function hasBins(config: { binSize?: BinSizeSpec; binBoundaries?: readonly number[] }): boolean {
  return !!config.binSize || binBoundariesExtent(config.binBoundaries) != null
}
