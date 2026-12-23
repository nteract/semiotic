import { attachFeedChart, type ChartHandles, type ChartKind, type FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
import { ordinaryComponent, type ChartProps } from "./ordinary.js"

export type { ChartState, ObservedMark } from "./ordinary.js"

function component<K extends ChartKind>(kind: K) {
  return ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>(kind,
    (element, inputs, changed, failed) => attachFeedChart(element, kind, inputs, changed, failed))
}
// Keep declarations anchored to the public feed types when TypeScript emits
// this package independently of the optional chart-feeds implementation.
type FeedComponent<K extends ChartKind> = ReturnType<typeof ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>>
// One component for each row of the chart feeds' `frameworkCharts`.
export const Histogram: FeedComponent<"histogram"> = component("histogram")
export const Heatmap: FeedComponent<"heatmap"> = component("heatmap")
export const Waterfall: FeedComponent<"waterfall"> = component("waterfall")
export const Treemap: FeedComponent<"treemap"> = component("treemap")
export const BumpChart: FeedComponent<"bump"> = component("bump")
export const AreaChart: FeedComponent<"area"> = component("area")
export const DifferenceChart: FeedComponent<"difference"> = component("difference")
export const StackedAreaChart: FeedComponent<"stacked-area"> = component("stacked-area")
export const MultiAxisLineChart: FeedComponent<"multi-axis-line"> = component("multi-axis-line")
export const GroupedBarChart: FeedComponent<"grouped-bar"> = component("grouped-bar")
export const StackedBarChart: FeedComponent<"stacked-bar"> = component("stacked-bar")
export const LikertChart: FeedComponent<"likert"> = component("likert")
export const SwimlaneChart: FeedComponent<"swimlane"> = component("swimlane")
export const DotPlot: FeedComponent<"dot"> = component("dot")
export const SwarmPlot: FeedComponent<"swarm"> = component("swarm")
export const BoxPlot: FeedComponent<"box"> = component("box")
export const ViolinPlot: FeedComponent<"violin"> = component("violin")
export const PieChart: FeedComponent<"pie"> = component("pie")
export const DonutChart: FeedComponent<"donut"> = component("donut")
export const GaugeChart: FeedComponent<"gauge"> = component("gauge")
export const FunnelChart: FeedComponent<"funnel"> = component("funnel")
export const IntersectionChart: FeedComponent<"intersections"> = component("intersections")
export const ParallelCoordinates: FeedComponent<"parallel-coordinates"> = component("parallel-coordinates")
export const TrajectoryChart: FeedComponent<"trajectories"> = component("trajectories")
export const WeightedMatrix: FeedComponent<"weighted-matrix"> = component("weighted-matrix")
export const WeightedNetwork: FeedComponent<"weighted-network"> = component("weighted-network")
export const GeoFrame: FeedComponent<"geo-frame"> = component("geo-frame")
export const GeoCustomChart: FeedComponent<"geo-custom-chart"> = component("geo-custom-chart")
export const ChoroplethMap: FeedComponent<"choropleth"> = component("choropleth")
export const ProportionalSymbolMap: FeedComponent<"proportional-symbol-map"> = component("proportional-symbol-map")
export const FlowMap: FeedComponent<"flow-map"> = component("flow-map")
export const TileMap: FeedComponent<"tile-map"> = component("tile-map")
export const DistanceCartogram: FeedComponent<"distance-cartogram"> = component("distance-cartogram")
export const WordCloud: FeedComponent<"word-cloud"> = component("word-cloud")
export const MotifBraidChart: FeedComponent<"motif-braid"> = component("motif-braid")
export const DependencyForestChart: FeedComponent<"dependency-forest"> = component("dependency-forest")
export const ResolutionAtlasChart: FeedComponent<"resolution-atlas"> = component("resolution-atlas")
export const BoundaryLoomChart: FeedComponent<"boundary-loom"> = component("boundary-loom")
export const BubbleChart: FeedComponent<"bubble"> = component("bubble")
export const QuadrantChart: FeedComponent<"quadrant"> = component("quadrant")
export const CandlestickChart: FeedComponent<"candlestick"> = component("candlestick")
export const RadarChart: FeedComponent<"radar"> = component("radar")
export const ScatterplotMatrix: FeedComponent<"scatterplot-matrix"> = component("scatterplot-matrix")
export const TreeDiagram: FeedComponent<"tree"> = component("tree")
export const ChordDiagram: FeedComponent<"chord"> = component("chord")
export const SankeyDiagram: FeedComponent<"sankey"> = component("sankey")
export const CirclePack: FeedComponent<"circle-pack"> = component("circle-pack")
export const OrbitDiagram: FeedComponent<"orbit"> = component("orbit")

// The same component accepts a different row type at each JSX call site.
type Props<K extends "network" | "plot", D extends object, E extends object = Record<string, unknown>> =
  ChartProps<FeedChartInputs<K, D, E>, ChartHandles<D, E>[K]>
export const Network = component("network") as <N extends object, E extends object>(
  props: Props<"network", N, E>) => ReturnType<FeedComponent<"network">>
export const Plot = component("plot") as <D extends object>(
  props: Props<"plot", D>) => ReturnType<FeedComponent<"plot">>
