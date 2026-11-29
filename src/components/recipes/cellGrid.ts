/**
 * Whole-cell grid layout — the layout behind the `fillPattern` style, as a
 * pure function for custom layouts.
 *
 * `style.fillPattern` paints cells for you. Reach for `layoutCellGrid` when a
 * custom layout needs the cells themselves: to emit each one as a real scene
 * node (a pictogram that can be hovered, labeled, or colored by data), or to
 * fill an arbitrary shape with ISOTYPE-style unit signs.
 */
import {
  forEachPlacedCell,
  layoutCells
} from "../stream/fillPattern/layout"
import {
  flattenPathToRings,
  sectorRegion,
  type FillRegion,
  type RegionBounds
} from "../stream/fillPattern/region"
import {
  resolveFillPattern,
  type FillPatternDensityRamp,
  type FillPatternShape
} from "../stream/fillPattern/types"

/** Layout options — the lattice half of a `FillPattern`. */
export interface CellGridOptions {
  /** Cell size in px: one number, or `[x, y]`. @default 4 */
  pitch?: number | [number, number]
  /** Size of the mark each cell will hold, in px. @default 3 */
  size?: number
  /** Multiplies `pitch` and `size` together. @default 1 */
  scale?: number
  /** The mark's shape, used for its footprint under the `"whole"` fit. @default "square" */
  shape?: FillPatternShape
  /** `"whole"` keeps cells whose mark fits inside the region; `"center"` keeps cells whose center is inside. @default "whole" */
  fit?: "whole" | "center"
  /** `"mark"` centers the lattice on the region; `"plot"` starts it at the origin. @default "auto" */
  anchor?: "auto" | "mark" | "plot"
  /** Smallest gap in px between the region's edge and a mark. @default 0 */
  padding?: number
  /** Share of cells kept (0–1), or a ramp that thins across the region. @default 1 */
  density?: number | FillPatternDensityRamp
}

/** One positioned cell. */
export interface CellGridCell {
  /** Lattice column and row. */
  col: number
  row: number
  /** Cell center in px. */
  x: number
  y: number
  /** Position across the region's bounds, 0–1 (left→right, top→bottom). */
  u: number
  v: number
  /** Deterministic 0–1 value for this cell. */
  random: number
}

export interface CellGridResult {
  cells: CellGridCell[]
  /** Resolved cell size in px, `[x, y]`. */
  pitch: [number, number]
  /** Resolved mark size in px. */
  size: number
  /** The region's bounding box. */
  bounds: RegionBounds
}

/**
 * Lay a lattice of whole cells into a region. No cell's mark crosses the
 * region's edge (under the default `"whole"` fit), whatever the shape.
 *
 * @example
 * ```ts
 * // Fill a pie wedge with pictograms, each a real scene node.
 * const { cells, size } = layoutCellGrid(
 *   fillRegionFromSector(cx, cy, 0, radius, startAngle, endAngle),
 *   { pitch: 18, size: 14, shape: personGlyph }
 * )
 * const nodes = cells.map((cell) => ({
 *   type: "glyph", x: cell.x, y: cell.y, size, glyph: personGlyph,
 *   style: { fill: color }, datum
 * }))
 * ```
 */
export function layoutCellGrid(
  region: FillRegion,
  options: CellGridOptions = {}
): CellGridResult {
  const pattern = resolveFillPattern({
    cell: options.shape,
    pitch: options.pitch,
    size: options.size,
    scale: options.scale,
    fit: options.fit,
    anchor: options.anchor,
    padding: options.padding ?? 0,
    density: options.density
  })!
  const layout = layoutCells(region, pattern)
  const cells: CellGridCell[] = []
  forEachPlacedCell(layout, pattern, undefined, (_mark, cell) => {
    cells.push({
      col: cell.col,
      row: cell.row,
      x: cell.x,
      y: cell.y,
      u: cell.u,
      v: cell.v,
      random: cell.random
    })
  })
  return {
    cells,
    pitch: [layout.pitchX, layout.pitchY],
    size: pattern.size * layout.scale,
    bounds: layout.bounds
  }
}

/**
 * A region from an SVG path string. Every subpath is one closed ring, so a
 * path with holes works; pass `"evenodd"` when the holes rely on it.
 */
export function fillRegionFromPath(
  d: string,
  rule: "nonzero" | "evenodd" = "nonzero"
): FillRegion {
  return { kind: "polygon", rings: flattenPathToRings(d), rule }
}

/**
 * A region for a pie or donut wedge. Angles are radians in canvas
 * convention (0 at 3 o'clock, clockwise). Returns `null` for an empty wedge.
 */
export function fillRegionFromSector(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number
): FillRegion | null {
  return sectorRegion(cx, cy, innerRadius, outerRadius, startAngle, endAngle)
}

export type { FillRegion }
