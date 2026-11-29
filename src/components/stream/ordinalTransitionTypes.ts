/**
 * Shared types for ordinal pipeline transitions.
 *
 * Kept apart from the engine and the intro synthesizer so both can import
 * them without a cycle, and so the eager store can name them type-only.
 */
import type { OrdinalChartType, OrdinalSceneNode } from "./ordinalTypes"
import type { Style } from "./types"
import type { Datum } from "../charts/shared/datumTypes"
import type { ActiveTransition, TransitionOpacity } from "./pipelineTransitionUtils"

export type OrdinalPrevPosition = TransitionOpacity & {
  x: number
  y: number
  w?: number
  h?: number
  r?: number
  startAngle?: number
  endAngle?: number
  innerRadius?: number
  outerRadius?: number
  /** Intro only: the mark's place in the stagger order, 0 (first) to 1 (last). */
  u?: number
  /**
   * Intro only: a mark with no identity fades in. This is the style it was
   * built with, put back untouched when the intro ends: a renderer default
   * (a connector's half-strength stroke) lives in the absence of a value, so
   * writing a final opacity would change how the mark paints.
   */
  fade?: Style
  /** The style the fade last wrote, to notice a restyle that replaced it. */
  written?: Style
  /** A fading symbol also grows to this size from zero. */
  size?: number
}

/** What the engine needs from the store. */
export interface OrdinalTransitionContext {
  /** Category and value of a datum, for node identity. */
  getO: (d: Datum) => string
  getR: (d: Datum) => number
  /**
   * Finish every mark at its target. The store hands over its own copy of
   * `snapSceneTargets`: importing it here would split that module out of the
   * chunk every ordinal chart loads up front.
   */
  snap: (scene: OrdinalSceneNode[]) => void
}

export interface OrdinalTransitionState {
  scene: OrdinalSceneNode[]
  exitNodes: OrdinalSceneNode[]
  activeTransition: ActiveTransition | null
}

/** Where the first scene's marks grow from. */
export interface OrdinalIntroGeometry {
  /** Pixel position of zero on the value axis. */
  baseline: number
  projection: "vertical" | "horizontal" | "radial"
  chartType: OrdinalChartType
  /** Plot width; funnel bars grow from its center. */
  width: number
}
