/**
 * Shared types for XY pipeline transitions.
 *
 * Kept separate from the discrete-mark orchestrator and the line/area path
 * join so those modules can import without a cycle.
 */
import type { GlyphDef } from "./glyphDef"
import type { SymbolName } from "./symbolPath"
import type { RectSceneNode, SceneNode } from "./types"
import type { Datum } from "../charts/shared/datumTypes"
import type { ActiveTransition, TransitionOpacity } from "./pipelineTransitionUtils"

export type PrevPosition = TransitionOpacity & {
  x: number
  y: number
  w?: number
  h?: number
  r?: number
  // Candlestick-only: the four y-coords of an OHLC bar. Stored separately
  // so geometry interpolates (body top/bottom, wick top/bottom) during a
  // transition instead of snapping.
  openY?: number
  closeY?: number
  highY?: number
  lowY?: number
  // Glyph-only: the pictogram definition + paint, carried so an exiting
  // glyph can fade out as itself (in a neutral ink) rather than vanish.
  glyph?: GlyphDef
  // Planned bars only (`rz:` keys): the bar's paint and corners, so a bar that
  // leaves when the bin size changes fades out as itself.
  rect?: Pick<RectSceneNode, "style" | "roundedTop" | "roundedEdge" | "group">
  // Symbol-only: the shape, carried so an exiting symbol fades out as itself.
  symbol?: { symbolType?: SymbolName; path?: string; rotation?: number }
  /** Intro only: the mark's place in the stagger order, 0 (first) to 1 (last). */
  u?: number
}

export type PrevPath = TransitionOpacity & {
  topPath?: [number, number][]
  bottomPath?: [number, number][]
  path?: [number, number][]
  pathIds?: string[]
  /** Intro only: the series' place in the stagger order, 0 (first) to 1 (last). */
  u?: number
}

/** How an intro transition is timed. */
export interface IntroStart {
  /** Share of the duration over which mark starts are spread. */
  stagger: number
  /** Overrides the transition duration for the intro. */
  duration?: number
  /** Milliseconds before the intro starts. */
  delay: number
}

/** Context needed from PipelineStore for identity resolution */
export interface TransitionContext {
  runtimeMode?: "streaming" | "bounded"
  getX: (d: Datum) => number
  getY: (d: Datum) => number
  getCategory?: (d: Datum) => string
  getPointId?: (d: Datum) => string
  /**
   * The x scale itself is easing (a zoned axis changing shape), so bars take
   * their new x and width at once instead of easing toward a moving target.
   */
  snapX?: boolean
}

export interface TransitionState {
  scene: SceneNode[]
  exitNodes: SceneNode[]
  activeTransition: ActiveTransition | null
}
