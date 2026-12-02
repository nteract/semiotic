/**
 * The fill-pattern engine loads on first use.
 *
 * Laying cells into arbitrary shapes takes several kilobytes of geometry and
 * painting code that most charts never need, so the frames carry only this
 * small handle. The first chart that asks for a `fillPattern` starts the load
 * and repaints when it lands; until then its patterned marks are drawn as
 * outlines, never as a solid stand-in. Static server renders install the
 * engine up front (see `server/serverFillPattern.ts`), because they have no
 * second paint.
 *
 * No `"use client"` — the server SVG path imports this module.
 */
import type * as React from "react"
import type { CurveFactory } from "d3-shape"
import type { CurveType } from "../types"
import type { FillRegion } from "./region"
import type { FillPatternStyle } from "./types"

/**
 * Turns an area's curve name into a curve factory, or `null` for straight
 * segments. The engine never imports curve code itself: a bundler hoists
 * anything a lazy chunk takes from `d3-shape` into the eager bundle of every
 * chart, including those that draw no curves. The XY paint paths, which
 * already carry the resolver, hand it over instead.
 */
export type FillPatternCurveResolver = (curve: CurveType | undefined) => CurveFactory | null

/** Patterns with `motion` redraw at about 15 Hz: enough for a pulse, a quarter of the work. */
export const FILL_PATTERN_MOTION_STEP_MS = 66
/** Animated cells one paint pass may draw; marks past it hold their static frame. */
const MOTION_CELL_BUDGET = 60_000

/** One paint pass's clock for patterns with `motion`. */
export interface FillPatternMotionClock {
  /** Milliseconds on the chart's clock, stepped to the redraw rate. */
  time: number
  /** Animated cells this pass may still draw. */
  budget: number
  /** Set by the engine when it drew a moving pattern, so the frame keeps running. */
  animated: boolean
}

/**
 * The motion clock for a paint pass at `now`, or `undefined` for a still
 * frame (no clock, reduced motion, a static render).
 */
export function fillPatternMotionClock(now: number | undefined): FillPatternMotionClock | undefined {
  if (now === undefined || !Number.isFinite(now)) return undefined
  return {
    time: Math.floor(now / FILL_PATTERN_MOTION_STEP_MS) * FILL_PATTERN_MOTION_STEP_MS,
    budget: MOTION_CELL_BUDGET,
    animated: false
  }
}

/** A mark to pattern: a scene node, or an explicit region for composite marks. */
interface FillPatternMark<S extends FillPatternStyle> {
  /** The mark's own style, carrying `fillPattern`. */
  style: S
  /** The scene node, when the region comes from its geometry. */
  node?: { type?: string }
  /** The region itself, for marks assembled outside one node. */
  region?: FillRegion
  /** Scene object the layout is cached against. */
  owner?: object
  /** The mark's datum, passed to a per-cell recipe. */
  datum?: unknown
  /** Extra opacity (stream decay) applied to the cells. */
  alpha?: number
  /** Resolves a curved area's outline. Every path that paints area nodes passes it. */
  resolveCurve?: FillPatternCurveResolver
  /** The paint pass's clock. Without it a pattern with `motion` draws its static frame. */
  motion?: FillPatternMotionClock
}

/** What a paint site needs from the engine. */
export interface FillPatternEngine {
  /**
   * Paint a mark's pattern on canvas: `paintMark` draws the mark with the
   * backdrop style it is handed, then the cells go on top. Returns `false`
   * without painting when the mark takes no pattern (no interior, no room
   * for a cell now or where a transition is taking it), so the caller paints
   * it normally.
   */
  paint<S extends FillPatternStyle>(
    mark: FillPatternMark<S> & {
      context: CanvasRenderingContext2D
      paintMark: (style: S) => void
    }
  ): boolean
  /**
   * The SVG counterpart: `renderMark` returns the mark drawn with a backdrop
   * style. Returns `undefined` when the mark takes no pattern.
   */
  render<S extends FillPatternStyle>(
    mark: FillPatternMark<S> & {
      key: string
      renderMark: (style: S) => React.ReactNode
    }
  ): React.ReactNode | undefined
  /** The outline a physics body mark paints. */
  bodyRegion(body: unknown, mark: string, radius: number): FillRegion
}

type SVGEngine = Pick<FillPatternEngine, "render" | "bodyRegion">
let svgEngine: SVGEngine | null = null

export function installFillPatternSVGEngine(next: SVGEngine): void {
  svgEngine = next
}

export function fillPatternSVGEngineOrLoad(): SVGEngine | null {
  return svgEngine ?? fillPatternEngineOrLoad()
}

let engine: FillPatternEngine | null = null
let loading: Promise<void> | null = null
let listeners: Set<() => void> | null = null

/** Make the engine available now. Idempotent. */
export function installFillPatternEngine(next: FillPatternEngine): void {
  if (engine) return
  engine = next
  // Charts that painted outlines while waiting repaint with their cells.
  if (listeners) for (const listener of Array.from(listeners)) listener()
}

/**
 * Load the fill-pattern engine ahead of its first use. Charts load it on
 * their own; call this (and await it) to have cells on the very first paint,
 * or before server-rendering client chart components.
 */
export function preloadFillPatterns(): Promise<void> {
  if (engine) return Promise.resolve()
  loading ??= import("./engine").then(
    (module) => installFillPatternEngine(module.fillPatternEngine),
    (error) => {
      loading = null
      console.error("[semiotic] Cannot load the fill-pattern engine.", error)
    }
  )
  return loading
}

/** The engine when it is ready. Otherwise starts loading it and returns `null`. */
export function fillPatternEngineOrLoad(): FillPatternEngine | null {
  if (!engine) void preloadFillPatterns()
  return engine
}

/** Run `listener` once the engine becomes available. Returns an unsubscribe. */
export function subscribeToFillPatternEngine(listener: () => void): () => void {
  if (engine) return () => {}
  if (!listeners) listeners = new Set()
  listeners.add(listener)
  return () => {
    listeners?.delete(listener)
  }
}

/** Does this style ask for a fill pattern? */
export function wantsFillPattern(style: FillPatternStyle | null | undefined): boolean {
  const spec = style?.fillPattern
  return spec != null && spec !== "none"
}

/**
 * The outline-only style a patterned mark is drawn with while the engine is
 * still loading: its interior is never shown solid in the meantime.
 */
export function pendingFillPatternStyle<S extends FillPatternStyle>(style: S): S {
  return { ...style, fill: "none", fillPattern: undefined }
}

/**
 * Can this node type hold a fill pattern? `false` for types with no interior
 * to tile (lines, candlesticks, pictograms, heat cells), so a caller can tell
 * an unsupported mark from a supported one whose geometry is degenerate.
 */
export function isFillableNodeType(type: string | undefined): boolean {
  return type !== undefined && FILLABLE_TYPES.includes(type)
}

const FILLABLE_TYPES = ["rect", "point", "circle", "symbol", "wedge", "arc", "area", "geoarea",
  "bezier", "ribbon", "curved", "violin", "boxplot", "trapezoid"]
