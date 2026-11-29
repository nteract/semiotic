/**
 * What a non-standard x scale tells the axis about itself.
 *
 * A scale built by a chart plugin (a zoned scale, for example) carries this
 * under a symbol, so the shared axis, overlay, and static renderers can ask
 * for its ticks and chrome without importing the plugin's code.
 */
import type { ReactNode } from "react"
import type { ResolvedXZone } from "./xZoneTypes"

export const X_SCALE_EXTENSION = Symbol.for("semiotic.xScaleExtension")

export interface XScaleChromeOptions {
  /** Plot height in px. */
  height: number
  /** Draw zone labels (the frame hides them with the axes). */
  labels: boolean
  /** Literal colors for a standalone SVG, where theme variables do not resolve. */
  colors?: { separator?: string; label?: string }
}

export interface XScaleExtension {
  /** The zones as laid out, left to right. */
  zones: readonly ResolvedXZone[]
  /**
   * Tick values that respect each zone's own width. A `count` is shared out
   * among the zones by width; without one, each zone is ticked as its own
   * short axis. `calendar` asks for date-aligned ticks.
   */
  ticks(count: number | undefined, calendar: boolean): number[]
  /** Separators and labels drawn in plot coordinates. */
  chrome(options: XScaleChromeOptions): ReactNode
}

/** The extension a scale carries, if any. */
export function xScaleExtension(scale: unknown): XScaleExtension | undefined {
  return scale
    ? (scale as { [X_SCALE_EXTENSION]?: XScaleExtension })[X_SCALE_EXTENSION]
    : undefined
}
