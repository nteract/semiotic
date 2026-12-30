import type { linkViews, LinkedView, LinkOptions as SharedOptions } from "@semiotic-experiment/host-core/core/link-charts.js"
import type { createLinkedDashboard as sharedDashboard, LinkedDashboardOptions } from "@semiotic-experiment/host-core/core/linked-dashboard.js"

export type { CrossHighlight, LinkBrush, LinkCheckpoint, LinkedChart, LinkedLegend, LinkedReading, LinkedView, LinkOrigin, LinkState } from "@semiotic-experiment/host-core/core/link-charts.js"
export type { LinkMatch, LinkRelation, LinkStyle, LinkStyles } from "@semiotic-experiment/host-core/core/highlight-layer.js"
export type { GridLayout, GridPanel, LinkedDashboardOptions } from "@semiotic-experiment/host-core/core/linked-dashboard.js"

export interface LinkOptions extends SharedOptions {
  /** Where the record index is loaded from. Left out, it is the packaged one. */
  source?: URL | string | WebAssembly.Module | BufferSource
}

/**
 * Link charts that draw the same records: a mark hovered, focused or pinned
 * in one is highlighted in the others, and the records inside one view's
 * brush are kept in every view while the rest are washed out.
 */
export function linkCharts(scope: string, views: Record<string, LinkedView>, options?: LinkOptions): ReturnType<typeof linkViews>

/**
 * Own the contents of one dashboard container. Build fresh chart mounts in
 * the detached root and register each with keep as soon as it is created.
 * A failed build or link leaves the previous mounts and checkpoints live.
 */
export function createLinkedDashboard(container: HTMLElement, options?: LinkedDashboardOptions): ReturnType<typeof sharedDashboard<LinkOptions>>

import type { BinTrace, CountRequest, Sample } from "./count.mjs"
import type { CountViewOptions, mountCountChart } from "./count-view.mjs"

type BinPanel<C = CountRequest> = C extends CountRequest
  ? Omit<C, "data" | "idField" | "capacity" | "animation"> & { unit: string } : never
export interface BinDashboardRequest {
  scope: string
  revision: number
  idField: string
  data: Sample[]
  views: Record<string, BinPanel>
}
export interface BinDashboardSnapshot {
  scope: string
  revision: number
  views: Record<string, BinTrace>
}
export function createBinDashboard(container: HTMLElement, options?: LinkedDashboardOptions): {
  replace(request: BinDashboardRequest, presentation?: Record<string, CountViewOptions>): Promise<{
    links: Awaited<ReturnType<typeof linkCharts>>
    views: Record<string, { chart: Awaited<ReturnType<typeof mountCountChart>> }>
    snapshot(): BinDashboardSnapshot
    recordsOf(view: string, markId: string): (string | number)[]
  }>
  dispose(): void
}
