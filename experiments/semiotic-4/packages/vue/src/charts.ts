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
import { ordinaryComponent, type ChartState } from "./ordinary.js"
import type { VNode } from "vue"

export type { ChartState, ObservedMark } from "./ordinary.js"

// A component names the mount that draws it, and is marked pure where it is made,
// so a bundler keeps only the charts a page uses. Its kind is stated as a type too:
// inferred from the declared component, it is compared against every chart's request.
function component<K extends ChartKind>(kind: K, name: string, mount: ChartMounts[K]) {
  return ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>(kind, name,
    (element, inputs, changed, failed) => attachFeedChart<K>(element, mount, inputs, changed, failed))
}

// Keep declarations anchored to the public feed types when TypeScript emits
// this package independently of the optional chart-feeds implementation.
type FeedComponent<K extends ChartKind> = ReturnType<typeof ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>>
// One component for each row of the chart feeds' `frameworkCharts`.
export const Histogram: FeedComponent<"histogram"> = /* @__PURE__ */ component<"histogram">("histogram", "SemioticHistogram", mountHistogram)
export const Heatmap: FeedComponent<"heatmap"> = /* @__PURE__ */ component<"heatmap">("heatmap", "SemioticHeatmap", mountHeatmap)
export const Waterfall: FeedComponent<"waterfall"> = /* @__PURE__ */ component<"waterfall">("waterfall", "SemioticWaterfall", mountWaterfall)
export const Treemap: FeedComponent<"treemap"> = /* @__PURE__ */ component<"treemap">("treemap", "SemioticTreemap", mountTreemap)
export const BumpChart: FeedComponent<"bump"> = /* @__PURE__ */ component<"bump">("bump", "SemioticBumpChart", mountBump)
export const AreaChart: FeedComponent<"area"> = /* @__PURE__ */ component<"area">("area", "SemioticAreaChart", mountArea)
export const DifferenceChart: FeedComponent<"difference"> = /* @__PURE__ */ component<"difference">("difference", "SemioticDifferenceChart", mountDifference)
export const StackedAreaChart: FeedComponent<"stacked-area"> = /* @__PURE__ */ component<"stacked-area">("stacked-area", "SemioticStackedAreaChart", mountStackedArea)
export const MultiAxisLineChart: FeedComponent<"multi-axis-line"> = /* @__PURE__ */ component<"multi-axis-line">("multi-axis-line", "SemioticMultiAxisLineChart", mountMultiAxisLine)
export const GroupedBarChart: FeedComponent<"grouped-bar"> = /* @__PURE__ */ component<"grouped-bar">("grouped-bar", "SemioticGroupedBarChart", mountGroupedBar)
export const StackedBarChart: FeedComponent<"stacked-bar"> = /* @__PURE__ */ component<"stacked-bar">("stacked-bar", "SemioticStackedBarChart", mountStackedBar)
export const LikertChart: FeedComponent<"likert"> = /* @__PURE__ */ component<"likert">("likert", "SemioticLikertChart", mountLikert)
export const SwimlaneChart: FeedComponent<"swimlane"> = /* @__PURE__ */ component<"swimlane">("swimlane", "SemioticSwimlaneChart", mountSwimlane)
export const DotPlot: FeedComponent<"dot"> = /* @__PURE__ */ component<"dot">("dot", "SemioticDotPlot", mountDot)
export const SwarmPlot: FeedComponent<"swarm"> = /* @__PURE__ */ component<"swarm">("swarm", "SemioticSwarmPlot", mountSwarm)
export const BoxPlot: FeedComponent<"box"> = /* @__PURE__ */ component<"box">("box", "SemioticBoxPlot", mountBox)
export const ViolinPlot: FeedComponent<"violin"> = /* @__PURE__ */ component<"violin">("violin", "SemioticViolinPlot", mountViolin)
export const PieChart: FeedComponent<"pie"> = /* @__PURE__ */ component<"pie">("pie", "SemioticPieChart", mountPie)
export const DonutChart: FeedComponent<"donut"> = /* @__PURE__ */ component<"donut">("donut", "SemioticDonutChart", mountDonut)
export const GaugeChart: FeedComponent<"gauge"> = /* @__PURE__ */ component<"gauge">("gauge", "SemioticGaugeChart", mountGauge)
export const FunnelChart: FeedComponent<"funnel"> = /* @__PURE__ */ component<"funnel">("funnel", "SemioticFunnelChart", mountFunnel)
export const IntersectionChart: FeedComponent<"intersections"> = /* @__PURE__ */ component<"intersections">("intersections", "SemioticIntersectionChart", mountIntersections)
export const ParallelCoordinates: FeedComponent<"parallel-coordinates"> = /* @__PURE__ */ component<"parallel-coordinates">("parallel-coordinates", "SemioticParallelCoordinates", mountParallelCoordinates)
export const TrajectoryChart: FeedComponent<"trajectories"> = /* @__PURE__ */ component<"trajectories">("trajectories", "SemioticTrajectoryChart", mountTrajectories)
export const WeightedMatrix: FeedComponent<"weighted-matrix"> = /* @__PURE__ */ component<"weighted-matrix">("weighted-matrix", "SemioticWeightedMatrix", mountWeightedMatrix)
export const WeightedNetwork: FeedComponent<"weighted-network"> = /* @__PURE__ */ component<"weighted-network">("weighted-network", "SemioticWeightedNetwork", mountWeightedNetwork)
export const GeoFrame: FeedComponent<"geo-frame"> = /* @__PURE__ */ component<"geo-frame">("geo-frame", "SemioticGeoFrame", mountGeoFrame)
export const GeoCustomChart: FeedComponent<"geo-custom-chart"> = /* @__PURE__ */ component<"geo-custom-chart">("geo-custom-chart", "SemioticGeoCustomChart", mountGeoCustomChart)
export const ChoroplethMap: FeedComponent<"choropleth"> = /* @__PURE__ */ component<"choropleth">("choropleth", "SemioticChoroplethMap", mountChoropleth)
export const ProportionalSymbolMap: FeedComponent<"proportional-symbol-map"> = /* @__PURE__ */ component<"proportional-symbol-map">("proportional-symbol-map", "SemioticProportionalSymbolMap", mountProportionalSymbolMap)
export const FlowMap: FeedComponent<"flow-map"> = /* @__PURE__ */ component<"flow-map">("flow-map", "SemioticFlowMap", mountFlowMap)
export const TileMap: FeedComponent<"tile-map"> = /* @__PURE__ */ component<"tile-map">("tile-map", "SemioticTileMap", mountTileMap)
export const DistanceCartogram: FeedComponent<"distance-cartogram"> = /* @__PURE__ */ component<"distance-cartogram">("distance-cartogram", "SemioticDistanceCartogram", mountDistanceCartogram)
export const WordCloud: FeedComponent<"word-cloud"> = /* @__PURE__ */ component<"word-cloud">("word-cloud", "SemioticWordCloud", mountWordCloud)
export const MotifBraidChart: FeedComponent<"motif-braid"> = /* @__PURE__ */ component<"motif-braid">("motif-braid", "SemioticMotifBraidChart", mountMotifBraid)
export const DependencyForestChart: FeedComponent<"dependency-forest"> = /* @__PURE__ */ component<"dependency-forest">("dependency-forest", "SemioticDependencyForestChart", mountDependencyForest)
export const ResolutionAtlasChart: FeedComponent<"resolution-atlas"> = /* @__PURE__ */ component<"resolution-atlas">("resolution-atlas", "SemioticResolutionAtlasChart", mountResolutionAtlas)
export const BoundaryLoomChart: FeedComponent<"boundary-loom"> = /* @__PURE__ */ component<"boundary-loom">("boundary-loom", "SemioticBoundaryLoomChart", mountBoundaryLoom)
export const BubbleChart: FeedComponent<"bubble"> = /* @__PURE__ */ component<"bubble">("bubble", "SemioticBubbleChart", mountBubble)
export const QuadrantChart: FeedComponent<"quadrant"> = /* @__PURE__ */ component<"quadrant">("quadrant", "SemioticQuadrantChart", mountQuadrant)
export const CandlestickChart: FeedComponent<"candlestick"> = /* @__PURE__ */ component<"candlestick">("candlestick", "SemioticCandlestickChart", mountCandlestick)
export const RadarChart: FeedComponent<"radar"> = /* @__PURE__ */ component<"radar">("radar", "SemioticRadarChart", mountRadar)
export const ScatterplotMatrix: FeedComponent<"scatterplot-matrix"> = /* @__PURE__ */ component<"scatterplot-matrix">("scatterplot-matrix", "SemioticScatterplotMatrix", mountScatterplotMatrix)
export const TreeDiagram: FeedComponent<"tree"> = /* @__PURE__ */ component<"tree">("tree", "SemioticTreeDiagram", mountTree)
export const ChordDiagram: FeedComponent<"chord"> = /* @__PURE__ */ component<"chord">("chord", "SemioticChordDiagram", mountChord)
export const SankeyDiagram: FeedComponent<"sankey"> = /* @__PURE__ */ component<"sankey">("sankey", "SemioticSankeyDiagram", mountSankey)
export const ProcessSankey: FeedComponent<"process"> = /* @__PURE__ */ component<"process">("process", "SemioticProcessSankey", mountProcess)
export const CirclePack: FeedComponent<"circle-pack"> = /* @__PURE__ */ component<"circle-pack">("circle-pack", "SemioticCirclePack", mountCirclePack)
export const OrbitDiagram: FeedComponent<"orbit"> = /* @__PURE__ */ component<"orbit">("orbit", "SemioticOrbitDiagram", mountOrbit)

// Vue checks a generic component through its props call signature. A
// zero-argument constructor loses the row types inferred from the template.
type DrawingProps<K extends "network" | "plot", D extends object, E extends object = Record<string, unknown>> =
  FeedChartInputs<K, D, E> & {
    onChartChange?(chart: ChartHandles<D, E>[K] | null): void
    onChartState?(state: ChartState): void
    onChartError?(error: unknown): void
  }
export const Network = /* @__PURE__ */ component<"network">("network", "SemioticNetwork", mountNetwork) as unknown as
  <N extends object, E extends object>(props: DrawingProps<"network", N, E>) => VNode
export const Plot = /* @__PURE__ */ component<"plot">("plot", "SemioticPlot", mountPlot) as unknown as
  <D extends object>(props: DrawingProps<"plot", D>) => VNode
