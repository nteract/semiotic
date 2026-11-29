import type { ReactNode } from "react"
import type { ScaleLinear } from "d3-scale"
import type { ResolvedXBin, ResolvedXZone } from "./xZoneTypes"

// The scales and contexts the graphics callbacks (`foregroundGraphics`,
// `backgroundGraphics`, `interactiveGraphics`) receive. Re-exported from `./types`.

/**
 * Note: when xScaleType="time", the x scale is a d3.scaleTime at runtime
 * (domain returns Date objects, ticks() returns Date[]). It is typed as
 * ScaleLinear for compatibility — use valueOf() when comparing domain values.
 */
export interface StreamScales {
  x: ScaleLinear<number, number>
  y: ScaleLinear<number, number>
  /** The zones of a zoned x-axis as laid out, left to right. */
  xZones?: readonly ResolvedXZone[]
  /**
   * The bins a bar chart drew, left to right, when it plans its bins: with
   * `xZones`, a `binSize` ladder or mean aggregation.
   */
  xBins?: readonly ResolvedXBin[]
}

/**
 * Context handed to a `foregroundGraphics` / `backgroundGraphics` callback. The
 * function form receives the frame's **resolved scales** alongside `size` +
 * `margin`, so bespoke SVG overlays anchor to the same scales the chart drew
 * (instead of re-deriving them from extents by hand and risking drift). `scales`
 * is `null` before the first layout pass — fall back to your own mapping then.
 * This is the HOC analogue of what custom layouts get via `ctx.scales`.
 *
 * Generic over the scale shape: XY frames pass {@link StreamScales} (`{x, y}`),
 * the ordinal frame passes its `{o, r, projection}` scales.
 */
export interface FrameGraphicsContext<S = StreamScales> {
  size: number[]
  margin: { top: number; right: number; bottom: number; left: number }
  scales: S | null
}

/** A foreground/background graphics value: static SVG, or a function of the
 *  frame's geometry + resolved scales. */
export type FrameGraphicsProp<S = StreamScales> = ReactNode | ((ctx: FrameGraphicsContext<S>) => ReactNode)

/**
 * Context handed to an `interactiveGraphics` callback: the same `size`,
 * `margin`, and resolved `scales` a `foregroundGraphics` callback receives, plus `pointerToPlot`, which
 * maps a pointer event into plot coordinates (origin at the plot's top-left,
 * the space the callback draws in) so a control can invert a scale directly.
 */
export interface InteractiveGraphicsContext<S = StreamScales> extends FrameGraphicsContext<S> {
  pointerToPlot: (event: { clientX: number; clientY: number }) => { x: number; y: number } | null
}

/** Interactive SVG (sliders, draggable markers) layered above the chart:
 *  static SVG, or a function of {@link InteractiveGraphicsContext}. */
export type InteractiveGraphicsProp<S = StreamScales> = ReactNode | ((ctx: InteractiveGraphicsContext<S>) => ReactNode)
