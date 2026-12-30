import type { FlowAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest } from "./chart-frame.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ReadingBindings, ReadingFact } from "@semiotic-experiment/host-core/core/marks.js"
import type { SolverMark, Point } from "./solvers.mjs"

type Plot = { width: number; height: number }
type Source = string | URL | WebAssembly.Module | BufferSource
type Observation = { id: string; label?: string; value?: number | null }
export type GeoArea = Observation & ({ rings: Point[][]; polygons?: never } | { polygons: Point[][][]; rings?: never })
export type GeoPoint = Observation & ({ position: Point; lon?: never; lat?: never } | { lon: number; lat: number; position?: never })
type Endpoint = string | Point
export type GeoLine = Observation & { via?: Endpoint[] } & (
  | { from: Endpoint; to: Endpoint } | { source: Endpoint; target: Endpoint }
)
export interface GeoFeatures {
  type: "FeatureCollection"
  features: readonly {
    type: "Feature"
    id?: string | number
    properties?: Record<string, unknown> | null
    geometry: { type: "Polygon" | "MultiPolygon"; coordinates: number[][][] | number[][][][] }
  }[]
}
export function geoAreas(features: GeoFeatures, values?: { id: string; value: number }[]): GeoArea[]
export interface GeoData {
  areas?: GeoArea[] | GeoFeatures
  points?: GeoPoint[]
  lines?: GeoLine[]
}
export interface GeoView { center: Point; zoom: number }
/** Equal Earth and Natural Earth show one world around a meridian, 0 unless given.
 * An orthographic globe turns to face the center of its view. */
export type GeoProjection = "mercator" | "equirectangular" | "equalEarth" | "naturalEarth" | "orthographic" | "albersUsa"
  | { type: "equalEarth" | "naturalEarth"; meridian?: number }
  | { type: "mercator" | "equirectangular" | "orthographic" | "albersUsa"; meridian?: never }
export interface GeoRequest {
  plot?: Plot
  title?: string
  data?: GeoData
  projection?: GeoProjection
  /** Draw lines of longitude and latitude behind the records. */
  graticule?: boolean
  view?: GeoView
  fitPadding?: number
  tiles?: boolean
  /** Switch to radial costs along initial bearings. */
  origin?: Point
}
export interface GeoFrameRequest extends GeoRequest, ChartFrameRequest {
  description?: string
  pointLabels?: boolean
  zoomable?: boolean
  tileURL?: string
  tileAttribution?: string
  animation?: FlowAnimation
}
export interface GeoFrameOptions extends ChartFrameOptions, TransitionOptionsForMount<FlowAnimation> { source?: Source }
export interface GeoReading {
  id: string
  label: string
  layer: "points" | "areas" | "lines"
  value: number | null
  cells: [string, number | string | null]
  detail: string
  shape: SemanticScene<string>["table"]["rows"][number]["shape"]
  bindings: ReadingBindings
}
export interface GeoSource {
  points: (Required<Observation> & { position: Point })[]
  lines: (Required<Observation> & { from: Endpoint; to: Endpoint; via: Endpoint[] })[]
  areas: (Required<Observation> & { polygons: Point[][][] })[]
}
export type GeoNode = { id: string } & (
  | { shape: "point"; x: number; y: number; radius: number }
  | { shape: "path"; points: Point[]; stroke: number }
  | { shape: "polygon"; rings: Point[][] }
)
export interface GeoLayoutContext<C> extends GeoSource {
  nodes: GeoNode[]
  dimensions: Plot
  view: GeoView
  scales: { project(position: Point): Point | null; invert(pixel: Point): Point | null }
  config: C
}
export type GeoCustomLayout<C = unknown> = (context: GeoLayoutContext<C>) => { nodes: GeoNode[] }
export type GeoCustomRequest<C = unknown> = Omit<GeoFrameRequest, "origin"> & {
  /** Fixed nodes use plot pixels. Use a callback to recompute them when the camera moves. */
  layout: GeoCustomLayout<C> | "identity" | { nodes: GeoNode[] }
  layoutConfig?: C
}
export function mountGeoCustomChart<C = unknown>(container: HTMLElement, request: GeoCustomRequest<C>,
  options?: GeoFrameOptions): Promise<GeoFrameHandle>

export interface GeoSnapshot extends Plot {
  version: 1
  chart: "geo-frame"
  projection: GeoProjection | "distance"
  sourceRevision: number
  data: GeoSource
  origin?: Point
  view: GeoView | null
  tiles: Extract<SolverMark, { shape: "rect" }>[]
  marks: (SolverMark & { id?: string; stroke?: number })[]
  rows: GeoReading[]
  scales: { id: string; domain: Point; range: Point }[]
}
export interface GeoFrameOwner {
  snapshot(): GeoSnapshot
  push(patch: GeoData & { remove?: string[] }): GeoSnapshot
  reset(data: GeoData): GeoSnapshot
  resize(plot: Plot): GeoSnapshot
  /** Null for a place this map does not show, such as the far side of a globe. */
  project(position: Point): Point | null
  invert(pixel: Point): Point | null
  fit(): GeoSnapshot
  setView(view: GeoView): GeoSnapshot
  /** Redraw the same records on another map. Fits them unless you give a view. */
  setProjection(projection: GeoProjection, view?: GeoView): GeoSnapshot
  pan(dx: number, dy: number): GeoSnapshot
  zoomBy(delta: number, anchor?: Point): GeoSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  semanticFrames(): { version: 1; origin: "declared"; layers: { id: string; facts: ReadingFact[] }[]
    matches: { frame: string; layers: string[] }[] }
  readingMarks(): { id: string; members: string[]; bindings: ReadingBindings }[]
  dispose(): void
}
export type GeoFrameHandle = GeoFrameOwner & TransitionHandle & ChartFrameHandle<GeoData> & {
  subscribeView(listener: (view: GeoView) => void): () => void
}
export type GeoLayerOptions = Pick<GeoFrameRequest, "view" | "fitPadding" | "projection" | "graticule" | "tiles" |
  "pointLabels" | "zoomable" | "tileURL" | "tileAttribution"> & { context?: GeoData }
export function createGeoFrame(request?: GeoRequest, options?: { source?: Source }): Promise<GeoFrameOwner>
export function mountGeoFrame(container: HTMLElement, request?: GeoFrameRequest, options?: GeoFrameOptions): Promise<GeoFrameHandle>
