import { attachFeedChart, type ChartHandles, type ChartKind, type FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
import { ordinaryComponent } from "./ordinary.js"

export type { ChartState, ObservedMark } from "./ordinary.js"

function component<K extends ChartKind>(kind: K, name: string) {
  return ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>(kind, name,
    (element, inputs, changed, failed) => attachFeedChart(element, kind, inputs, changed, failed))
}

// Keep declarations anchored to the public feed types when TypeScript emits
// this package independently of the optional chart-feeds implementation.
type FeedComponent<K extends ChartKind> = ReturnType<typeof ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>>
// One component for each row of the chart feeds' `frameworkCharts`.
export const Histogram: FeedComponent<"histogram"> = component("histogram", "SemioticHistogram")
export const Heatmap: FeedComponent<"heatmap"> = component("heatmap", "SemioticHeatmap")
export const Waterfall: FeedComponent<"waterfall"> = component("waterfall", "SemioticWaterfall")
export const Treemap: FeedComponent<"treemap"> = component("treemap", "SemioticTreemap")
export const BumpChart: FeedComponent<"bump"> = component("bump", "SemioticBumpChart")
export const AreaChart: FeedComponent<"area"> = component("area", "SemioticAreaChart")
export const DifferenceChart: FeedComponent<"difference"> = component("difference", "SemioticDifferenceChart")
export const StackedAreaChart: FeedComponent<"stacked-area"> = component("stacked-area", "SemioticStackedAreaChart")
export const MultiAxisLineChart: FeedComponent<"multi-axis-line"> = component("multi-axis-line", "SemioticMultiAxisLineChart")
export const GroupedBarChart: FeedComponent<"grouped-bar"> = component("grouped-bar", "SemioticGroupedBarChart")
export const StackedBarChart: FeedComponent<"stacked-bar"> = component("stacked-bar", "SemioticStackedBarChart")
export const LikertChart: FeedComponent<"likert"> = component("likert", "SemioticLikertChart")
export const SwimlaneChart: FeedComponent<"swimlane"> = component("swimlane", "SemioticSwimlaneChart")
export const DotPlot: FeedComponent<"dot"> = component("dot", "SemioticDotPlot")
export const SwarmPlot: FeedComponent<"swarm"> = component("swarm", "SemioticSwarmPlot")
export const BoxPlot: FeedComponent<"box"> = component("box", "SemioticBoxPlot")
export const ViolinPlot: FeedComponent<"violin"> = component("violin", "SemioticViolinPlot")
export const PieChart: FeedComponent<"pie"> = component("pie", "SemioticPieChart")
export const DonutChart: FeedComponent<"donut"> = component("donut", "SemioticDonutChart")
export const GaugeChart: FeedComponent<"gauge"> = component("gauge", "SemioticGaugeChart")
export const FunnelChart: FeedComponent<"funnel"> = component("funnel", "SemioticFunnelChart")
export const IntersectionChart: FeedComponent<"intersections"> = component("intersections", "SemioticIntersectionChart")
export const ParallelCoordinates: FeedComponent<"parallel-coordinates"> = component("parallel-coordinates", "SemioticParallelCoordinates")
export const TrajectoryChart: FeedComponent<"trajectories"> = component("trajectories", "SemioticTrajectoryChart")
export const WeightedMatrix: FeedComponent<"weighted-matrix"> = component("weighted-matrix", "SemioticWeightedMatrix")
export const WeightedNetwork: FeedComponent<"weighted-network"> = component("weighted-network", "SemioticWeightedNetwork")
export const GeoFrame: FeedComponent<"geo-frame"> = component("geo-frame", "SemioticGeoFrame")
export const GeoCustomChart: FeedComponent<"geo-custom-chart"> = component("geo-custom-chart", "SemioticGeoCustomChart")
export const ChoroplethMap: FeedComponent<"choropleth"> = component("choropleth", "SemioticChoroplethMap")
export const ProportionalSymbolMap: FeedComponent<"proportional-symbol-map"> = component("proportional-symbol-map", "SemioticProportionalSymbolMap")
export const FlowMap: FeedComponent<"flow-map"> = component("flow-map", "SemioticFlowMap")
export const TileMap: FeedComponent<"tile-map"> = component("tile-map", "SemioticTileMap")
export const DistanceCartogram: FeedComponent<"distance-cartogram"> = component("distance-cartogram", "SemioticDistanceCartogram")
export const WordCloud: FeedComponent<"word-cloud"> = component("word-cloud", "SemioticWordCloud")
export const MotifBraidChart: FeedComponent<"motif-braid"> = component("motif-braid", "SemioticMotifBraidChart")
export const DependencyForestChart: FeedComponent<"dependency-forest"> = component("dependency-forest", "SemioticDependencyForestChart")
export const ResolutionAtlasChart: FeedComponent<"resolution-atlas"> = component("resolution-atlas", "SemioticResolutionAtlasChart")
export const BoundaryLoomChart: FeedComponent<"boundary-loom"> = component("boundary-loom", "SemioticBoundaryLoomChart")
export const BubbleChart: FeedComponent<"bubble"> = component("bubble", "SemioticBubbleChart")
export const QuadrantChart: FeedComponent<"quadrant"> = component("quadrant", "SemioticQuadrantChart")
export const CandlestickChart: FeedComponent<"candlestick"> = component("candlestick", "SemioticCandlestickChart")
export const RadarChart: FeedComponent<"radar"> = component("radar", "SemioticRadarChart")
export const ScatterplotMatrix: FeedComponent<"scatterplot-matrix"> = component("scatterplot-matrix", "SemioticScatterplotMatrix")
export const TreeDiagram: FeedComponent<"tree"> = component("tree", "SemioticTreeDiagram")
export const ChordDiagram: FeedComponent<"chord"> = component("chord", "SemioticChordDiagram")
export const SankeyDiagram: FeedComponent<"sankey"> = component("sankey", "SemioticSankeyDiagram")
export const CirclePack: FeedComponent<"circle-pack"> = component("circle-pack", "SemioticCirclePack")
export const OrbitDiagram: FeedComponent<"orbit"> = component("orbit", "SemioticOrbitDiagram")
export const Network: FeedComponent<"network"> = component("network", "SemioticNetwork")
export const Plot: FeedComponent<"plot"> = component("plot", "SemioticPlot")
