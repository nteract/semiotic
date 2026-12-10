/** Geometry shared by the clipped parts of a settled series. Animated paths detach before writing. */
export interface SharedSeriesPaths {
  strokeD?: string
  areaD?: string
  strokePath?: Path2D
  areaPath?: Path2D
  /** Pixel baseline of a line’s closed fill path. */
  fillBaseline?: number
}

type Points = [number, number][]
let shared: WeakMap<Points, SharedSeriesPaths> | undefined

/** Also invalidates the cached paths after a proportional resize. */
export function shareSeriesPaths(points: Points): void {
  shared ??= new WeakMap()
  shared.set(points, {})
}

export function sharedSeriesPaths(points: Points): SharedSeriesPaths | undefined {
  return shared?.get(points)
}

/** Fold the points so a large series stays below the JS argument limit. */
export function seriesXExtent(points: Points): [number, number] {
  let min = Infinity
  let max = -Infinity
  for (const [x] of points) {
    if (x < min) min = x
    if (x > max) max = x
  }
  return [min, max]
}
