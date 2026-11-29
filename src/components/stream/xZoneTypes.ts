/**
 * A zoned x-axis: consecutive spans of the axis that share the plot width by
 * weight, not by span, so a short span (the last few minutes) can be given
 * room next to a long one (the past day).
 *
 * Types only. The implementation loads with the bar chart plugin.
 */
import type { AxisLineStyle } from "./xyFrameAxisTypes"

/** One bin size, or a ladder of sizes the chart picks from by pixel width. */
export type BinSizeSpec = number | readonly number[]

export interface XZone {
  /**
   * Where the zone ends, in x units (epoch ms on a time axis). Each zone
   * starts where the previous one ends; the first starts at the axis start,
   * and a zone without `to` runs to the axis end.
   */
  to?: number
  /** Drawn at the zone's top-left, and reported on each bin's datum as `zone`. */
  label?: string
  /** Relative width among the zones in view. Defaults to the zone's visible span. */
  weight?: number
  /** Smallest share of the plot width while in view. @default 0.15 */
  minShare?: number
  /**
   * Give this zone room: `true` takes 0.6 of the plot width, a number between
   * 0 and 1 that share. The other zones give way.
   */
  focus?: boolean | number
  /** Bin size, or ladder, for bars in this zone. Defaults to the chart's `binSize`. */
  binSize?: BinSizeSpec
  /** The line at the zone's start: `false` hides it, an object styles it. */
  separator?: boolean | AxisLineStyle
  /** Draw `label` in the plot. Set `false` to draw your own from `scales.xZones`. @default true */
  showLabel?: boolean
}

/** A zone as laid out: its visible span and where it sits in the plot. */
export interface ResolvedXZone {
  /** Position in the `xZones` prop. */
  index: number
  label?: string
  /** Visible span in x units, clipped to the axis. */
  from: number
  to: number
  /** Left edge and width in plot px, whichever way the axis runs. */
  x: number
  width: number
  /** Share of the plot width, 0–1. */
  share: number
  focused: boolean
  /** The bin size in use for this zone's bars. */
  binSize?: number
}

/**
 * One bin as a bar chart drew it, for callers drawing on top of the bars
 * (a peak marker, an edge along the tops): its span after a sliver at a zone
 * edge was merged into its neighbour, and its plotted value.
 */
export interface ResolvedXBin {
  /** Span in x units. */
  start: number
  end: number
  /** The plotted value: the bar's top, across every stacked category. */
  value: number
  /** Rows aggregated into the bin. */
  count: number
  /** The zone the bin belongs to: its label, or its position in `xZones`. */
  zone?: string | number
  /** Each stacked category's value, when the chart stacks by `categoryAccessor`. */
  categories?: Readonly<Record<string, number>>
}

/** Frame props for a zoned bar chart. */
export interface XZoneFrameProps {
  /** Split the x-axis into zones that share the width by weight. Bar charts only. */
  xZones?: readonly XZone[]
  /**
   * With a ladder `binSize`: the narrowest a bin may be drawn, in px. The
   * chart uses the smallest size at least this wide. @default 20
   */
  minBarWidth?: number
  /** How rows in one bin combine: summed (default) or averaged. */
  binAggregation?: "sum" | "mean"
}
