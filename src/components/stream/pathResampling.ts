type Point = [number, number]
type Path = Point[]
export type ObservationPath = Path & { observations?: Path }

/**
 * Merge both knot sequences. Use screen x when the two runs move in the
 * same direction, and normalized distance for folds, steps or vertical runs.
 * Keeping every original knot avoids cutting off corners during resampling.
 */
export function alignSeriesPaths(
  previous: Path[], next: Path[]
): [Path[], Path[]] {
  const runs = [previous, next]
  const direction = Math.sign(previous[0][previous[0].length - 1][0] - previous[0][0][0])
  const byX = direction !== 0 && runs.every(([path]) =>
    path.every(([x], i) => !i || (x - path[i - 1][0]) * direction > 0)
  )
  const knots = runs.map(paths => {
    const [path] = paths
    if (byX) return path.map(([x]) => x * direction)
    let total = 0
    const distances = path.map((_, i) => {
      if (i) for (const side of paths) {
        total += Math.hypot(side[i][0] - side[i - 1][0], side[i][1] - side[i - 1][1])
      }
      return total
    })
    return distances.map((d, i) => total ? d / total : i / Math.max(1, path.length - 1))
  })
  const domain = [...new Set(knots.flat())].sort((a, b) => a - b)
  function expand(paths: Path[], keys: number[]) {
    let i = 0
    const out = paths.map(() => [] as Path)
    for (const k of domain) {
      while (i + 1 < keys.length && keys[i + 1] <= k) i++
      const j = Math.min(i + 1, keys.length - 1)
      const t = k <= keys[i] || j === i ? 0 : (k - keys[i]) / (keys[j] - keys[i])
      paths.forEach((path, side) => {
        const [x, y] = path[i]
        out[side].push([x + (path[j][0] - x) * t, y + (path[j][1] - y) * t])
      })
    }
    return out
  }
  return [expand(runs[0], knots[0]), expand(runs[1], knots[1])]
}
