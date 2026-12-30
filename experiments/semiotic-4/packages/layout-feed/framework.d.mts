import type * as charts from "./charts.mjs"

// The mounts an adapter attaches, beside the function that attaches them.
export * from "./charts.mjs"
import type { ChartState } from "./chart-frame.mjs"

export type { AnimationSource, AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
export type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
export type { ChartAnswerLayer, ChartReading, ChartState, ObservedMark } from "./chart-frame.mjs"

/** The mount that draws each kind. `frameworkCharts` lists the same rows, with each component's name. */
type Row = Record<string, unknown>
export interface ChartMounts<D extends object = Row, E extends object = Row> {
  histogram: typeof charts.mountHistogram
  heatmap: typeof charts.mountHeatmap
  waterfall: typeof charts.mountWaterfall
  treemap: typeof charts.mountTreemap
  bump: typeof charts.mountBump
  area: typeof charts.mountArea
  difference: typeof charts.mountDifference
  "stacked-area": typeof charts.mountStackedArea
  "multi-axis-line": typeof charts.mountMultiAxisLine
  "grouped-bar": typeof charts.mountGroupedBar
  "stacked-bar": typeof charts.mountStackedBar
  likert: typeof charts.mountLikert
  swimlane: typeof charts.mountSwimlane
  dot: typeof charts.mountDot
  swarm: typeof charts.mountSwarm
  box: typeof charts.mountBox
  violin: typeof charts.mountViolin
  pie: typeof charts.mountPie
  donut: typeof charts.mountDonut
  gauge: typeof charts.mountGauge
  funnel: typeof charts.mountFunnel
  "intersections": typeof charts.mountIntersections
  "parallel-coordinates": typeof charts.mountParallelCoordinates
  "trajectories": typeof charts.mountTrajectories
  "weighted-matrix": typeof charts.mountWeightedMatrix
  "weighted-network": typeof charts.mountWeightedNetwork
  "geo-frame": typeof charts.mountGeoFrame
  "geo-custom-chart": typeof charts.mountGeoCustomChart
  choropleth: typeof charts.mountChoropleth
  "proportional-symbol-map": typeof charts.mountProportionalSymbolMap
  "flow-map": typeof charts.mountFlowMap
  "tile-map": typeof charts.mountTileMap
  "distance-cartogram": typeof charts.mountDistanceCartogram
  "word-cloud": typeof charts.mountWordCloud
  "motif-braid": typeof charts.mountMotifBraid
  "dependency-forest": typeof charts.mountDependencyForest
  "resolution-atlas": typeof charts.mountResolutionAtlas
  "boundary-loom": typeof charts.mountBoundaryLoom
  bubble: typeof charts.mountBubble
  quadrant: typeof charts.mountQuadrant
  candlestick: typeof charts.mountCandlestick
  radar: typeof charts.mountRadar
  "scatterplot-matrix": typeof charts.mountScatterplotMatrix
  tree: typeof charts.mountTree
  chord: typeof charts.mountChord
  sankey: typeof charts.mountSankey
  process: typeof charts.mountProcess
  "circle-pack": typeof charts.mountCirclePack
  orbit: typeof charts.mountOrbit
  network: typeof charts.mountNetwork<D, E>
  plot: typeof charts.mountPlot<D>
}

export type ChartKind = keyof ChartMounts
/** The request each kind's mount reads. */
export type ChartRequests<D extends object = Row, E extends object = Row> = { [K in ChartKind]: NonNullable<Parameters<ChartMounts<D, E>[K]>[1]> }
/** The handle each kind's mount resolves with. */
export type ChartHandles<D extends object = Row, E extends object = Row> = { [K in ChartKind]: Awaited<ReturnType<ChartMounts<D, E>[K]>> }

/** The mount options an adapter may be given as inputs. */
type Told = "renderer" | "source" | "viewSource" | "animation" | "animationSource" | "tooltip" | "format" | "nodeLabel" | "annotations"
type Options<K extends ChartKind> = NonNullable<Parameters<ChartMounts[K]>[2]>
type DataOf<R> = R extends { data?: infer D } ? D : never
/** A request whose data may arrive as the `data` input instead. */
type Loose<R> = R extends { data: infer D } ? Omit<R, "data"> & { data?: D } : R

/**
 * What a chart is attached with: its request, its data when that travels
 * beside the request, and the mount options its kind takes.
 */
export type FeedChartInputs<K extends ChartKind, D extends object = Row, E extends object = Row> = Pick<Options<K>, Extract<keyof Options<K>, Told>> & {
  request?: Loose<ChartRequests<D, E>[K]>
  data?: DataOf<ChartRequests<D, E>[K]>
}

/** `[kind, mount, component]` for every chart an adapter offers. */
export const frameworkCharts: readonly (readonly [kind: ChartKind, mount: `mount${string}`, component: string])[]

/**
 * Mount a chart in a surface of its own inside `element`, with the mount that
 * draws its kind. `changed` hears the handle once the chart is ready and null
 * when it is detached; `failed` hears a refused mount. `onChange` hears
 * `state()` after each change of it. Returns the function that detaches the chart.
 */
export function attachFeedChart<K extends ChartKind, D extends object = Row, E extends object = Row>(
  element: HTMLElement,
  mount: ChartMounts<D, E>[K],
  inputs: FeedChartInputs<K, D, E> & { onChange?(state: ChartState): void },
  changed?: (chart: ChartHandles<D, E>[K] | null) => void,
  failed?: (error: unknown) => void
): () => void
