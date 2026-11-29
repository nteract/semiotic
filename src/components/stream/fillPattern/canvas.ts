/**
 * Canvas painter for fill patterns.
 *
 * A uniform pattern is one repeating tile, baked at device resolution with
 * whole-pixel marks, filled through the union of the layout's whole-cell
 * rects — so it stays crisp and costs a few hundred rects however many cells
 * a mark holds. A thinned or per-cell pattern (and any environment that
 * cannot build a `CanvasPattern`) draws its cells in batches instead.
 */
import { drawGlyphParts, glyphPlacement, type GlyphDef } from "../glyphDef"
import { getCSSColorCacheVersion, resolveCSSColor } from "../renderers/resolveCSSColor"
import { symbolPathString } from "../symbolPath"
import {
  cachedCellLayout,
  forEachPlacedCell,
  isPerCellPattern,
  symbolArea,
  type CellLayout
} from "./layout"
import type { FillRegion } from "./region"
import {
  fillPatternColor,
  type FillPatternShape,
  type FillPatternStyle,
  type ResolvedFillPattern
} from "./types"

type TileContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** How the context maps user px to device px. */
interface DeviceTransform {
  scaleX: number
  scaleY: number
  translateX: number
  translateY: number
  /** Axis-aligned with no rotation or skew, so marks can snap to device pixels. */
  aligned: boolean
}

function deviceTransform(ctx: CanvasRenderingContext2D): DeviceTransform {
  const matrix = typeof ctx.getTransform === "function" ? ctx.getTransform() : null
  if (!matrix || !(Number.isFinite(matrix.a) && Number.isFinite(matrix.d))) {
    return { scaleX: 1, scaleY: 1, translateX: 0, translateY: 0, aligned: false }
  }
  const aligned =
    Math.abs(matrix.b) < 1e-6 && Math.abs(matrix.c) < 1e-6 && matrix.a > 0 && matrix.d > 0
  return {
    scaleX: aligned ? matrix.a : Math.hypot(matrix.a, matrix.b) || 1,
    scaleY: aligned ? matrix.d : Math.hypot(matrix.c, matrix.d) || 1,
    translateX: matrix.e,
    translateY: matrix.f,
    aligned
  }
}

let snappedPatterns: WeakMap<ResolvedFillPattern, Map<string, ResolvedFillPattern>> | null = null

/**
 * The pattern with its pitch rounded to whole device pixels. Snapping only
 * the marks would space them unevenly whenever the pitch is not a whole
 * number of device pixels (a 2 px mark on a 2.5 px pitch falls 2, 3, 2, 3 px
 * apart), which shows as a faint grid across the fill. A whole-pixel pitch
 * keeps every gap identical; the lattice is then laid out at that pitch, so
 * it can differ from the requested one by up to half a device pixel.
 */
function snapPatternToDevice(
  pattern: ResolvedFillPattern,
  device: DeviceTransform
): ResolvedFillPattern {
  const pitchX = Math.max(1, Math.round(pattern.pitchX * device.scaleX)) / device.scaleX
  const pitchY = Math.max(1, Math.round(pattern.pitchY * device.scaleY)) / device.scaleY
  if (pitchX === pattern.pitchX && pitchY === pattern.pitchY) return pattern
  if (!snappedPatterns) snappedPatterns = new WeakMap()
  let byScale = snappedPatterns.get(pattern)
  if (!byScale) {
    byScale = new Map()
    snappedPatterns.set(pattern, byScale)
  }
  const scaleKey = `${pitchX}|${pitchY}`
  let snapped = byScale.get(scaleKey)
  if (!snapped) {
    snapped = { ...pattern, pitchX, pitchY, key: `${pattern.key}|snap:${scaleKey}` }
    if (byScale.size >= 16) byScale.clear()
    byScale.set(scaleKey, snapped)
  }
  return snapped
}

/** Snapped marks at or under this many device pixels are drawn as squares: a circle that small only blurs. */
const SQUARE_DOT_MAX_PX = 2

/**
 * Draw one cell mark centered on `(x, y)`. `size` is in the context's units;
 * `unitsPerPx` converts a pattern's px sizes into those units (1 on the chart
 * canvas, the device scale on a tile).
 */
function drawMark(
  ctx: TileContext,
  shape: FillPatternShape,
  x: number,
  y: number,
  size: number,
  color: string,
  unitsPerPx: number,
  devicePx: number
): void {
  if (shape === "dot" || shape === "circle" || shape === "square") {
    if (shape === "square" || devicePx <= SQUARE_DOT_MAX_PX) {
      ctx.fillRect(x - size / 2, y - size / 2, size, size)
    } else {
      ctx.beginPath()
      ctx.arc(x, y, size / 2, 0, Math.PI * 2)
      ctx.fill()
    }
    return
  }
  if (typeof Path2D === "undefined") return
  const px = size / unitsPerPx
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(unitsPerPx, unitsPerPx)
  if (typeof shape === "object") {
    const centered: GlyphDef = { ...shape, anchor: [0.5, 0.5] }
    const placement = glyphPlacement(centered, px)
    ctx.translate(placement.offsetX, placement.offsetY)
    ctx.scale(placement.scale, placement.scale)
    drawGlyphParts(ctx as CanvasRenderingContext2D, centered, color, undefined)
  } else {
    ctx.fill(new Path2D(symbolPathString(shape, symbolArea(shape, px))))
  }
  ctx.restore()
}

interface Tile {
  pattern: CanvasPattern
  /** User px per tile pixel. */
  scaleX: number
  scaleY: number
}

// Tiles belong to their context, so an unmounted chart releases them, and a
// theme change (a new CSS color version) discards the previous palette.
let tileCaches: WeakMap<
  CanvasRenderingContext2D,
  { version: number; tiles: Map<string, Tile> }
> | null = null
const MAX_TILES = 48
const MAX_TILE_PX = 1024

/** The smallest cell count (up to 8) whose device extent is closest to whole pixels. */
function tileCellCount(cellPx: number): number {
  let best = 1
  let bestError = Infinity
  for (let n = 1; n <= 8; n++) {
    const error = Math.abs(n * cellPx - Math.round(n * cellPx))
    if (error < 0.02) return n
    if (error < bestError) {
      best = n
      bestError = error
    }
  }
  return best
}

function createTileCanvas(
  width: number,
  height: number
): HTMLCanvasElement | OffscreenCanvas | null {
  try {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height)
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      return canvas
    }
  } catch {
    // No canvas here (server render or test): the caller draws cell by cell.
  }
  return null
}

function buildTile(
  ctx: CanvasRenderingContext2D,
  layout: CellLayout,
  pattern: ResolvedFillPattern,
  color: string,
  device: DeviceTransform
): Tile | null {
  if (typeof ctx.createPattern !== "function") return null
  const cellWidth = layout.pitchX * device.scaleX
  const cellHeight = layout.pitchY * device.scaleY
  const columns = tileCellCount(cellWidth)
  const rows = tileCellCount(cellHeight)
  const width = Math.max(1, Math.round(columns * cellWidth))
  const height = Math.max(1, Math.round(rows * cellHeight))
  if (width > MAX_TILE_PX || height > MAX_TILE_PX) return null
  const canvas = createTileCanvas(width, height)
  const tileCtx = canvas?.getContext("2d") as TileContext | null | undefined
  if (!canvas || !tileCtx) return null

  const snap = pattern.snap && device.aligned
  const rawSize = pattern.size * layout.scale * device.scaleX
  const size = snap ? Math.max(1, Math.round(rawSize)) : rawSize
  tileCtx.clearRect(0, 0, width, height)
  tileCtx.fillStyle = color
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let x = ((column + 0.5) * width) / columns
      let y = ((row + 0.5) * height) / rows
      if (snap) {
        // Put the mark's edges on pixel boundaries.
        x = Math.round(x - size / 2) + size / 2
        y = Math.round(y - size / 2) + size / 2
      }
      // Unsnapped marks keep their exact round shape, however small.
      drawMark(tileCtx, pattern.shape, x, y, size, color, device.scaleX, snap ? size : Infinity)
    }
  }
  const canvasPattern = ctx.createPattern(canvas, "repeat")
  if (!canvasPattern || typeof canvasPattern.setTransform !== "function") return null
  return {
    pattern: canvasPattern,
    scaleX: (columns * layout.pitchX) / width,
    scaleY: (rows * layout.pitchY) / height
  }
}

function getTile(
  ctx: CanvasRenderingContext2D,
  layout: CellLayout,
  pattern: ResolvedFillPattern,
  color: string,
  device: DeviceTransform
): Tile | null {
  const version = getCSSColorCacheVersion()
  if (!tileCaches) tileCaches = new WeakMap()
  let cache = tileCaches.get(ctx)
  if (!cache || cache.version !== version) {
    cache = { version, tiles: new Map() }
    tileCaches.set(ctx, cache)
  }
  const key = `${pattern.key}|${layout.scale}|${color}|${device.scaleX.toFixed(4)}|${device.scaleY.toFixed(4)}|${device.aligned ? 1 : 0}`
  const cached = cache.tiles.get(key)
  if (cached) return cached
  const tile = buildTile(ctx, layout, pattern, color, device)
  // A failed build is not remembered: tile allocation can recover later.
  if (!tile) return null
  if (cache.tiles.size >= MAX_TILES) cache.tiles.clear()
  cache.tiles.set(key, tile)
  return tile
}

function paintTiled(
  ctx: CanvasRenderingContext2D,
  layout: CellLayout,
  pattern: ResolvedFillPattern,
  color: string,
  device: DeviceTransform
): boolean {
  const tile = getTile(ctx, layout, pattern, color, device)
  if (!tile) return false
  let shiftX = 0
  let shiftY = 0
  if (pattern.snap && device.aligned) {
    // Land the lattice origin on a device pixel so the tile's pixels are the canvas's.
    const originX = layout.originX * device.scaleX + device.translateX
    const originY = layout.originY * device.scaleY + device.translateY
    shiftX = (Math.round(originX) - originX) / device.scaleX
    shiftY = (Math.round(originY) - originY) / device.scaleY
  }
  tile.pattern.setTransform({
    a: tile.scaleX,
    b: 0,
    c: 0,
    d: tile.scaleY,
    e: layout.originX + shiftX,
    f: layout.originY + shiftY
  })
  const halfX = layout.pitchX / 2
  const halfY = layout.pitchY / 2
  ctx.beginPath()
  for (const run of layout.runs) {
    ctx.rect(
      run.x - halfX + shiftX,
      run.y - halfY + shiftY,
      run.count * layout.pitchX,
      layout.pitchY
    )
  }
  ctx.fillStyle = tile.pattern
  ctx.fill()
  return true
}

interface CellBatch {
  shape: FillPatternShape
  size: number
  color: string
  opacity: number
  points: number[]
}

function paintCells(
  ctx: CanvasRenderingContext2D,
  layout: CellLayout,
  pattern: ResolvedFillPattern,
  color: string,
  device: DeviceTransform,
  datum: unknown,
  time: number
): void {
  const snap = pattern.snap && device.aligned
  // Cells that share a look are drawn in one path.
  const batches = new Map<string, CellBatch>()
  const glyphIds = new Map<object, number>()
  forEachPlacedCell(layout, pattern, datum, (cell) => {
    const cellColor = cell.color ? resolveCSSColor(ctx, cell.color) || cell.color : color
    let shapeId: string
    if (typeof cell.shape === "string") {
      shapeId = cell.shape
    } else {
      let id = glyphIds.get(cell.shape)
      if (id === undefined) {
        id = glyphIds.size
        glyphIds.set(cell.shape, id)
      }
      shapeId = `glyph${id}`
    }
    const key = `${shapeId}|${cell.size}|${cellColor}|${cell.opacity}`
    let batch = batches.get(key)
    if (!batch) {
      batch = { shape: cell.shape, size: cell.size, color: cellColor, opacity: cell.opacity, points: [] }
      batches.set(key, batch)
    }
    batch.points.push(cell.x, cell.y)
  }, time)
  const baseAlpha = ctx.globalAlpha
  for (const batch of batches.values()) {
    const rawPx = batch.size * device.scaleX
    const devicePx = snap ? Math.max(1, Math.round(rawPx)) : rawPx
    const size = devicePx / device.scaleX
    ctx.globalAlpha = baseAlpha * batch.opacity
    ctx.fillStyle = batch.color
    const simple = batch.shape === "dot" || batch.shape === "circle" || batch.shape === "square"
    const asSquares = batch.shape === "square" || (snap && devicePx <= SQUARE_DOT_MAX_PX)
    if (simple) ctx.beginPath()
    for (let i = 0; i < batch.points.length; i += 2) {
      let x = batch.points[i]
      let y = batch.points[i + 1]
      if (snap) {
        const left = Math.round(x * device.scaleX + device.translateX - devicePx / 2)
        const top = Math.round(y * device.scaleY + device.translateY - devicePx / 2)
        x = (left + devicePx / 2 - device.translateX) / device.scaleX
        y = (top + devicePx / 2 - device.translateY) / device.scaleY
      }
      if (!simple) {
        drawMark(ctx, batch.shape, x, y, size, batch.color, 1, snap ? devicePx : Infinity)
      } else if (asSquares) {
        ctx.rect(x - size / 2, y - size / 2, size, size)
      } else {
        ctx.moveTo(x + size / 2, y)
        ctx.arc(x, y, size / 2, 0, Math.PI * 2)
      }
    }
    if (simple) ctx.fill()
  }
  ctx.globalAlpha = baseAlpha
}

/** Stroke width that keeps cells clear of the mark's outline. */
function outlineWidth(style: FillPatternStyle): number {
  return Boolean(style.stroke) && style.stroke !== "none" ? style.strokeWidth ?? 1 : 0
}

/**
 * Does the region hold at least one cell on this canvas? A mark too small for
 * any cell keeps its ordinary solid fill instead of turning hollow, so callers
 * ask before swapping in the pattern's backdrop.
 */
export function fillPatternHasCells(
  ctx: CanvasRenderingContext2D,
  region: FillRegion,
  pattern: ResolvedFillPattern,
  style: FillPatternStyle,
  owner?: object
): boolean {
  return fillPatternCellCount(ctx, region, pattern, style, owner) > 0
}

export interface PaintFillPatternOptions {
  /** Scene node the layout is cached against. */
  owner?: object
  /** The mark's datum, passed to a per-cell recipe. */
  datum?: unknown
  /** Extra opacity (stream decay, transitions) applied to the cells. */
  alpha?: number
  /** Milliseconds on the chart's clock, for a pattern with `motion`. Unset: the static frame. */
  time?: number
}

/**
 * How many cells a region holds on this canvas, for a caller budgeting
 * animated cells. Shares the layout the painter is about to use.
 */
export function fillPatternCellCount(
  ctx: CanvasRenderingContext2D,
  region: FillRegion,
  pattern: ResolvedFillPattern,
  style: FillPatternStyle,
  owner?: object
): number {
  const device = deviceTransform(ctx)
  if (pattern.snap && device.aligned) pattern = snapPatternToDevice(pattern, device)
  return cachedCellLayout(owner, region, pattern, outlineWidth(style)).count
}

/**
 * Paint a pattern's cells into a region. The caller has already painted the
 * mark's outline and backdrop; the context is in the mark's coordinate space.
 */
export function paintFillPattern(
  ctx: CanvasRenderingContext2D,
  region: FillRegion,
  pattern: ResolvedFillPattern,
  style: FillPatternStyle,
  options: PaintFillPatternOptions = {}
): void {
  const device = deviceTransform(ctx)
  if (pattern.snap && device.aligned) pattern = snapPatternToDevice(pattern, device)
  const layout = cachedCellLayout(options.owner, region, pattern, outlineWidth(style))
  if (layout.count === 0) return
  const alpha =
    ctx.globalAlpha * (style.opacity ?? 1) * pattern.opacity * (options.alpha ?? 1)
  if (!(alpha > 0)) return
  const rawColor = fillPatternColor(pattern, style)
  const color = resolveCSSColor(ctx, rawColor) || rawColor
  ctx.save()
  ctx.globalAlpha = alpha
  try {
    if (isPerCellPattern(pattern) || !paintTiled(ctx, layout, pattern, color, device)) {
      paintCells(ctx, layout, pattern, color, device, options.datum, options.time ?? 0)
    }
  } finally {
    ctx.restore()
  }
}
