/**
 * Fill patterns: a mark keeps its `fill` color, and `fillPattern` says how
 * that color is laid down — as a lattice of cells, each drawing one small
 * mark (a dot, a square, a symbol, or a pictogram).
 *
 * Unlike a repeating hatch, a cell is either drawn whole or not at all, so no
 * cell is ever cut by the mark's edge. The same descriptor paints every shape
 * (bars, areas, wedges, network nodes, geo features, physics bodies) on canvas
 * and in static SVG, because both backends lay cells out against one
 * shape-agnostic region.
 *
 * No `"use client"` — the server SVG path imports this module.
 */
import type { GlyphDef } from "../glyphDef"
import type { SymbolName } from "../symbolPath"
import { PULSE_FILL_PATTERN } from "./presetPatterns"

export { PULSE_FILL_PATTERN, SHADED_FILL_PATTERN } from "./presetPatterns"

/** What one cell draws: a named shape or a multi-part pictogram. */
export type FillPatternShape = "dot" | "square" | SymbolName | GlyphDef

/** Which sides of a cell have no neighbouring cell in its mark: the edges of the lattice. */
export interface FillPatternCellEdge {
  /** No cell above: the top of its column. */
  top: boolean
  bottom: boolean
  left: boolean
  right: boolean
}

/** What a per-cell recipe receives. Coordinates are in the mark's own space. */
export interface FillPatternCellContext {
  /** Lattice column and row. Stable for a given lattice origin. */
  col: number
  row: number
  /** Cell center in px. */
  x: number
  y: number
  /** Position across the mark's bounds, 0–1 (left→right, top→bottom). */
  u: number
  v: number
  /** The mark's datum. */
  datum: unknown
  /** Deterministic 0–1 value for this cell (same on canvas, in SVG, and on re-render). */
  random: number
  /**
   * Milliseconds on the chart's clock when the pattern has `motion`, so a
   * recipe can animate (set `motion: { amount: 0 }` to turn off the built-in
   * pulse and animate the cells yourself). `0` in static renders and under
   * reduced motion.
   */
  time: number
  /**
   * Which sides of the cell are open in the mark's lattice (before `density`
   * thins it): `edge.top` marks the top cell of each column, so a recipe can
   * keep a column's height readable while it thins or animates the rest.
   */
  edge: Readonly<FillPatternCellEdge>
}

/** What a per-cell recipe returns. Omitted keys keep the pattern's values. */
export interface FillPatternCellMark {
  shape?: FillPatternShape
  size?: number
  color?: string
  opacity?: number
}

/**
 * A per-cell recipe. Return a mark to draw, or a nullish/`false` value to
 * leave the cell empty. React-only: functions are not part of the JSON wire
 * schema.
 */
export type FillPatternCellFn = (
  cell: FillPatternCellContext
) => FillPatternCellMark | null | undefined | false

/** Which way coverage runs across the mark's bounds. */
export type FillPatternDirection =
  | "up"
  | "down"
  | "left"
  | "right"
  | "outward"
  | "inward"

/** Coverage that thins across a mark. */
export interface FillPatternDensityRamp {
  /** Share of cells kept (0–1) where the ramp starts. */
  from: number
  /** Share of cells kept (0–1) where the ramp ends. */
  to: number
  /**
   * Where the ramp runs. `"up"` starts at the mark's bottom edge and ends at
   * its top; `"outward"` starts at its center. @default "up"
   */
  direction?: FillPatternDirection
  /**
   * `"ordered"` drops cells in an even, repeatable order, so a half-covered
   * region reads as a checkerboard. `"random"` scatters them. @default "ordered"
   */
  order?: "ordered" | "random"
  /**
   * Keep every cell on the mark's edge where the ramp ends, so a column that
   * thins toward its top still closes with a full row marking its height.
   * Applies to `"up"`, `"down"`, `"left"` and `"right"`. @default false
   */
  edge?: boolean
}

/** Opacity that changes across a mark: a shaded lattice. */
export interface FillPatternOpacityRamp {
  /** Cell opacity (0–1) where the ramp starts. */
  from: number
  /** Cell opacity (0–1) where the ramp ends. */
  to: number
  /** Where the ramp runs, as for `density`. @default "up" */
  direction?: FillPatternDirection
}

/** A lattice that pulses, for data that is still arriving. */
export interface FillPatternMotion {
  /** Milliseconds per pulse. @default 1600 */
  period?: number
  /**
   * How far the cells fade at the bottom of a pulse, 0–1. `0` keeps them
   * still but still hands the clock to a `cell` function. @default 0.5
   */
  amount?: number
}

/** Where a pattern's lattice starts along one axis. */
export type FillPatternAnchor = "auto" | "mark" | "plot"

/** A declarative cell-lattice fill. All fields but a `cell` function are JSON-safe. */
export interface FillPattern {
  /** What each cell draws, or a per-cell recipe. @default "square" */
  cell?: FillPatternShape | FillPatternCellFn
  /** Cell size in px: one number, or `[x, y]`. @default 4 */
  pitch?: number | [number, number]
  /** Size of the cell's mark in px (a square's side, a dot's diameter, a pictogram's height). @default 3 */
  size?: number
  /** Multiplies `pitch` and `size` together. @default 1 */
  scale?: number
  /** Cell color. Defaults to the mark's own `fill`. */
  color?: string
  /**
   * Opacity of the cells, or a ramp that shades them across the mark. The
   * mark's `fillOpacity` does not dim them. @default 1
   */
  opacity?: number | FillPatternOpacityRamp
  /**
   * Color of the tint painted under the cells. Defaults to the mark's own
   * `fill`, which is also the cells' color unless `color` recolors them.
   */
  background?: string
  /**
   * Fills the mark under its cells with `background` at this opacity, so the
   * whole shape reads as a light tint of its color: `0.25` is a quarter-strength
   * fill. @default 0 (no tint)
   */
  backgroundOpacity?: number
  /** Share of cells kept (0–1), or a ramp that thins across the mark. @default 1 */
  density?: number | FillPatternDensityRamp
  /**
   * `"whole"` draws a cell only when its mark lies fully inside the shape.
   * `"center"` draws it when the cell's center is inside. @default "whole"
   */
  fit?: "whole" | "center"
  /**
   * Where the lattice starts. `"mark"` centers it on the mark; `"plot"` uses
   * one lattice for the whole plot, so neighboring marks line up and a moving
   * edge reveals fixed cells. `"auto"` picks `"plot"` for areas and geographic
   * features and `"mark"` for everything else. A pair sets x and y apart:
   * `["mark", "plot"]` centers columns of cells in each bar while every bar
   * shares the same rows. @default "auto"
   */
  anchor?: FillPatternAnchor | [FillPatternAnchor, FillPatternAnchor]
  /** Smallest gap in px between the mark's edge and a cell's mark. Defaults to half the stroke width. */
  padding?: number
  /**
   * On canvas, round the mark size and the pitch to whole device pixels, so
   * every mark is crisp and every gap is equal. The drawn pitch can then
   * differ from `pitch` by up to half a device pixel. Set `false` for the
   * exact, antialiased geometry that static SVG always uses. @default true
   */
  snap?: boolean
  /**
   * Make the cells pulse: `true` for the defaults, or `{ period, amount }`.
   * Drawn on canvas only while the chart is running; static SVG, server
   * renders and reduced motion draw the still frame (full strength).
   */
  motion?: boolean | FillPatternMotion
}

/**
 * A style's `fillPattern`: a preset name, `"none"` to switch a pattern off,
 * or a descriptor. `"grid"` is the plain lattice. `"pulse"` is the same
 * lattice shaded from full strength at the bottom to faint at the top, and
 * pulsing: a value that is still arriving.
 */
export type FillPatternSpec = "grid" | "pulse" | "none" | FillPattern

/** A pattern with every default applied. */
export interface ResolvedFillPattern {
  shape: FillPatternShape
  cellFn?: FillPatternCellFn
  pitchX: number
  pitchY: number
  size: number
  color?: string
  opacity: number
  /** `null` when every cell has the same opacity. */
  shade: Required<FillPatternOpacityRamp> | null
  background?: string
  backgroundOpacity: number
  /** `null` when every cell is kept. */
  density: Required<FillPatternDensityRamp> | null
  fit: "whole" | "center"
  anchorX: FillPatternAnchor
  anchorY: FillPatternAnchor
  /** `null` when the cells hold still and a `cell` function gets no clock. */
  motion: Required<FillPatternMotion> | null
  padding?: number
  snap: boolean
  /** Content key for tile caches and SVG ids. */
  key: string
}

export const DEFAULT_FILL_PATTERN_PITCH = 4
export const DEFAULT_FILL_PATTERN_SIZE = 3
const MIN_PITCH = 0.5

const finitePositive = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback

const unit = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback

const DIRECTIONS: readonly FillPatternDirection[] = [
  "up", "down", "left", "right", "outward", "inward"
]

function resolveDensity(
  density: FillPattern["density"]
): Required<FillPatternDensityRamp> | null {
  if (density == null) return null
  if (typeof density === "number") {
    const share = unit(density, 1)
    return share >= 1
      ? null
      : { from: share, to: share, direction: "up", order: "ordered", edge: false }
  }
  if (typeof density !== "object") return null
  const from = unit(density.from, 1)
  const to = unit(density.to, 1)
  if (from >= 1 && to >= 1) return null
  return {
    from,
    to,
    direction: directionOf(density.direction),
    order: density.order === "random" ? "random" : "ordered",
    edge: density.edge === true
  }
}

const directionOf = (value: unknown): FillPatternDirection =>
  DIRECTIONS.includes(value as FillPatternDirection) ? (value as FillPatternDirection) : "up"

/** Opacity steps a shade is rounded to, so cells batch on canvas and group in SVG. */
const SHADE_STEPS = 10

function resolveOpacity(
  opacity: FillPattern["opacity"]
): { opacity: number; shade: Required<FillPatternOpacityRamp> | null } {
  if (opacity == null || typeof opacity !== "object") return { opacity: unit(opacity, 1), shade: null }
  const from = unit(opacity.from, 1)
  const to = unit(opacity.to, 1)
  if (from === to) return { opacity: from, shade: null }
  return { opacity: 1, shade: { from, to, direction: directionOf(opacity.direction) } }
}

/** A shade's opacity at a ramp position (0–1), rounded to a step. */
export function shadeAt(shade: Required<FillPatternOpacityRamp>, t: number): number {
  const value = shade.from + (shade.to - shade.from) * Math.min(1, Math.max(0, t))
  return Math.round(value * SHADE_STEPS) / SHADE_STEPS
}

const DEFAULT_MOTION_PERIOD = 1600
const DEFAULT_MOTION_AMOUNT = 0.5

function resolveMotion(motion: FillPattern["motion"]): Required<FillPatternMotion> | null {
  if (motion === true) return { period: DEFAULT_MOTION_PERIOD, amount: DEFAULT_MOTION_AMOUNT }
  if (!motion || typeof motion !== "object") return null
  return {
    period: finitePositive(motion.period, DEFAULT_MOTION_PERIOD),
    amount: unit(motion.amount, DEFAULT_MOTION_AMOUNT)
  }
}

/**
 * How strongly a pulsing pattern draws at a moment: `1` at rest (and at
 * `time` 0, the still frame), down to `1 - amount` at the bottom of a pulse.
 */
export function pulseAt(motion: Required<FillPatternMotion> | null, time: number): number {
  if (!motion || motion.amount <= 0 || !(time > 0)) return 1
  return 1 - motion.amount * (0.5 - 0.5 * Math.cos((2 * Math.PI * time) / motion.period))
}

const anchorOf = (value: unknown): FillPatternAnchor =>
  value === "mark" || value === "plot" ? value : "auto"

function isShape(value: unknown): value is FillPatternShape {
  if (typeof value === "string") return value.length > 0
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as GlyphDef).parts)
  )
}

/** Stable text for a shape, so equal pictograms share one cached tile. */
function shapeKey(shape: FillPatternShape): string {
  return typeof shape === "string" ? shape : JSON.stringify(shape)
}

let functionIds: WeakMap<FillPatternCellFn, number> | null = null
let nextFunctionId = 1

function functionKey(fn: FillPatternCellFn): string {
  if (!functionIds) functionIds = new WeakMap()
  let id = functionIds.get(fn)
  if (!id) {
    id = nextFunctionId++
    functionIds.set(fn, id)
  }
  return `fn${id}`
}

function resolveDescriptor(pattern: FillPattern): ResolvedFillPattern {
  const scale = finitePositive(pattern.scale, 1)
  const [rawX, rawY] = Array.isArray(pattern.pitch)
    ? pattern.pitch
    : [pattern.pitch, pattern.pitch]
  const pitchX = Math.max(MIN_PITCH, finitePositive(rawX, DEFAULT_FILL_PATTERN_PITCH) * scale)
  const pitchY = Math.max(MIN_PITCH, finitePositive(rawY, DEFAULT_FILL_PATTERN_PITCH) * scale)
  const size = finitePositive(pattern.size, DEFAULT_FILL_PATTERN_SIZE) * scale
  const cellFn = typeof pattern.cell === "function" ? pattern.cell : undefined
  const shape: FillPatternShape =
    !cellFn && isShape(pattern.cell) ? pattern.cell : "square"
  const density = resolveDensity(pattern.density)
  const { opacity, shade } = resolveOpacity(pattern.opacity)
  const backgroundOpacity = unit(pattern.backgroundOpacity, 0)
  const fit = pattern.fit === "center" ? "center" : "whole"
  const [anchorX, anchorY] = Array.isArray(pattern.anchor)
    ? [anchorOf(pattern.anchor[0]), anchorOf(pattern.anchor[1])]
    : [anchorOf(pattern.anchor), anchorOf(pattern.anchor)]
  const motion = resolveMotion(pattern.motion)
  const padding =
    typeof pattern.padding === "number" && Number.isFinite(pattern.padding)
      ? Math.max(0, pattern.padding)
      : undefined
  const snap = pattern.snap !== false
  const color = typeof pattern.color === "string" && pattern.color ? pattern.color : undefined
  const background =
    typeof pattern.background === "string" && pattern.background
      ? pattern.background
      : undefined
  const key = [
    cellFn ? functionKey(cellFn) : shapeKey(shape),
    pitchX,
    pitchY,
    size,
    color ?? "",
    opacity,
    shade ? `${shade.from}:${shade.to}:${shade.direction}` : "",
    density
      ? `${density.from}:${density.to}:${density.direction}:${density.order}:${density.edge ? 1 : 0}`
      : "",
    fit,
    anchorX,
    anchorY,
    padding ?? "",
    snap ? 1 : 0,
    motion ? `${motion.period}:${motion.amount}` : ""
  ].join("|")
  return {
    shape,
    cellFn,
    pitchX,
    pitchY,
    size,
    color,
    opacity,
    shade,
    background,
    backgroundOpacity,
    density,
    fit,
    anchorX,
    anchorY,
    motion,
    padding,
    snap,
    key
  }
}


let grid: ResolvedFillPattern | null = null
let pulse: ResolvedFillPattern | null = null
let resolvedCache: WeakMap<FillPattern, ResolvedFillPattern> | null = null

/**
 * Apply defaults to a style's `fillPattern`. Returns `null` when the style has
 * no active pattern (absent, `"none"`, or not a usable descriptor), so callers
 * can keep the ordinary solid-fill path.
 */
export function resolveFillPattern(spec: unknown): ResolvedFillPattern | null {
  if (spec == null || spec === "none" || spec === false) return null
  if (spec === "grid") return (grid ??= resolveDescriptor({}))
  if (spec === "pulse") return (pulse ??= resolveDescriptor(PULSE_FILL_PATTERN))
  if (typeof spec !== "object" || Array.isArray(spec)) return null
  if (!resolvedCache) resolvedCache = new WeakMap()
  const pattern = spec as FillPattern
  let resolved = resolvedCache.get(pattern)
  if (!resolved) {
    resolved = resolveDescriptor(pattern)
    resolvedCache.set(pattern, resolved)
  }
  return resolved
}

/** The styling a pattern needs from the mark it fills. */
export interface FillPatternStyle {
  fill?: unknown
  fillOpacity?: number
  opacity?: number
  strokeWidth?: number
  stroke?: string
  fillPattern?: FillPatternSpec
}

const isPaintableColor = (value: unknown): value is string =>
  typeof value === "string" && value !== "" && value !== "none" && value !== "transparent"

/** The color a pattern's cells take: its own, else the mark's fill. */
export function fillPatternColor(
  pattern: ResolvedFillPattern,
  style: FillPatternStyle,
  fallback = "#4e79a7"
): string {
  if (pattern.color) return pattern.color
  return isPaintableColor(style.fill) ? style.fill : fallback
}

let backdropCache: WeakMap<object, object> | null = null

/**
 * The style the built-in renderer paints under a pattern: the same outline,
 * with the solid fill replaced by the pattern's backdrop tint (or nothing).
 * Cached per style object, so a repaint allocates nothing.
 */
export function fillPatternBackdropStyle<S extends FillPatternStyle>(
  style: S,
  pattern: ResolvedFillPattern
): S {
  if (!backdropCache) backdropCache = new WeakMap()
  const cached = backdropCache.get(style) as S | undefined
  if (cached) {
    // Enter and exit fades write the mark's opacity onto its style object in
    // place; a cached copy would keep the outline at its first-frame opacity.
    cached.opacity = style.opacity
    return cached
  }
  const tinted = pattern.backgroundOpacity > 0
  const tint = pattern.background ?? (isPaintableColor(style.fill) ? style.fill : undefined)
  const backdrop = {
    ...style,
    fill: tinted && tint ? tint : "none",
    fillOpacity: tinted && tint ? pattern.backgroundOpacity : style.fillOpacity,
    fillPattern: undefined
  } as S
  backdropCache.set(style, backdrop)
  return backdrop
}
