import type { Datum } from "../../charts/shared/datumTypes"
import type { StreamChartType, StreamLayout, SceneNode } from "../types"
import type { StreamRendererFn } from "../renderers/types"
import type { XYSceneContext } from "../xySceneBuilders/types"
import type { BarSceneResult } from "../xySceneBuilders/barScene"
import type { HoverData } from "../../realtime/types"
import type { PipelineStore } from "../PipelineStore"
import type { LegendValue } from "../../types/legendTypes"
import type { ScaleLinear } from "d3-scale"
import type { ResolvedXBin, ResolvedXZone } from "../xZoneTypes"
import type { PlannedBin } from "../xySceneBuilders/barBins"

/**
 * Register XY scene + canvas plugins with a value import of the plugin.
 * `package.json` has `"sideEffects": false`, so a bare
 * `import "./linePlugin"` may be dropped by consumer bundlers.
 *
 * Chart HOCs register only the plugin they need. Direct StreamXYFrame
 * users should import the matching plugin or call
 * {@link registerBuiltInXYPlugins} from `semiotic/xy`.
 */
export type XYSceneBuildResult = SceneNode[] | BarSceneResult

export type XYSceneBuilder = (
  ctx: XYSceneContext,
  data: Datum[],
  layout: StreamLayout,
) => XYSceneBuildResult

/**
 * Chart-specific multi-series hover (for example every bar in a histogram
 * column). When present it replaces the frame's line/area lookup.
 */
export type XYMultiHover = (
  hover: HoverData,
  store: Pick<PipelineStore, "scene" | "scales">,
  px: number,
  options: { hasHit: boolean; fallbackColor: string }
) => HoverData

/**
 * Chart-specific legend resolution against the built scene, applied by every
 * renderer before it draws the legend (for example a heatmap's cell domain).
 */
export type XYSceneLegendResolver = (
  legend: LegendValue | undefined,
  scene: readonly SceneNode[],
  config: XYSceneContext["config"]
) => LegendValue | undefined

/** What a chart plugin needs to plan its scales before the value extent is known. */
export interface XYScalePlanInput {
  /** Changes whenever the rows change. Omit to recompute bins on each call. */
  ingestVersion?: number
  config: XYSceneContext["config"]
  data: Iterable<Datum>
  getX: (d: Datum) => number
  getY: (d: Datum) => number
  getCategory?: (d: Datum) => string
  xDomain: [number, number]
  /** Pixel range of the x-axis, in axis direction. */
  xRange: [number, number]
  xScaleType: "linear" | "log" | "time" | "utc" | undefined
  /**
   * Frame time, for easing from one layout to the next. Under reduced motion
   * the frame reports a time far ahead, which finishes any ease at once.
   */
  now: number
  /** The time a new ease starts from. */
  startTime: number
  /** Keep each bin's source rows. */
  trackRows: boolean
  /** The plan's own state from the previous build; `null` on the first. */
  state: unknown
}

export interface XYScalePlan {
  /** Replaces the default x scale. */
  xScale?: ScaleLinear<number, number>
  /** The zones `xScale` lays out, for the axis and for callers. */
  xZones?: readonly ResolvedXZone[]
  /** Bins the scene and the value extent both use. */
  bins?: Map<number, PlannedBin>
  /** The bins in view, left to right, for callers. */
  xBins?: readonly ResolvedXBin[]
  state: unknown
  /** The layout is easing: build the scene again next frame. */
  animating?: boolean
}

export interface XYChartPlugin {
  chartType: StreamChartType
  buildScene: XYSceneBuilder
  canvasRenderers: StreamRendererFn[]
  multiHover?: XYMultiHover
  resolveLegend?: XYSceneLegendResolver
  /**
   * Plan scales the default pipeline cannot build (a zoned axis, bins sized
   * per zone). Returns `null` when the chart needs nothing special.
   */
  planScales?: (input: XYScalePlanInput) => XYScalePlan | null
}

const registry: Partial<Record<StreamChartType, XYChartPlugin>> = Object.create(null)
// Static rendering installs SVG-only defaults. Only these library-owned
// placeholders may be upgraded implicitly when a browser needs painters;
// an explicitly registered custom plugin may intentionally have none.
const serverOnlyPlugins = new WeakSet<XYChartPlugin>()

export function registerXYPlugin(plugin: XYChartPlugin): void {
  serverOnlyPlugins.delete(plugin)
  registry[plugin.chartType] = plugin
}

export function needsXYPlugin(chartType: StreamChartType): boolean {
  const current = registry[chartType]
  return !current || serverOnlyPlugins.has(current)
}

/** Install browser defaults without overwriting a caller's scene/painter plugin. */
export function ensureXYPlugin(plugin: XYChartPlugin): void {
  if (needsXYPlugin(plugin.chartType)) registry[plugin.chartType] = plugin
}

/** Install an SVG-only default, allowing later browser registration to upgrade it. */
export function ensureServerXYPlugin(plugin: XYChartPlugin): void {
  if (registry[plugin.chartType]) return
  serverOnlyPlugins.add(plugin)
  registry[plugin.chartType] = plugin
}

export function getXYPlugin(
  chartType: StreamChartType,
): XYChartPlugin | undefined {
  return registry[chartType]
}

export function getXYSceneBuilder(
  chartType: StreamChartType,
): XYSceneBuilder | undefined {
  return registry[chartType]?.buildScene
}

export function getXYCanvasRenderers(
  chartType: StreamChartType,
  customLayout = false,
): StreamRendererFn[] {
  if (customLayout) {
    const custom = registry.custom?.canvasRenderers
    if (custom && custom.length > 0) return custom
    // Until the custom-painter chunk loads, paint whatever plugins this
    // chart already registered (e.g. LineChart's line/area/point set).
    const seen = new Set<StreamRendererFn>()
    const union: StreamRendererFn[] = []
    for (const plugin of Object.values(registry)) {
      if (!plugin) continue
      for (const renderer of plugin.canvasRenderers) {
        if (seen.has(renderer)) continue
        seen.add(renderer)
        union.push(renderer)
      }
    }
    return union
  }
  return registry[chartType]?.canvasRenderers ?? []
}

export function unwrapXYScene(result: XYSceneBuildResult): {
  nodes: SceneNode[]
  binBoundaries: number[]
} {
  if (Array.isArray(result)) return { nodes: result, binBoundaries: [] }
  return { nodes: result.nodes, binBoundaries: result.binBoundaries }
}
