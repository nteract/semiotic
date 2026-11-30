import { u32 } from "./retention.mts"

type Axis = "x" | "y"
type Domain = [number, number]

export interface ScatterPlot {
  readonly width: number
  readonly height: number
}

export interface ScatterInputRow {
  readonly id: number
  readonly x?: unknown
  readonly y?: unknown
}

export interface ScatterSemanticRow {
  id: number
  x: number | null
  y: number | null
}

export interface ScatterScene {
  plot: ScatterPlot
  sourceRevision: number
  xDomain: Domain | null
  yDomain: Domain | null
  marks: [id: number, cx: number, cy: number][]
  omissions: [id: number, fields: Axis[]][]
  rows: ScatterSemanticRow[]
}

export type ScatterError =
  | { error: "invalidPlot" }
  | { error: "duplicateId"; id: number }
  | { error: "invalidCoordinate"; id: number; field: Axis }

// A missing field and explicit null both describe an unobserved coordinate.
// Undefined as an own property is an invalid host value.
function coordinate(row: ScatterInputRow, axis: Axis): number | null | undefined {
  if (!Object.hasOwn(row, axis)) return null
  const value = row[axis]
  if (value === null) return null
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined
  return value === 0 ? 0 : value
}

/** Admit coordinates after the caller has checked identity membership. */
export function normalizeScatterRow(row: ScatterInputRow, id: number): ScatterSemanticRow | Extract<ScatterError, {error: "invalidCoordinate"}> {
  const x = coordinate(row, "x")
  if (x === undefined) return { error: "invalidCoordinate", id, field: "x" }
  const y = coordinate(row, "y")
  if (y === undefined) return { error: "invalidCoordinate", id, field: "y" }
  return { id, x, y }
}

export function validPlot(plot: ScatterPlot): boolean {
  return Number.isFinite(plot.width) && plot.width > 0 && Number.isFinite(plot.height) && plot.height > 0
}

function include(domain: Domain | null, value: number): Domain {
  if (domain === null) return [value, value]
  domain[0] = Math.min(domain[0], value)
  domain[1] = Math.max(domain[1], value)
  return domain
}

const MIN_NORMAL = 2 ** -1022

// The numerator is the distance from the start of the pixel range, including
// for a reversed y axis. A finite difference keeps subnormal inputs intact.
export function pixel(value: number, start: number, end: number, pixels: number): number {
  if (start === end) return pixels / 2
  if (value === start) return 0
  if (value === end) return pixels

  let span = Math.abs(end - start)
  let distance = Math.abs(value - start)
  let correction = 1
  if (!Number.isFinite(span)) {
    span = Math.abs(end / 2 - start / 2)
    if (Number.isFinite(distance)) correction = 0.5
    else distance = Math.abs(value / 2 - start / 2)
  }
  const fraction = (distance / span) * correction
  if (fraction < MIN_NORMAL && pixels > 1) {
    // The fraction can round to zero even when the pixel result is representable.
    const scale = pixels / span
    if (Number.isFinite(scale) && scale >= MIN_NORMAL) return (distance * scale) * correction
    return ((distance * pixels) / span) * correction
  }
  return fraction * pixels
}

export function prepareScatter(
  input: readonly ScatterInputRow[],
  plot: ScatterPlot,
  sourceRevision: number
): ScatterScene | ScatterError {
  if (!validPlot(plot)) {
    return { error: "invalidPlot" }
  }
  const scene: ScatterScene = {
    plot: { width: plot.width, height: plot.height },
    sourceRevision: u32(sourceRevision),
    xDomain: null,
    yDomain: null,
    marks: [],
    omissions: [],
    rows: []
  }
  const ids = new Set<number>()
  for (const row of input) {
    const id = u32(row.id)
    if (ids.has(id)) return { error: "duplicateId", id }
    ids.add(id)
    const normalized = normalizeScatterRow(row, id)
    if ("error" in normalized) return normalized
    const { x, y } = normalized
    scene.rows.push(normalized)
    if (x === null || y === null) {
      const missing: Axis[] = []
      if (x === null) missing.push("x")
      if (y === null) missing.push("y")
      scene.omissions.push([id, missing])
    } else {
      scene.xDomain = include(scene.xDomain, x)
      scene.yDomain = include(scene.yDomain, y)
    }
  }
  if (scene.xDomain && scene.yDomain) {
    for (const { id, x, y } of scene.rows) {
      if (x === null || y === null) continue
      scene.marks.push([
        id,
        pixel(x, scene.xDomain[0], scene.xDomain[1], plot.width),
        pixel(y, scene.yDomain[1], scene.yDomain[0], plot.height)
      ])
    }
  }
  return scene
}
