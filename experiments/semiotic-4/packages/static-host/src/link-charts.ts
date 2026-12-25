import { linkViews as join, type Legend, type LinkedView, type LinkOptions as SharedOptions } from "@semiotic-experiment/host-core/core/link-charts.js"
import { loadContinuity } from "./runtime.js"
import type { StaticWasmSource } from "./types.js"

export type { CrossHighlight, Legend, LinkBrush, LinkCheckpoint, LinkedChart, LinkedLegend, LinkedReading, LinkedView, LinkOrigin, LinkState } from "@semiotic-experiment/host-core/core/link-charts.js"
export interface LinkOptions extends SharedOptions {
  /** Where the engine that holds the record index is loaded from. Left out, it is the packaged one. */
  source?: StaticWasmSource
}

/** Join views with this package's own record index. */
export function linkViews(scope: string, views: Record<string, LinkedView>, options: LinkOptions, legends: Map<string, Legend>) {
  return join(scope, views, options, legends, () => loadContinuity(scope, options.source))
}

/**
 * Link charts that draw the same records: a mark hovered, focused or pinned
 * in one is highlighted in the others, and the records inside one view's
 * brush are kept in every view while the rest are washed out.
 */
export function linkCharts(scope: string, views: Record<string, LinkedView>, options: LinkOptions = {}) {
  return linkViews(scope, views, options, new Map())
}
