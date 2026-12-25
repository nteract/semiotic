import {
  attachFeedChart, mountHistogram, mountHeatmap, mountWaterfall, mountTreemap, mountBump, mountArea, mountDifference,
  mountStackedArea, mountMultiAxisLine, mountGroupedBar, mountStackedBar, mountLikert, mountSwimlane, mountDot,
  mountSwarm, mountBox, mountViolin, mountPie, mountDonut, mountGauge, mountFunnel, mountIntersections,
  mountParallelCoordinates, mountTrajectories, mountWeightedMatrix, mountWeightedNetwork, mountGeoFrame,
  mountGeoCustomChart, mountChoropleth, mountProportionalSymbolMap, mountFlowMap, mountTileMap,
  mountDistanceCartogram, mountWordCloud, mountMotifBraid, mountDependencyForest, mountResolutionAtlas,
  mountBoundaryLoom, mountBubble, mountQuadrant, mountCandlestick, mountRadar, mountScatterplotMatrix, mountTree,
  mountChord, mountSankey, mountProcess, mountCirclePack, mountOrbit, mountNetwork, mountPlot,
  type ChartHandles, type ChartKind, type ChartMounts, type FeedChartInputs
} from "@semiotic-experiment/chart-feeds/framework"
import { ordinaryComponent, type ChartProps } from "./ordinary.js"

export type { ChartState, ObservedMark } from "./ordinary.js"

// A component names the mount that draws it, and is marked pure where it is made,
// so a bundler keeps only the charts a page uses. Its kind is stated as a type too:
// inferred from the declared component, it is compared against every chart's request.
function component<K extends ChartKind>(kind: K, mount: ChartMounts[K]) {
  return ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>(kind,
    (element, inputs, changed, failed) => attachFeedChart<K>(element, mount, inputs, changed, failed))
}
// Keep declarations anchored to the public feed types when TypeScript emits
// this package independently of the optional chart-feeds implementation.
type FeedComponent<K extends ChartKind> = ReturnType<typeof ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>>
// One component for each row of the chart feeds' `frameworkCharts`.
export const Histogram: FeedComponent<"histogram"> = /* @__PURE__ */ component<"histogram">("histogram", mountHistogram)
export const Heatmap: FeedComponent<"heatmap"> = /* @__PURE__ */ component<"heatmap">("heatmap", mountHeatmap)
export const Waterfall: FeedComponent<"waterfall"> = /* @__PURE__ */ component<"waterfall">("waterfall", mountWaterfall)
export const Treemap: FeedComponent<"treemap"> = /* @__PURE__ */ component<"treemap">("treemap", mountTreemap)
export const BumpChart: FeedComponent<"bump"> = /* @__PURE__ */ component<"bump">("bump", mountBump)
export const AreaChart: FeedComponent<"area"> = /* @__PURE__ */ component<"area">("area", mountArea)
export const DifferenceChart: FeedComponent<"difference"> = /* @__PURE__ */ component<"difference">("difference", mountDifference)
export const StackedAreaChart: FeedComponent<"stacked-area"> = /* @__PURE__ */ component<"stacked-area">("stacked-area", mountStackedArea)
export const MultiAxisLineChart: FeedComponent<"multi-axis-line"> = /* @__PURE__ */ component<"multi-axis-line">("multi-axis-line", mountMultiAxisLine)
export const GroupedBarChart: FeedComponent<"grouped-bar"> = /* @__PURE__ */ component<"grouped-bar">("grouped-bar", mountGroupedBar)
export const StackedBarChart: FeedComponent<"stacked-bar"> = /* @__PURE__ */ component<"stacked-bar">("stacked-bar", mountStackedBar)
export const LikertChart: FeedComponent<"likert"> = /* @__PURE__ */ component<"likert">("likert", mountLikert)
export const SwimlaneChart: FeedComponent<"swimlane"> = /* @__PURE__ */ component<"swimlane">("swimlane", mountSwimlane)
export const DotPlot: FeedComponent<"dot"> = /* @__PURE__ */ component<"dot">("dot", mountDot)
export const SwarmPlot: FeedComponent<"swarm"> = /* @__PURE__ */ component<"swarm">("swarm", mountSwarm)
export const BoxPlot: FeedComponent<"box"> = /* @__PURE__ */ component<"box">("box", mountBox)
export const ViolinPlot: FeedComponent<"violin"> = /* @__PURE__ */ component<"violin">("violin", mountViolin)
export const PieChart: FeedComponent<"pie"> = /* @__PURE__ */ component<"pie">("pie", mountPie)
export const DonutChart: FeedComponent<"donut"> = /* @__PURE__ */ component<"donut">("donut", mountDonut)
export const GaugeChart: FeedComponent<"gauge"> = /* @__PURE__ */ component<"gauge">("gauge", mountGauge)
export const FunnelChart: FeedComponent<"funnel"> = /* @__PURE__ */ component<"funnel">("funnel", mountFunnel)
export const IntersectionChart: FeedComponent<"intersections"> = /* @__PURE__ */ component<"intersections">("intersections", mountIntersections)
export const ParallelCoordinates: FeedComponent<"parallel-coordinates"> = /* @__PURE__ */ component<"parallel-coordinates">("parallel-coordinates", mountParallelCoordinates)
export const TrajectoryChart: FeedComponent<"trajectories"> = /* @__PURE__ */ component<"trajectories">("trajectories", mountTrajectories)
export const WeightedMatrix: FeedComponent<"weighted-matrix"> = /* @__PURE__ */ component<"weighted-matrix">("weighted-matrix", mountWeightedMatrix)
export const WeightedNetwork: FeedComponent<"weighted-network"> = /* @__PURE__ */ component<"weighted-network">("weighted-network", mountWeightedNetwork)
export const GeoFrame: FeedComponent<"geo-frame"> = /* @__PURE__ */ component<"geo-frame">("geo-frame", mountGeoFrame)
export const GeoCustomChart: FeedComponent<"geo-custom-chart"> = /* @__PURE__ */ component<"geo-custom-chart">("geo-custom-chart", mountGeoCustomChart)
export const ChoroplethMap: FeedComponent<"choropleth"> = /* @__PURE__ */ component<"choropleth">("choropleth", mountChoropleth)
export const ProportionalSymbolMap: FeedComponent<"proportional-symbol-map"> = /* @__PURE__ */ component<"proportional-symbol-map">("proportional-symbol-map", mountProportionalSymbolMap)
export const FlowMap: FeedComponent<"flow-map"> = /* @__PURE__ */ component<"flow-map">("flow-map", mountFlowMap)
export const TileMap: FeedComponent<"tile-map"> = /* @__PURE__ */ component<"tile-map">("tile-map", mountTileMap)
export const DistanceCartogram: FeedComponent<"distance-cartogram"> = /* @__PURE__ */ component<"distance-cartogram">("distance-cartogram", mountDistanceCartogram)
export const WordCloud: FeedComponent<"word-cloud"> = /* @__PURE__ */ component<"word-cloud">("word-cloud", mountWordCloud)
export const MotifBraidChart: FeedComponent<"motif-braid"> = /* @__PURE__ */ component<"motif-braid">("motif-braid", mountMotifBraid)
export const DependencyForestChart: FeedComponent<"dependency-forest"> = /* @__PURE__ */ component<"dependency-forest">("dependency-forest", mountDependencyForest)
export const ResolutionAtlasChart: FeedComponent<"resolution-atlas"> = /* @__PURE__ */ component<"resolution-atlas">("resolution-atlas", mountResolutionAtlas)
export const BoundaryLoomChart: FeedComponent<"boundary-loom"> = /* @__PURE__ */ component<"boundary-loom">("boundary-loom", mountBoundaryLoom)
export const BubbleChart: FeedComponent<"bubble"> = /* @__PURE__ */ component<"bubble">("bubble", mountBubble)
export const QuadrantChart: FeedComponent<"quadrant"> = /* @__PURE__ */ component<"quadrant">("quadrant", mountQuadrant)
export const CandlestickChart: FeedComponent<"candlestick"> = /* @__PURE__ */ component<"candlestick">("candlestick", mountCandlestick)
export const RadarChart: FeedComponent<"radar"> = /* @__PURE__ */ component<"radar">("radar", mountRadar)
export const ScatterplotMatrix: FeedComponent<"scatterplot-matrix"> = /* @__PURE__ */ component<"scatterplot-matrix">("scatterplot-matrix", mountScatterplotMatrix)
export const TreeDiagram: FeedComponent<"tree"> = /* @__PURE__ */ component<"tree">("tree", mountTree)
export const ChordDiagram: FeedComponent<"chord"> = /* @__PURE__ */ component<"chord">("chord", mountChord)
export const SankeyDiagram: FeedComponent<"sankey"> = /* @__PURE__ */ component<"sankey">("sankey", mountSankey)
export const ProcessSankey: FeedComponent<"process"> = /* @__PURE__ */ component<"process">("process", mountProcess)
export const CirclePack: FeedComponent<"circle-pack"> = /* @__PURE__ */ component<"circle-pack">("circle-pack", mountCirclePack)
export const OrbitDiagram: FeedComponent<"orbit"> = /* @__PURE__ */ component<"orbit">("orbit", mountOrbit)

// The same component accepts a different row type at each JSX call site.
type Props<K extends "network" | "plot", D extends object, E extends object = Record<string, unknown>> =
  ChartProps<FeedChartInputs<K, D, E>, ChartHandles<D, E>[K]>
export const Network = /* @__PURE__ */ component<"network">("network", mountNetwork) as <N extends object, E extends object>(
  props: Props<"network", N, E>) => ReturnType<FeedComponent<"network">>
export const Plot = /* @__PURE__ */ component<"plot">("plot", mountPlot) as <D extends object>(
  props: Props<"plot", D>) => ReturnType<FeedComponent<"plot">>
