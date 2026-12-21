import type { SemanticScene } from "./dist/semantic.js"
import type { SolverRequest, SolverScene } from "./solvers.mjs"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest } from "./chart-frame.mjs"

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
export interface MountedSolverRequest<K extends MountedSolverKey> extends ChartFrameRequest {
  /** Fit the inner plot after measuring axis and legend margins. Swarms need a fixed packing width. */
  fitWidth?: K extends Exclude<SeriesKey, "pie" | "donut" | "funnel"> | "dot" | "box" | "violin" ? boolean : never
  /** Highlight a named series without filtering its peers or changing the scale. */
  legendInteraction?: K extends SeriesKey ? "highlight" : never
  plot?: { width: number; height: number }
  data: MountedSolverData<K>
  title?: string
  description?: string
  animation?: false
}
export type MountedSolverSnapshot<K extends MountedSolverKey> = SolverScene & {
  chart: K
  sourceRevision: number
  data: MountedSolverData<K>
}
export interface MountedSolverChart<K extends MountedSolverKey> extends ChartFrameHandle<MountedSolverData<K>> {
  snapshot(): MountedSolverSnapshot<K>
  contributorFrame?(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  /** Replace the frame with a newly solved one. */
  push(data: MountedSolverData<K>): MountedSolverSnapshot<K>
  reset(data: MountedSolverData<K>): MountedSolverSnapshot<K>
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}
type Mount<K extends MountedSolverKey> = (container: HTMLElement, request: MountedSolverRequest<K>,
  options?: ChartFrameOptions & { source?: string | URL | WebAssembly.Module | BufferSource }) => Promise<MountedSolverChart<K>>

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
