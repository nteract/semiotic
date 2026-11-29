/**
 * Cell layout for fill patterns: which lattice cells a region holds.
 *
 * The result is rows of contiguous cell runs. A uniform pattern paints runs
 * directly; a thinned or per-cell pattern walks the cells one by one. Canvas
 * and static SVG share this layout, so they place identical cells.
 */
import { glyphPlacement } from "../glyphDef"
import { symbolPathString } from "../symbolPath"
import {
  flattenPathToRings,
  regionBounds,
  regionSignature,
  regionSpans,
  shapeBounds,
  type FillRegion,
  type RegionBounds
} from "./region"
import { pulseAt, shadeAt } from "./types"
import type {
  FillPatternCellContext,
  FillPatternCellEdge,
  FillPatternDirection,
  FillPatternShape,
  ResolvedFillPattern
} from "./types"

/** A horizontal run of adjacent cells. `x`/`y` is the first cell's center. */
export interface CellRun {
  row: number
  col: number
  x: number
  y: number
  count: number
}

export interface CellLayout {
  region: FillRegion
  padding: number
  runs: CellRun[]
  /** Total cells across all runs. */
  count: number
  pitchX: number
  pitchY: number
  /** Top-left corner of cell (0, 0). */
  originX: number
  originY: number
  /** Multiplier applied to the pattern's pitch and size to bound the cell count. */
  scale: number
  bounds: RegionBounds
  /**
   * The bounds a cell's `u` and `v` are measured against: where the mark is
   * going while it is in transition, so a ramp does not shift as it grows.
   */
  frame: RegionBounds
}

/** One cell to draw, after thinning and any per-cell recipe. */
export interface PlacedCell {
  x: number
  y: number
  shape: FillPatternShape
  size: number
  color?: string
  opacity: number
}

/** A dense lattice over a large mark stays responsive by coarsening, not by stalling. */
const MAX_CELLS = 400_000
const TOLERANCE = 1e-9

/** Half-extents of a cell's mark, in px. */
export function cellFootprint(
  shape: FillPatternShape,
  size: number
): { halfWidth: number; halfHeight: number } {
  if (typeof shape === "object") {
    const placement = glyphPlacement(shape, size)
    return { halfWidth: placement.width / 2, halfHeight: placement.height / 2 }
  }
  // Named shapes are scaled to span `size` (see `symbolArea`).
  return { halfWidth: size / 2, halfHeight: size / 2 }
}

/**
 * The d3-symbol area at which a named shape spans `size` px across. Symbols
 * are sized by area, so a star reaches further than a circle of equal area;
 * sizing by reach instead keeps every shape inside the same cell footprint.
 */
export function symbolArea(shape: string, size: number): number {
  if (shape === "dot" || shape === "circle") return Math.PI * (size / 2) * (size / 2)
  const rootArea = size / 2 / symbolReach(shape)
  return rootArea * rootArea
}

let symbolReaches: Map<string, number> | null = null

/**
 * How far a named shape reaches from its center, per square root of its
 * area. Reach grows with the root of the area, so it is measured once, from
 * the vertices of the shape drawn at area 100.
 */
function symbolReach(shape: string): number {
  if (!symbolReaches) symbolReaches = new Map()
  let reach = symbolReaches.get(shape)
  if (reach === undefined) {
    // Flattening resolves relative and curved segments to real vertices.
    let farthest = 0
    for (const ring of flattenPathToRings(symbolPathString(shape, 100))) {
      for (let i = 0; i + 1 < ring.length; i += 2) {
        farthest = Math.max(farthest, Math.hypot(ring[i], ring[i + 1]))
      }
    }
    // An unreadable path falls back to a circle's reach.
    reach = farthest > 0 ? farthest / 10 : 1 / Math.sqrt(Math.PI)
    symbolReaches.set(shape, reach)
  }
  return reach
}

/** Origin that centers whole cells of `pitch` across `[start, start + extent]`. */
function centeredOrigin(start: number, extent: number, pitch: number): number {
  const cells = Math.floor(extent / pitch + TOLERANCE)
  return start + (extent - cells * pitch) / 2
}

/**
 * Lay the pattern's lattice into a region. `strokeWidth` sets the default
 * padding, so cells stay clear of the mark's outline.
 */
export function layoutCells(
  region: FillRegion,
  pattern: ResolvedFillPattern,
  strokeWidth = 0
): CellLayout {
  const bounds = regionBounds(region)
  let scale = 1
  while (
    (bounds.width / (pattern.pitchX * scale)) * (bounds.height / (pattern.pitchY * scale)) >
    MAX_CELLS
  ) {
    scale *= 2
  }
  const pitchX = pattern.pitchX * scale
  const pitchY = pattern.pitchY * scale

  // Each axis is anchored on its own: the plot's lattice starts at 0, and a
  // mark's is centered on it (or on the point it names, such as a pie's center).
  const onMarkX = (pattern.anchorX === "auto" ? (region.lattice ?? "mark") : pattern.anchorX) === "mark"
  const onMarkY = (pattern.anchorY === "auto" ? (region.lattice ?? "mark") : pattern.anchorY) === "mark"
  let originX = 0
  let originY = 0
  if (onMarkX || onMarkY) {
    const shape = region.anchor ? null : (region.anchorBounds ?? shapeBounds(region))
    if (onMarkX) originX = shape ? centeredOrigin(shape.x, shape.width, pitchX) : region.anchor![0]
    if (onMarkY) originY = shape ? centeredOrigin(shape.y, shape.height, pitchY) : region.anchor![1]
  }

  const padding = pattern.padding ?? Math.max(0, strokeWidth) / 2
  const layout: CellLayout = {
    region,
    padding,
    runs: [],
    count: 0,
    pitchX,
    pitchY,
    originX,
    originY,
    scale,
    bounds,
    frame: region.anchorBounds ?? bounds
  }
  if (!(bounds.width > 0) || !(bounds.height > 0)) return layout

  let halfWidth = 0
  let halfHeight = 0
  if (pattern.fit === "whole") {
    const footprint = cellFootprint(pattern.shape, pattern.size * scale)
    halfWidth = footprint.halfWidth + padding
    halfHeight = footprint.halfHeight + padding
  }

  const firstRow = Math.floor((bounds.y - originY) / pitchY)
  const lastRow = Math.ceil((bounds.y + bounds.height - originY) / pitchY) - 1
  for (let row = firstRow; row <= lastRow; row++) {
    const y = originY + (row + 0.5) * pitchY
    const spans = regionSpans(region, y - halfHeight, y + halfHeight)
    for (let i = 0; i < spans.length; i += 2) {
      const first = Math.ceil((spans[i] + halfWidth - originX) / pitchX - 0.5 - TOLERANCE)
      const last = Math.floor((spans[i + 1] - halfWidth - originX) / pitchX - 0.5 + TOLERANCE)
      if (last < first) continue
      const count = last - first + 1
      layout.runs.push({ row, col: first, x: originX + (first + 0.5) * pitchX, y, count })
      layout.count += count
    }
  }
  return layout
}

let layoutCache: WeakMap<object, { signature: string; layout: CellLayout }> | null = null

/**
 * {@link layoutCells}, remembered per owner (a scene node). A repaint with
 * unchanged geometry reuses the layout; a tween or resize recomputes it.
 */
export function cachedCellLayout(
  owner: object | undefined,
  region: FillRegion,
  pattern: ResolvedFillPattern,
  strokeWidth = 0
): CellLayout {
  if (!owner) return layoutCells(region, pattern, strokeWidth)
  if (!layoutCache) layoutCache = new WeakMap()
  const signature = `${regionSignature(region)}|${pattern.key}|${strokeWidth}`
  const cached = layoutCache.get(owner)
  if (cached && cached.signature === signature) return cached.layout
  const layout = layoutCells(region, pattern, strokeWidth)
  layoutCache.set(owner, { signature, layout })
  return layout
}

/** Ordered-dither threshold (8×8 Bayer) for a cell, in (0, 1). */
function orderedThreshold(col: number, row: number): number {
  const x = col & 7
  const y = row & 7
  const mixed = x ^ y
  let value = 0
  for (let bit = 0; bit < 3; bit++) {
    value = (value << 2) | (((mixed >> bit) & 1) << 1) | ((y >> bit) & 1)
  }
  return (value + 0.5) / 64
}

/** Deterministic 0–1 value for a cell. */
export function cellRandom(col: number, row: number): number {
  let hash = Math.imul(col, 0x9e3779b1) ^ Math.imul(row, 0x85ebca6b)
  hash ^= hash >>> 15
  hash = Math.imul(hash, 0x2c1b3c6d)
  hash ^= hash >>> 12
  hash = Math.imul(hash, 0x297a2d39)
  hash ^= hash >>> 15
  return (hash >>> 0) / 4294967296
}

/** Do this pattern's cells differ from one another in its still frame? */
export function variesPerCell(pattern: ResolvedFillPattern): boolean {
  return pattern.density !== null || pattern.shade !== null || pattern.cellFn !== undefined
}

/** Does this pattern need cells visited one at a time on canvas, where it may move? */
export function isPerCellPattern(pattern: ResolvedFillPattern): boolean {
  return variesPerCell(pattern) || pattern.motion !== null
}

/** Does a row of the layout hold a cell in this column? */
function rowHas(runs: CellRun[] | undefined, col: number): boolean {
  if (!runs) return false
  for (const run of runs) if (col >= run.col && col < run.col + run.count) return true
  return false
}

let edges: ReadonlyArray<Readonly<FillPatternCellEdge>> | null = null

/** A cell's open sides for `top | bottom << 1 | left << 2 | right << 3`; all 16 are made once, on first use. */
function edgeFor(mask: number): Readonly<FillPatternCellEdge> {
  edges ??= Array.from({ length: 16 }, (_unused, bits) =>
    Object.freeze({ top: (bits & 1) !== 0, bottom: (bits & 2) !== 0, left: (bits & 4) !== 0, right: (bits & 8) !== 0 })
  )
  return edges[mask]
}

/** Where a cell sits along a ramp's direction, 0 at the ramp's start to 1 at its end. */
function rampPosition(direction: FillPatternDirection, u: number, v: number): number {
  switch (direction) {
    case "down": return v
    case "right": return u
    case "left": return 1 - u
    case "outward": return Math.min(1, Math.hypot(u * 2 - 1, v * 2 - 1))
    case "inward": return 1 - Math.min(1, Math.hypot(u * 2 - 1, v * 2 - 1))
    default: return 1 - v
  }
}

let rowIndexes: WeakMap<CellLayout, Map<number, CellRun[]>> | null = null

/** A layout's runs by row, built once per layout. */
function runsByRow(layout: CellLayout): Map<number, CellRun[]> {
  if (!rowIndexes) rowIndexes = new WeakMap()
  let rows = rowIndexes.get(layout)
  if (!rows) {
    rows = new Map()
    for (const run of layout.runs) {
      const list = rows.get(run.row)
      if (list) list.push(run)
      else rows.set(run.row, [run])
    }
    rowIndexes.set(layout, rows)
  }
  return rows
}

/**
 * Visit every cell the pattern draws, applying its density ramp, shade, pulse
 * and per-cell recipe. The visitor receives the cell's context and its
 * resolved mark.
 */
export function forEachPlacedCell(
  layout: CellLayout,
  pattern: ResolvedFillPattern,
  datum: unknown,
  visit: (cell: PlacedCell, context: FillPatternCellContext) => void,
  /** Milliseconds on the chart's clock; `0` is the frame static renders draw. */
  time = 0
): void {
  const { frame, pitchX } = layout
  const density = pattern.density
  const shade = pattern.shade
  // One strength for every cell of the mark at this moment.
  const pulse = pulseAt(pattern.motion, time)
  const size = pattern.size * layout.scale
  // The row (or column) a ramp ends on stays whole when `edge` is set.
  const edge = density?.edge ? density.direction : null
  const rowStep = edge === "up" ? -1 : edge === "down" ? 1 : 0
  const rows = rowStep !== 0 ? runsByRow(layout) : null
  // A recipe is told which sides of its cell are open: the edges of the mark's lattice.
  const neighbours = pattern.cellFn ? runsByRow(layout) : null
  // Cells are hashed by where they sit on the plot, not by their index
  // within the mark: two bars with the same lattice would otherwise scatter
  // alike and read as a repeating stamp.
  const colBase = Math.round(layout.originX / pitchX)
  const rowBase = Math.round(layout.originY / layout.pitchY)
  for (const run of layout.runs) {
    const v = frame.height > 0 ? (run.y - frame.y) / frame.height : 0.5
    const beyond = rows?.get(run.row + rowStep)
    let cursor = 0
    let checkedHeight = -1
    let checkedSpans: number[] = []
    for (let i = 0; i < run.count; i++) {
      const col = run.col + i
      const x = run.x + i * pitchX
      const u = frame.width > 0 ? (x - frame.x) / frame.width : 0.5
      const random = cellRandom(col + colBase, run.row + rowBase)
      let onEdge = false
      if (rowStep !== 0) {
        // On the edge when the next row toward the ramp's end has no cell here.
        while (beyond && cursor < beyond.length && beyond[cursor].col + beyond[cursor].count <= col) cursor++
        onEdge = !beyond || cursor >= beyond.length || beyond[cursor].col > col
      } else if (edge === "right") {
        onEdge = i === run.count - 1
      } else if (edge === "left") {
        onEdge = i === 0
      }
      // A ramp's end row is always kept; the rest thin by coverage.
      if (density && !onEdge) {
        const t = rampPosition(density.direction, u, v)
        const coverage = density.from + (density.to - density.from) * Math.min(1, Math.max(0, t))
        const threshold = density.order === "random" ? random : orderedThreshold(col, run.row)
        if (!(threshold < coverage)) continue
      }
      let presence = pulse
      if (shade) presence *= shadeAt(shade, rampPosition(shade.direction, u, v))
      const openSides = neighbours
        ? edgeFor(
            (rowHas(neighbours.get(run.row - 1), col) ? 0 : 1) |
            (rowHas(neighbours.get(run.row + 1), col) ? 0 : 2) |
            (i === 0 ? 4 : 0) |
            (i === run.count - 1 ? 8 : 0)
          )
        : edgeFor(0)
      const context: FillPatternCellContext = {
        col, row: run.row, x, y: run.y, u, v, datum, random, time, edge: openSides
      }
      if (pattern.cellFn) {
        const mark = pattern.cellFn(context)
        if (!mark) continue
        const markSize =
          typeof mark.size === "number" && Number.isFinite(mark.size) && mark.size > 0
            ? mark.size * layout.scale
            : size
        const shape = mark.shape ?? pattern.shape
        if (pattern.fit === "whole" && (markSize > size || shape !== pattern.shape)) {
          const { halfWidth, halfHeight } = cellFootprint(shape, markSize)
          const h = halfHeight + layout.padding
          const w = halfWidth + layout.padding
          // All cells of this height on the run use the same horizontal spans.
          if (h !== checkedHeight) {
            checkedHeight = h
            checkedSpans = regionSpans(layout.region, run.y - h, run.y + h)
          }
          if (!checkedSpans.some((left, i) => i % 2 === 0 &&
            x - w >= left - TOLERANCE && x + w <= checkedSpans[i + 1] + TOLERANCE)) continue
        }
        visit(
          {
            x,
            y: run.y,
            shape,
            size: markSize,
            color: mark.color,
            opacity:
              (typeof mark.opacity === "number" ? Math.min(1, Math.max(0, mark.opacity)) : 1) * presence
          },
          context
        )
      } else {
        visit({ x, y: run.y, shape: pattern.shape, size, opacity: presence }, context)
      }
    }
  }
}
