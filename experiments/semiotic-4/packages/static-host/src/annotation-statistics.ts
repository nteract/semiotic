import {
  anomalyBand,
  forecastModel,
  isAnomalous,
  linearRegression,
  loess,
  polynomialRegression
} from "./annotation-math.mjs"
import type {
  AnnotationScene,
  AnnotationPoint,
  AnnotationShape,
  StatisticalAnnotation,
  Subject
} from "./annotation-spec.js"

interface Geometry {
  width: number
  height: number
  x: (value: unknown) => number
  y: (value: unknown) => number
  marks: Map<string | number, AnnotationPoint>
}
type Pair = [number, number]
function path(points: AnnotationPoint[], closed = false) {
  return (
    points.map((p, i) => (i === 0 ? "M" : "L") + p.x + "," + p.y).join(" ") +
    (closed ? " Z" : "")
  )
}
function ribbon(
  upper: AnnotationPoint[],
  lower: AnnotationPoint[],
  fill: string,
  fillOpacity: number
): AnnotationShape {
  return {
    kind: "path",
    d: path([...upper, ...lower.slice().reverse()], true),
    fill,
    fillOpacity,
    stroke: "none"
  }
}

export function statisticalSubject(
  a: StatisticalAnnotation,
  scene: AnnotationScene,
  g: Geometry
): Subject | undefined {
  const pairs: Pair[] = []
  const bounded: Array<{ x: number; upper: number; lower: number }> = []
  const values: Array<{ id: string | number; value: number }> = []
  for (const [i, row] of scene.rows.entries()) {
    const value = "y" in row ? row.y : row.value
    const x = "x" in row ? row.x : i
    if (x === null || value === null) continue
    pairs.push([x, value])
    values.push({ id: row.id, value })
    if (
      "upperBounds" in row &&
      typeof row.upperBounds === "number" &&
      typeof row.lowerBounds === "number"
    ) {
      bounded.push({ x, upper: row.upperBounds, lower: row.lowerBounds })
    }
  }
  if (pairs.length < 2) return
  const color = a.color ?? "#5068ac"
  const horizontal = scene.orientation === "horizontal"
  const pixel = (x: number, y: number) => {
    if (scene.chart !== "bar") return { x: g.x(x), y: g.y(y) }
    const center = ((x + 0.5) * (horizontal ? g.height : g.width)) / scene.categories.length
    return horizontal ? { x: g.y(y), y: center } : { x: center, y: g.y(y) }
  }
  let anchor: AnnotationPoint | undefined
  const shapes: AnnotationShape[] = []
  if (a.type === "anomaly-band") {
    const band = anomalyBand(
      values.map((row) => row.value),
      a.threshold ?? 2
    )
    if (!band) return
    const top = g.y(band.upper),
      bottom = g.y(band.lower)
    if (a.showBand !== false)
      shapes.push({
        kind: "rect",
        x: horizontal ? bottom : 0,
        y: horizontal ? 0 : top,
        width: horizontal ? Math.max(0, top - bottom) : g.width,
        height: horizontal ? g.height : Math.max(0, bottom - top),
        fill: a.fill ?? color,
        fillOpacity: a.fillOpacity ?? 0.1,
        stroke: "none"
      })
    for (const row of values) {
      const p = g.marks.get(row.id)
      if (p && isAnomalous(row.value, band))
        shapes.push({
          kind: "circle",
          cx: p.x,
          cy: p.y,
          r: a.anomalyRadius ?? 6,
          fill: a.anomalyColor ?? "#af362a"
        })
    }
    anchor = horizontal ? { x: top, y: 0 } : { x: g.width, y: top }
  } else if (a.type === "envelope") {
    if (bounded.length < 2) return
    bounded.sort((l, r) => l.x - r.x)
    const upper = bounded.map((row) => pixel(row.x, row.upper))
    shapes.push(
      ribbon(
        upper,
        bounded.map((row) => pixel(row.x, row.lower)),
        a.fill ?? color,
        a.fillOpacity ?? 0.15
      )
    )
    anchor = upper.at(-1)
  } else if (a.type === "forecast") {
    if (scene.chart !== "line") return
    pairs.sort((l, r) => l[0] - r[0])
    const count = a.steps ?? 5
    if (!Number.isInteger(count) || count < 1 || count > 256)
      throw new Error("Forecast steps must be an integer from 1 to 256")
    const fit = forecastModel(pairs, a)
    if (!fit) return
    const future = fit.forecast(count)
    if (
      !future.length ||
      future.some((p) => ![p.x, p.y, p.upper, p.lower].every(Number.isFinite))
    )
      return
    const lastX = pairs[pairs.length - 1][0]
    const center = [
      pixel(lastX, fit.predict(lastX)),
      ...future.map((p) => pixel(p.x, p.y))
    ]
    shapes.push(
      ribbon(
        future.map((p) => pixel(p.x, p.upper)),
        future.map((p) => pixel(p.x, p.lower)),
        a.fill ?? color,
        a.fillOpacity ?? 0.15
      ),
      { kind: "path", d: path(center), stroke: a.strokeColor ?? color }
    )
    anchor = center.at(-1)
  } else {
    const samples =
      a.method === "loess"
        ? loess(pairs, a.bandwidth)
        : a.method === "polynomial"
          ? polynomialRegression(pairs, a.order).points
          : linearRegression(pairs).points
    const fitted = samples
      .map(([x, y]) => pixel(x, y))
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    // A constant x gives a zero-length fit. Do not publish a trend that
    // the reader can neither see nor distinguish from one observation.
    if (fitted.length < 2 || fitted.every(p => horizontal ? p.y === fitted[0].y : p.x === fitted[0].x)) return
    shapes.push({ kind: "path", d: path(fitted), polyline: fitted,
      stroke: a.color ?? "#6366f1", strokeWidth: a.strokeWidth ?? 2,
      strokeDasharray: a.strokeDasharray || "6,3" })
    anchor = fitted.at(-1)
  }
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y))
    return
  return {
    anchor: {
      x: Math.max(0, Math.min(g.width, anchor.x)),
      y: Math.max(0, Math.min(g.height, anchor.y))
    },
    shapes
  }
}
