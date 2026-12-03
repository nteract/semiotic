import { roundedTransitPath, type TransitDiagramPoint as Point } from "./transitDiagramGeometry"

export interface StationRectangle {
  left: number
  right: number
  top: number
  bottom: number
}

/** Parameter interval strictly inside both axis-aligned slabs. Lines on a boundary stay visible. */
function interior(a: Point, b: Point, rect: StationRectangle): [number, number] | undefined {
  let enter = 0
  let exit = 1
  for (const [start, delta, min, max] of [
    [a.x, b.x - a.x, rect.left, rect.right],
    [a.y, b.y - a.y, rect.top, rect.bottom],
  ]) {
    if (delta === 0) {
      if (start <= min || start >= max) return
    } else {
      const first = (min - start) / delta
      const last = (max - start) / delta
      enter = Math.max(enter, Math.min(first, last))
      exit = Math.min(exit, Math.max(first, last))
    }
  }
  if (enter < exit) return [enter, exit]
}

/** Clip the offset lane before serialization so flat and projected views use the same stops. */
export function boundedTransitPath(points: Point[], bounds: StationRectangle[], radius: number): string {
  const runs: Point[][] = []
  let run: Point[] | undefined
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if (a.x === b.x && a.y === b.y) continue
    const cuts = bounds.flatMap(rect => {
      const interval = interior(a, b, rect)
      return interval ? [interval] : []
    }).sort(([x], [y]) => x - y)
    const point = (t: number) => t === 0 ? a : t === 1 ? b : {
      x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y),
    }
    let start = 0
    for (const [enter, exit] of cuts) {
      if (start < enter) {
        if (!run) runs.push(run = [point(start)])
        run.push(point(enter))
      }
      run = undefined
      start = Math.max(start, exit)
    }
    if (start < 1) {
      if (!run) runs.push(run = [point(start)])
      run.push(b)
    }
  }
  return runs.map(run => roundedTransitPath(run, radius, bounds)).join(" ")
}
