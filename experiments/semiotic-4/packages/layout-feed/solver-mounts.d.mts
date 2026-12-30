import type { AnimationOptions, AnimationController, AnimationSource, TransitionOptions } from "@semiotic-experiment/host-core/animation.js"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { SolverRequest, SolverScene } from "./solvers.mjs"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export type * from "./chart-frame.mjs"

type NativeData<K, T = SolverRequest> = T extends { chart: infer Name; data: infer D }
  ? K extends Name ? D : never
  : never
type Word = Omit<NativeData<"word-cloud">[number], "width" | "height"> &
  ({ width: number; height: number } | { width?: never; height?: never })
export type MountedSolverKey = "bump" | "area" | "difference" | "stacked-area" | "multi-axis-line" | "grouped-bar" | "stacked-bar" | "likert" | "swimlane" | "dot" | "swarm" | "box" | "violin" | "pie" | "donut" | "gauge" | "funnel" | "choropleth" | "proportional-symbol-map" | "flow-map" | "tile-map" | "distance-cartogram" | "word-cloud" | "motif-braid" | "dependency-forest" | "resolution-atlas" | "boundary-loom"
export type MountedSolverData<K extends MountedSolverKey> = K extends "word-cloud" ? Word[] : NativeData<K>
type SeriesKey = "bump" | "area" | "difference" | "stacked-area" | "multi-axis-line" |
  "grouped-bar" | "stacked-bar" | "likert" | "swimlane" | "pie" | "donut" | "funnel"
/** One easing curve for every vertex of the solved geometry. */
export type SolverAnimation = boolean | (Pick<AnimationOptions, "stale" | "texture"> & {
  transition?: boolean | (Pick<TransitionOptions, "durationMs" | "delayMs" | "easing"> & {
    enter?: "fade" | "none"
    exit?: "fade" | "none"
  })
})
export type FlowAnimation = boolean | (Exclude<SolverAnimation, boolean> & Pick<AnimationOptions, "flow">)
export interface MountedSolverRequest<K extends MountedSolverKey> extends ChartFrameRequest {
  /** Fit the inner plot after measuring axis and legend margins. Swarms need a fixed packing width. */
  fitWidth?: K extends Exclude<SeriesKey, "pie" | "donut" | "funnel"> | "dot" | "box" | "violin" ? boolean : never
  /**
   * `{ interaction: "highlight" }` brings a named series forward without
   * filtering its peers or changing the scale. `{ interaction: "filter" }`
   * takes a series out of the drawing, which is solved again from the ones
   * that are left. A difference chart needs both of its series, so it takes
   * `"highlight"` only, and a chart with no series takes neither.
   */
  legend?: boolean | (K extends SeriesKey ? { interaction?: "highlight" | (K extends "difference" ? never : "filter"); draw?: boolean } : never)
  plot?: { width: number; height: number }
  data: MountedSolverData<K>
  title?: TitleRequest
  description?: string
  animation?: K extends "flow-map" ? FlowAnimation : SolverAnimation
}
export type MountedSolverSnapshot<K extends MountedSolverKey> = SolverScene & {
  chart: K
  sourceRevision: number
  data: MountedSolverData<K>
}
export interface TransitionHandle {
  readonly animation?: Pick<AnimationController, "ready" | "finished" | "transitioning" | "onTransitionEnd" |
    "replay" | "setPaused" | "paused" | "setReducedMotion" | "error">
  readonly presentationError?: unknown
}
export interface TransitionOptionsForMount<A = SolverAnimation> {
  animation?: A
  animationSource?: AnimationSource
}
export interface MountedSolverChart<K extends MountedSolverKey> extends ChartFrameHandle<MountedSolverData<K>>, TransitionHandle {
  snapshot(): MountedSolverSnapshot<K>
  contributorFrame?(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  /** Replace the frame with a newly solved one. */
  push(data: MountedSolverData<K>): MountedSolverSnapshot<K>
  reset(data: MountedSolverData<K>): MountedSolverSnapshot<K>
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  /**
   * With a legend that filters: hide exactly these series, or none. Names the
   * data does not have are passed over, and hiding every series is refused.
   * Returns the names now hidden, which `state().hidden` also reports.
   */
  hide?(names: readonly string[] | ReadonlySet<string> | null): string[]
  dispose(): void
}
type Mount<K extends MountedSolverKey> = (container: HTMLElement, request: MountedSolverRequest<K>,
  options?: ChartFrameOptions & {
    source?: string | URL | WebAssembly.Module | BufferSource
    animation?: MountedSolverRequest<K>["animation"]
    animationSource?: AnimationSource
  }) => Promise<MountedSolverChart<K>>

import type { GeoFrameHandle, GeoLayerOptions, GeoFrameOptions, GeoSnapshot, GeoData, GeoView } from "./geo-frame.mjs"

type GeoInput<K extends MountedSolverKey> =
  K extends "choropleth" ? NonNullable<GeoData["areas"]> :
  K extends "proportional-symbol-map" ? NonNullable<GeoData["points"]> :
  K extends "flow-map" ? NonNullable<GeoData["lines"]> :
  K extends "tile-map" ? GeoView : MountedSolverData<K>
type MapRequest<K extends MountedSolverKey> = Omit<MountedSolverRequest<K>, "data"> &
  { geo: GeoLayerOptions; data: GeoInput<K> }
type MapHandle<K extends MountedSolverKey> = Omit<GeoFrameHandle, "push" | "reset"> & {
  push(data: GeoInput<K>): GeoSnapshot
  reset(data: GeoInput<K>): GeoSnapshot
}
type MapMount<K extends MountedSolverKey> = {
  (container: HTMLElement, request: MapRequest<K>, options?: GeoFrameOptions): Promise<MapHandle<K>>
  (container: HTMLElement, request: MountedSolverRequest<K>, options?: GeoFrameOptions): Promise<MountedSolverChart<K>>
  (container: HTMLElement, request: MountedSolverRequest<K> | MapRequest<K>, options?: GeoFrameOptions):
    Promise<MountedSolverChart<K> | MapHandle<K>>
}

export const mountBump: Mount<"bump">
export const mountArea: Mount<"area">
export const mountDifference: Mount<"difference">
export const mountStackedArea: Mount<"stacked-area">
export const mountMultiAxisLine: Mount<"multi-axis-line">
export const mountGroupedBar: Mount<"grouped-bar">
export const mountStackedBar: Mount<"stacked-bar">
export const mountLikert: Mount<"likert">
export const mountSwimlane: Mount<"swimlane">
export const mountDot: Mount<"dot">
export const mountSwarm: Mount<"swarm">
export const mountBox: Mount<"box">
export const mountViolin: Mount<"violin">
export const mountPie: Mount<"pie">
export const mountDonut: Mount<"donut">
export const mountGauge: Mount<"gauge">
export const mountFunnel: Mount<"funnel">
export const mountChoropleth: MapMount<"choropleth">
export const mountProportionalSymbolMap: MapMount<"proportional-symbol-map">
export const mountFlowMap: MapMount<"flow-map">
export const mountTileMap: MapMount<"tile-map">
export const mountDistanceCartogram: MapMount<"distance-cartogram">
export const mountWordCloud: Mount<"word-cloud">
export const mountMotifBraid: Mount<"motif-braid">
export const mountDependencyForest: Mount<"dependency-forest">
export const mountResolutionAtlas: Mount<"resolution-atlas">
export const mountBoundaryLoom: Mount<"boundary-loom">
