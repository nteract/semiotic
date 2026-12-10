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
import type { IntroTimed } from "./introPlan"
import type { IntroPlot } from "./pipelineTransitionTypes"

export type OrdinalPrevPosition = TransitionOpacity & IntroTimed & {
  x: number
  y: number
  w?: number
  h?: number
  r?: number
  startAngle?: number
  endAngle?: number
  innerRadius?: number
  outerRadius?: number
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
  /** Plot height, for an intro schedule and a travel scale. */
  height?: number
  /** Supplies the duration, or the travel scale, of an intro with no duration of its own. */
  transition?: IntroPlot["transition"]
}

/** What seeding an intro decided. */
export interface OrdinalIntroSeed {
  /** A plot-wide reveal: no mark moves and the frame wipes the plot in. */
  reveal: boolean
  /** The intro's duration, when a schedule or a travel scale sets it. */
  duration?: number
}
