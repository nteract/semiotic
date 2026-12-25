import { Component, input } from "@angular/core"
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
import { OrdinaryChart } from "./ordinary.js"
import type { ChartAttachment } from "./framework-types.js"

export type { ChartState, ObservedMark } from "./ordinary.js"

type Row = Record<string, unknown>
type FeedAttachment<K extends ChartKind, D extends object = Row, E extends object = Row> = ChartAttachment<FeedChartInputs<K, D, E>, ChartHandles<D, E>[K]>

// A component names the mount that draws it, so an application carries only the charts it uses.
function feed<K extends ChartKind, D extends object = Row, E extends object = Row>(mount: ChartMounts<D, E>[K]): FeedAttachment<K, D, E> {
  return (element, inputs, changed, failed) => attachFeedChart<K, D, E>(element, mount, inputs, changed, failed)
}

// One component for each row of the chart feeds' `frameworkCharts`. A chart
// that can be drawn as SVG as well as on Canvas takes a `renderer`.
@Component({ selector: "semiotic-histogram", standalone: true, template: '<div #host data-semiotic-chart="histogram"></div>' })
export class Histogram extends OrdinaryChart<FeedChartInputs<"histogram">, ChartHandles["histogram"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"histogram"> = feed<"histogram">(mountHistogram)
}

@Component({ selector: "semiotic-heatmap", standalone: true, template: '<div #host data-semiotic-chart="heatmap"></div>' })
export class Heatmap extends OrdinaryChart<FeedChartInputs<"heatmap">, ChartHandles["heatmap"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"heatmap"> = feed<"heatmap">(mountHeatmap)
}

@Component({ selector: "semiotic-waterfall", standalone: true, template: '<div #host data-semiotic-chart="waterfall"></div>' })
export class Waterfall extends OrdinaryChart<FeedChartInputs<"waterfall">, ChartHandles["waterfall"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"waterfall"> = feed<"waterfall">(mountWaterfall)
}

@Component({ selector: "semiotic-treemap", standalone: true, template: '<div #host data-semiotic-chart="treemap"></div>' })
export class Treemap extends OrdinaryChart<FeedChartInputs<"treemap">, ChartHandles["treemap"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"treemap"> = feed<"treemap">(mountTreemap)
}

@Component({ selector: "semiotic-bump", standalone: true, template: '<div #host data-semiotic-chart="bump"></div>' })
export class BumpChart extends OrdinaryChart<FeedChartInputs<"bump">, ChartHandles["bump"]> {
  protected readonly attach: FeedAttachment<"bump"> = feed<"bump">(mountBump)
}

@Component({ selector: "semiotic-area", standalone: true, template: '<div #host data-semiotic-chart="area"></div>' })
export class AreaChart extends OrdinaryChart<FeedChartInputs<"area">, ChartHandles["area"]> {
  protected readonly attach: FeedAttachment<"area"> = feed<"area">(mountArea)
}

@Component({ selector: "semiotic-difference", standalone: true, template: '<div #host data-semiotic-chart="difference"></div>' })
export class DifferenceChart extends OrdinaryChart<FeedChartInputs<"difference">, ChartHandles["difference"]> {
  protected readonly attach: FeedAttachment<"difference"> = feed<"difference">(mountDifference)
}

@Component({ selector: "semiotic-stacked-area", standalone: true, template: '<div #host data-semiotic-chart="stacked-area"></div>' })
export class StackedAreaChart extends OrdinaryChart<FeedChartInputs<"stacked-area">, ChartHandles["stacked-area"]> {
  protected readonly attach: FeedAttachment<"stacked-area"> = feed<"stacked-area">(mountStackedArea)
}

@Component({ selector: "semiotic-multi-axis-line", standalone: true, template: '<div #host data-semiotic-chart="multi-axis-line"></div>' })
export class MultiAxisLineChart extends OrdinaryChart<FeedChartInputs<"multi-axis-line">, ChartHandles["multi-axis-line"]> {
  protected readonly attach: FeedAttachment<"multi-axis-line"> = feed<"multi-axis-line">(mountMultiAxisLine)
}

@Component({ selector: "semiotic-grouped-bar", standalone: true, template: '<div #host data-semiotic-chart="grouped-bar"></div>' })
export class GroupedBarChart extends OrdinaryChart<FeedChartInputs<"grouped-bar">, ChartHandles["grouped-bar"]> {
  protected readonly attach: FeedAttachment<"grouped-bar"> = feed<"grouped-bar">(mountGroupedBar)
}

@Component({ selector: "semiotic-stacked-bar", standalone: true, template: '<div #host data-semiotic-chart="stacked-bar"></div>' })
export class StackedBarChart extends OrdinaryChart<FeedChartInputs<"stacked-bar">, ChartHandles["stacked-bar"]> {
  protected readonly attach: FeedAttachment<"stacked-bar"> = feed<"stacked-bar">(mountStackedBar)
}

@Component({ selector: "semiotic-likert", standalone: true, template: '<div #host data-semiotic-chart="likert"></div>' })
export class LikertChart extends OrdinaryChart<FeedChartInputs<"likert">, ChartHandles["likert"]> {
  protected readonly attach: FeedAttachment<"likert"> = feed<"likert">(mountLikert)
}

@Component({ selector: "semiotic-swimlane", standalone: true, template: '<div #host data-semiotic-chart="swimlane"></div>' })
export class SwimlaneChart extends OrdinaryChart<FeedChartInputs<"swimlane">, ChartHandles["swimlane"]> {
  protected readonly attach: FeedAttachment<"swimlane"> = feed<"swimlane">(mountSwimlane)
}

@Component({ selector: "semiotic-dot", standalone: true, template: '<div #host data-semiotic-chart="dot"></div>' })
export class DotPlot extends OrdinaryChart<FeedChartInputs<"dot">, ChartHandles["dot"]> {
  protected readonly attach: FeedAttachment<"dot"> = feed<"dot">(mountDot)
}

@Component({ selector: "semiotic-swarm", standalone: true, template: '<div #host data-semiotic-chart="swarm"></div>' })
export class SwarmPlot extends OrdinaryChart<FeedChartInputs<"swarm">, ChartHandles["swarm"]> {
  protected readonly attach: FeedAttachment<"swarm"> = feed<"swarm">(mountSwarm)
}

@Component({ selector: "semiotic-box", standalone: true, template: '<div #host data-semiotic-chart="box"></div>' })
export class BoxPlot extends OrdinaryChart<FeedChartInputs<"box">, ChartHandles["box"]> {
  protected readonly attach: FeedAttachment<"box"> = feed<"box">(mountBox)
}

@Component({ selector: "semiotic-violin", standalone: true, template: '<div #host data-semiotic-chart="violin"></div>' })
export class ViolinPlot extends OrdinaryChart<FeedChartInputs<"violin">, ChartHandles["violin"]> {
  protected readonly attach: FeedAttachment<"violin"> = feed<"violin">(mountViolin)
}

@Component({ selector: "semiotic-pie", standalone: true, template: '<div #host data-semiotic-chart="pie"></div>' })
export class PieChart extends OrdinaryChart<FeedChartInputs<"pie">, ChartHandles["pie"]> {
  protected readonly attach: FeedAttachment<"pie"> = feed<"pie">(mountPie)
}

@Component({ selector: "semiotic-donut", standalone: true, template: '<div #host data-semiotic-chart="donut"></div>' })
export class DonutChart extends OrdinaryChart<FeedChartInputs<"donut">, ChartHandles["donut"]> {
  protected readonly attach: FeedAttachment<"donut"> = feed<"donut">(mountDonut)
}

@Component({ selector: "semiotic-gauge", standalone: true, template: '<div #host data-semiotic-chart="gauge"></div>' })
export class GaugeChart extends OrdinaryChart<FeedChartInputs<"gauge">, ChartHandles["gauge"]> {
  protected readonly attach: FeedAttachment<"gauge"> = feed<"gauge">(mountGauge)
}

@Component({ selector: "semiotic-funnel", standalone: true, template: '<div #host data-semiotic-chart="funnel"></div>' })
export class FunnelChart extends OrdinaryChart<FeedChartInputs<"funnel">, ChartHandles["funnel"]> {
  protected readonly attach: FeedAttachment<"funnel"> = feed<"funnel">(mountFunnel)
}

@Component({ selector: "semiotic-intersections", standalone: true, template: '<div #host data-semiotic-chart="intersections"></div>' })
export class IntersectionChart extends OrdinaryChart<FeedChartInputs<"intersections">, ChartHandles["intersections"]> {
  protected readonly attach: FeedAttachment<"intersections"> = feed<"intersections">(mountIntersections)
}

@Component({ selector: "semiotic-parallel-coordinates", standalone: true, template: '<div #host data-semiotic-chart="parallel-coordinates"></div>' })
export class ParallelCoordinates extends OrdinaryChart<FeedChartInputs<"parallel-coordinates">, ChartHandles["parallel-coordinates"]> {
  protected readonly attach: FeedAttachment<"parallel-coordinates"> = feed<"parallel-coordinates">(mountParallelCoordinates)
}

@Component({ selector: "semiotic-trajectories", standalone: true, template: '<div #host data-semiotic-chart="trajectories"></div>' })
export class TrajectoryChart extends OrdinaryChart<FeedChartInputs<"trajectories">, ChartHandles["trajectories"]> {
  protected readonly attach: FeedAttachment<"trajectories"> = feed<"trajectories">(mountTrajectories)
}

@Component({ selector: "semiotic-weighted-matrix", standalone: true, template: '<div #host data-semiotic-chart="weighted-matrix"></div>' })
export class WeightedMatrix extends OrdinaryChart<FeedChartInputs<"weighted-matrix">, ChartHandles["weighted-matrix"]> {
  protected readonly attach: FeedAttachment<"weighted-matrix"> = feed<"weighted-matrix">(mountWeightedMatrix)
}

@Component({ selector: "semiotic-weighted-network", standalone: true, template: '<div #host data-semiotic-chart="weighted-network"></div>' })
export class WeightedNetwork extends OrdinaryChart<FeedChartInputs<"weighted-network">, ChartHandles["weighted-network"]> {
  protected readonly attach: FeedAttachment<"weighted-network"> = feed<"weighted-network">(mountWeightedNetwork)
}

@Component({ selector: "semiotic-geo-frame", standalone: true, template: '<div #host data-semiotic-chart="geo-frame"></div>' })
export class GeoFrame extends OrdinaryChart<FeedChartInputs<"geo-frame">, ChartHandles["geo-frame"]> {
  protected readonly attach: FeedAttachment<"geo-frame"> = feed<"geo-frame">(mountGeoFrame)
}

@Component({ selector: "semiotic-geo-custom-chart", standalone: true, template: '<div #host data-semiotic-chart="geo-custom-chart"></div>' })
export class GeoCustomChart extends OrdinaryChart<FeedChartInputs<"geo-custom-chart">, ChartHandles["geo-custom-chart"]> {
  protected readonly attach: FeedAttachment<"geo-custom-chart"> = feed<"geo-custom-chart">(mountGeoCustomChart)
}

@Component({ selector: "semiotic-choropleth", standalone: true, template: '<div #host data-semiotic-chart="choropleth"></div>' })
export class ChoroplethMap extends OrdinaryChart<FeedChartInputs<"choropleth">, ChartHandles["choropleth"]> {
  protected readonly attach: FeedAttachment<"choropleth"> = feed<"choropleth">(mountChoropleth)
}

@Component({ selector: "semiotic-proportional-symbol-map", standalone: true, template: '<div #host data-semiotic-chart="proportional-symbol-map"></div>' })
export class ProportionalSymbolMap extends OrdinaryChart<FeedChartInputs<"proportional-symbol-map">, ChartHandles["proportional-symbol-map"]> {
  protected readonly attach: FeedAttachment<"proportional-symbol-map"> = feed<"proportional-symbol-map">(mountProportionalSymbolMap)
}

@Component({ selector: "semiotic-flow-map", standalone: true, template: '<div #host data-semiotic-chart="flow-map"></div>' })
export class FlowMap extends OrdinaryChart<FeedChartInputs<"flow-map">, ChartHandles["flow-map"]> {
  protected readonly attach: FeedAttachment<"flow-map"> = feed<"flow-map">(mountFlowMap)
}

@Component({ selector: "semiotic-tile-map", standalone: true, template: '<div #host data-semiotic-chart="tile-map"></div>' })
export class TileMap extends OrdinaryChart<FeedChartInputs<"tile-map">, ChartHandles["tile-map"]> {
  protected readonly attach: FeedAttachment<"tile-map"> = feed<"tile-map">(mountTileMap)
}

@Component({ selector: "semiotic-distance-cartogram", standalone: true, template: '<div #host data-semiotic-chart="distance-cartogram"></div>' })
export class DistanceCartogram extends OrdinaryChart<FeedChartInputs<"distance-cartogram">, ChartHandles["distance-cartogram"]> {
  protected readonly attach: FeedAttachment<"distance-cartogram"> = feed<"distance-cartogram">(mountDistanceCartogram)
}

@Component({ selector: "semiotic-word-cloud", standalone: true, template: '<div #host data-semiotic-chart="word-cloud"></div>' })
export class WordCloud extends OrdinaryChart<FeedChartInputs<"word-cloud">, ChartHandles["word-cloud"]> {
  protected readonly attach: FeedAttachment<"word-cloud"> = feed<"word-cloud">(mountWordCloud)
}

@Component({ selector: "semiotic-motif-braid", standalone: true, template: '<div #host data-semiotic-chart="motif-braid"></div>' })
export class MotifBraidChart extends OrdinaryChart<FeedChartInputs<"motif-braid">, ChartHandles["motif-braid"]> {
  protected readonly attach: FeedAttachment<"motif-braid"> = feed<"motif-braid">(mountMotifBraid)
}

@Component({ selector: "semiotic-dependency-forest", standalone: true, template: '<div #host data-semiotic-chart="dependency-forest"></div>' })
export class DependencyForestChart extends OrdinaryChart<FeedChartInputs<"dependency-forest">, ChartHandles["dependency-forest"]> {
  protected readonly attach: FeedAttachment<"dependency-forest"> = feed<"dependency-forest">(mountDependencyForest)
}

@Component({ selector: "semiotic-resolution-atlas", standalone: true, template: '<div #host data-semiotic-chart="resolution-atlas"></div>' })
export class ResolutionAtlasChart extends OrdinaryChart<FeedChartInputs<"resolution-atlas">, ChartHandles["resolution-atlas"]> {
  protected readonly attach: FeedAttachment<"resolution-atlas"> = feed<"resolution-atlas">(mountResolutionAtlas)
}

@Component({ selector: "semiotic-boundary-loom", standalone: true, template: '<div #host data-semiotic-chart="boundary-loom"></div>' })
export class BoundaryLoomChart extends OrdinaryChart<FeedChartInputs<"boundary-loom">, ChartHandles["boundary-loom"]> {
  protected readonly attach: FeedAttachment<"boundary-loom"> = feed<"boundary-loom">(mountBoundaryLoom)
}

@Component({ selector: "semiotic-bubble", standalone: true, template: '<div #host data-semiotic-chart="bubble"></div>' })
export class BubbleChart extends OrdinaryChart<FeedChartInputs<"bubble">, ChartHandles["bubble"]> {
  protected readonly attach: FeedAttachment<"bubble"> = feed<"bubble">(mountBubble)
}

@Component({ selector: "semiotic-quadrant", standalone: true, template: '<div #host data-semiotic-chart="quadrant"></div>' })
export class QuadrantChart extends OrdinaryChart<FeedChartInputs<"quadrant">, ChartHandles["quadrant"]> {
  protected readonly attach: FeedAttachment<"quadrant"> = feed<"quadrant">(mountQuadrant)
}

@Component({ selector: "semiotic-candlestick", standalone: true, template: '<div #host data-semiotic-chart="candlestick"></div>' })
export class CandlestickChart extends OrdinaryChart<FeedChartInputs<"candlestick">, ChartHandles["candlestick"]> {
  protected readonly attach: FeedAttachment<"candlestick"> = feed<"candlestick">(mountCandlestick)
}

@Component({ selector: "semiotic-radar", standalone: true, template: '<div #host data-semiotic-chart="radar"></div>' })
export class RadarChart extends OrdinaryChart<FeedChartInputs<"radar">, ChartHandles["radar"]> {
  protected readonly attach: FeedAttachment<"radar"> = feed<"radar">(mountRadar)
}

@Component({ selector: "semiotic-scatterplot-matrix", standalone: true, template: '<div #host data-semiotic-chart="scatterplot-matrix"></div>' })
export class ScatterplotMatrix extends OrdinaryChart<FeedChartInputs<"scatterplot-matrix">, ChartHandles["scatterplot-matrix"]> {
  protected readonly attach: FeedAttachment<"scatterplot-matrix"> = feed<"scatterplot-matrix">(mountScatterplotMatrix)
}

@Component({ selector: "semiotic-tree", standalone: true, template: '<div #host data-semiotic-chart="tree"></div>' })
export class TreeDiagram extends OrdinaryChart<FeedChartInputs<"tree">, ChartHandles["tree"]> {
  protected readonly attach: FeedAttachment<"tree"> = feed<"tree">(mountTree)
}

@Component({ selector: "semiotic-chord", standalone: true, template: '<div #host data-semiotic-chart="chord"></div>' })
export class ChordDiagram extends OrdinaryChart<FeedChartInputs<"chord">, ChartHandles["chord"]> {
  protected readonly attach: FeedAttachment<"chord"> = feed<"chord">(mountChord)
}

@Component({ selector: "semiotic-sankey", standalone: true, template: '<div #host data-semiotic-chart="sankey"></div>' })
export class SankeyDiagram extends OrdinaryChart<FeedChartInputs<"sankey">, ChartHandles["sankey"]> {
  protected readonly attach: FeedAttachment<"sankey"> = feed<"sankey">(mountSankey)
}

@Component({ selector: "semiotic-process", standalone: true, template: '<div #host data-semiotic-chart="process"></div>' })
export class ProcessSankey extends OrdinaryChart<FeedChartInputs<"process">, ChartHandles["process"]> {
  protected readonly attach: FeedAttachment<"process"> = feed<"process">(mountProcess)
}

@Component({ selector: "semiotic-circle-pack", standalone: true, template: '<div #host data-semiotic-chart="circle-pack"></div>' })
export class CirclePack extends OrdinaryChart<FeedChartInputs<"circle-pack">, ChartHandles["circle-pack"]> {
  protected readonly attach: FeedAttachment<"circle-pack"> = feed<"circle-pack">(mountCirclePack)
}

@Component({ selector: "semiotic-orbit", standalone: true, template: '<div #host data-semiotic-chart="orbit"></div>' })
export class OrbitDiagram extends OrdinaryChart<FeedChartInputs<"orbit">, ChartHandles["orbit"]> {
  protected readonly attach: FeedAttachment<"orbit"> = feed<"orbit">(mountOrbit)
}

@Component({ selector: "semiotic-network", standalone: true, template: '<div #host data-semiotic-chart="network"></div>' })
export class Network<N extends object = Row, E extends object = Row> extends OrdinaryChart<FeedChartInputs<"network", N, E>, ChartHandles<N, E>["network"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"network", N, E> = feed<"network", N, E>(mountNetwork)
}

@Component({ selector: "semiotic-plot", standalone: true, template: '<div #host data-semiotic-chart="plot"></div>' })
export class Plot<D extends object = Row> extends OrdinaryChart<FeedChartInputs<"plot", D>, ChartHandles<D>["plot"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"plot", D> = feed<"plot", D>(mountPlot)
}
