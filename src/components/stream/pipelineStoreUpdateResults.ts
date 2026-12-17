import type { UpdateResult } from "./pipelineUpdateContract"
import {
  PipelineUpdates, classifyPatch, dependency, DATA_INVALIDATIONS, RESTYLE_INVALIDATIONS, domainLayout, layout, geometry,
  type ConfigPatchDependency as XYConfigPatchDependency,
  type ConfigPatchClassification as XYConfigPatchClassification
} from "./pipelineUpdates"

export type {
  RetainedDataEffect as XYRetainedDataEffect,
  ConfigPatchDependency as XYConfigPatchDependency,
  ConfigPatchClassification as XYConfigPatchClassification
} from "./pipelineUpdates"

const rebuildStyle = /* @__PURE__ */ dependency("rebuild", RESTYLE_INVALIDATIONS)
const rebuildMark = /* @__PURE__ */ dependency("rebuild", geometry)
const rebuildDomain = /* @__PURE__ */ dependency("rebuild", domainLayout)
const rescale = /* @__PURE__ */ dependency("preserve", domainLayout)
const relayout = /* @__PURE__ */ dependency("preserve", layout)
const restyle = /* @__PURE__ */ dependency("preserve", RESTYLE_INVALIDATIONS)
const ignore = /* @__PURE__ */ dependency("preserve", [])
const repaint = /* @__PURE__ */ dependency("preserve", geometry)
const rebuildScene = /* @__PURE__ */ dependency("rebuild", layout)
const overlay = /* @__PURE__ */ dependency("preserve", ["overlay", "accessibility", "evidence"])
const replaceData = /* @__PURE__ */ dependency("rebuild", DATA_INVALIDATIONS)

/**
 * XY's explicit config-patch dependency table. Accessor and chart-mode
 * changes re-derive retained data; scale/layout keys preserve data while
 * rebuilding derived scene state; styling and overlays repaint their own
 * layers. Mount-only and future-work keys have no immediate
 * revision effect.
 */
export const XY_CONFIG_PATCH_DEPENDENCIES: Readonly<
  Record<string, XYConfigPatchDependency>
> = {
  chartType: rebuildDomain,
  runtimeMode: rebuildDomain,
  xAccessor: rebuildDomain,
  yAccessor: rebuildDomain,
  timeAccessor: rebuildDomain,
  valueAccessor: rebuildDomain,
  y0Accessor: rebuildDomain,
  boundsAccessor: rebuildDomain,
  band: rebuildDomain,
  openAccessor: rebuildDomain,
  highAccessor: rebuildDomain,
  lowAccessor: rebuildDomain,
  closeAccessor: rebuildDomain,
  candlestickRangeMode: rebuildDomain,
  accessorRevision: rebuildDomain,

  groupAccessor: rebuildScene,
  categoryAccessor: rebuildScene,
  lineDataAccessor: rebuildScene,
  colorAccessor: rebuildStyle,
  sizeAccessor: rebuildMark,
  symbolAccessor: rebuildMark,
  pointIdAccessor: rebuildMark,

  xScaleType: rescale,
  yScaleType: rescale,
  xExtent: rescale,
  invertY: rescale,
  yExtent: rescale,
  extentPadding: rescale,
  scalePadding: rescale,
  axisExtent: rescale,
  yAxisExtent: rescale,
  yAxisTicks: rescale,
  yAxisTickValues: rescale,
  binSize: rescale,
  binBoundaries: rescale,
  binAlign: rescale,
  minBarWidth: rescale,
  binAggregation: rescale,
  xZones: rescale,
  normalize: rescale,
  heatmapAggregation: rescale,
  heatmapXBins: rescale,
  heatmapYBins: rescale,

  arrowOfTime: relayout,
  baseline: relayout,
  stackOrder: relayout,
  sizeRange: relayout,
  curve: relayout,
  areaGroups: relayout,
  customLayout: relayout,
  layoutConfig: relayout,
  layoutMargin: relayout,
  symbolMap: repaint,
  showValues: repaint,
  heatmapValueFormat: repaint,

  trackHoverRows: repaint,
  lineStyle: restyle,
  pointStyle: restyle,
  areaStyle: restyle,
  xStyleSegments: repaint,
  barStyle: restyle,
  swarmStyle: restyle,
  initialValue: rescale,
  waterfallStyle: restyle,
  candlestickStyle: restyle,
  boundsStyle: restyle,
  gradientFill: restyle,
  lineGradient: restyle,
  semanticLineStops: restyle,
  colorScheme: restyle,
  themeCategorical: restyle,
  themeSemantic: restyle,
  themeSequential: restyle,
  themeDiverging: restyle,
  barColors: restyle,
  decay: restyle,
  pulse: restyle,
  staleness: restyle,
  layoutSelection: restyle,

  annotations: overlay,

  windowSize: replaceData,
  windowMode: replaceData,
  maxCapacity: replaceData,
  clock: ignore,
  activityClock: ignore,
  transition: ignore,
  introAnimation: ignore,
  onLayoutError: ignore
}

export function classifyXYConfigPatch(
  keys: readonly string[]
): XYConfigPatchClassification {
  return classifyPatch(keys, XY_CONFIG_PATCH_DEPENDENCIES, relayout)
}

export class PipelineStoreUpdateResults extends PipelineUpdates {
  recordConfig(keys: readonly string[], rebuildGeometry = false): UpdateResult {
    const classification = classifyXYConfigPatch(keys)
    return this.tracker.record(
      { kind: "config", keys },
      rebuildGeometry ? new Set([...classification.invalidations, ...geometry]) : classification.invalidations
    )
  }
}
