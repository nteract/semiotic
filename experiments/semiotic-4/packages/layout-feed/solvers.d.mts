import type { CandleFrame, CandlestickRow } from "./candlestick-view.mjs"
import type { MatrixBarTrace } from "@semiotic-experiment/host-core/core/semantic.js"

export type Point = [number, number]
export interface SeriesRow { id: string; values: number[]; x?: number }
export interface SeriesMatrix { series: string[]; rows: SeriesRow[] }
export interface Sample { id: string; value: number }
export interface Samples {
  groups: { id: string; samples: Sample[] }[]
  orientation?: "vertical" | "horizontal" | "radial"
  /** Fixed bounds shared across groups. Must include every sample. */
  valueExtent?: [number, number]
}
export interface BoxSamples extends Samples {
  showOutliers?: boolean
  outlierRadius?: number
  /** Pixels reserved at each end of the value scale. Defaults to zero. */
  inset?: number
}
export interface Location { id: string; position: Point; value: number }
export interface Graph {
  nodes: string[]
  edges: { id: string; source: string; target: string; weight?: number }[]
}
export interface GaugeData {
  rows: [Sample]
  domain?: Point
  /** Degrees clockwise, centered on twelve o'clock. Defaults to 180. */
  sweep?: number
  /** Band thickness as a fraction of the radius. Defaults to 0.3. */
  arcWidth?: number
  /** Pixel radius at the track and fill ends, capped to fit the arc. */
  cornerRadius?: number
  showNeedle?: boolean
  /** Six-digit hex color. Defaults to the theme text color. */
  needleColor?: string
  centerLabel?: string
  /** Reference positions use the same domain as the reading. */
  annotations?: { value: number; label: string; type?: "tick" | "needle"; color?: string }[]
}
export type SolverRequest = { plot: { width: number; height: number } } & (
  | { chart: "bump" | "area" | "difference" | "multi-axis-line" | "radar"; data: SeriesMatrix }
  | { chart: "scatterplot-matrix"; data: { series: string[]; rows: (SeriesRow & { category?: string })[] } }
  | { chart: "stacked-area" | "likert"; data: SeriesMatrix & { normalize?: boolean } }
  | { chart: "stacked-bar"; data: SeriesMatrix & { barTraces?: MatrixBarTrace[]; normalize?: boolean; orientation?: "horizontal" | "vertical" } }
  | { chart: "grouped-bar"; data: SeriesMatrix & { groupPadding?: number; barTraces?: MatrixBarTrace[]; orientation?: "horizontal" | "vertical" } }
  | { chart: "swimlane"; data: SeriesMatrix }
  | { chart: "bubble"; data: { rows: { id: string; x: number; y: number; size: number; category?: string }[]; maxRadius?: number } }
  | { chart: "quadrant"; data: {
      rows: { id: string; x: number; y: number; category?: string }[]
      threshold?: Point
      quadrants?: { topLeft?: string; topRight?: string; bottomLeft?: string; bottomRight?: string }
      centerLines?: boolean
      pointRadius?: number
    } }
  | { chart: "candlestick"; data: CandlestickRow[] | CandleFrame }
  | { chart: "dot" | "swarm"; data: Samples & { radius?: number } }
  | { chart: "box"; data: BoxSamples }
  | { chart: "violin"; data: Samples & { bandwidth?: number; bins?: number; showIQR?: boolean; ridge?: number } }
  | { chart: "pie"; data: { rows: Sample[] } }
  | { chart: "funnel"; data: { rows: Sample[]; orientation?: "vertical" | "horizontal" } }
  | { chart: "donut"; data: { rows: Sample[]; innerRatio?: number } }
  | { chart: "gauge"; data: GaugeData }
  | { chart: "choropleth"; data: { id: string; rings: Point[][]; value: number }[] }
  | { chart: "proportional-symbol-map"; data: Location[] }
  | { chart: "flow-map"; data: { id: string; from: Point; to: Point }[] }
  | { chart: "distance-cartogram"; data: { origin: Point; rows: Location[] } }
  | { chart: "tile-map"; data: { center: Point; zoom: number } }
  | { chart: "word-cloud"; data: { id: string; text: string; weight: number; width: number; height: number; fontSize: number }[] }
  | { chart: "motif-braid"; data: { id: string; states: string[] }[] }
  | { chart: "dependency-forest"; data: Graph }
  | { chart: "resolution-atlas" | "boundary-loom"; data: Graph & { thresholds: number[] } }
)
export type SolverMark = { role: string; key: string[] } & (
  | { shape: "point"; x: number; y: number; radius: number }
  | { shape: "path"; points: Point[]; closed: boolean }
  | { shape: "polygon"; rings: Point[][] }
  | { shape: "rect"; x: number; y: number; width: number; height: number }
  | { shape: "sector"; center: Point; inner: number; outer: number; start: number; end: number }
  | { shape: "text"; center: Point; text: string; size: number; width: number; height: number }
)
export interface SolverScene {
  version: 1
  width: number
  height: number
  marks: SolverMark[]
  gauge?: {
    cornerRadius: number
    needle: number
    needleColor: string | null
    hub: number
    valueY: number
    valueSize: number
    caption: string | null
    captionSize: number
    annotations: { value: number; label: string; color: string | null; needle: boolean; from: Point; to: Point; at: Point; anchor: "start" | "middle" | "end"; size: number }[]
  }
  scales: { id: string; domain: Point; range: Point }[]
  readings: Record<string, unknown>[]
}
export function loadChartSolvers(source?: URL | string | WebAssembly.Module | BufferSource): Promise<{
  solve(request: SolverRequest): SolverScene
  dispose(): void
}>
