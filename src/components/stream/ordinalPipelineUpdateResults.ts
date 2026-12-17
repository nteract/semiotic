import type { UpdateResult } from "./pipelineUpdateContract"
import {
  PipelineUpdates, classifyPatch, dependency, DATA_INVALIDATIONS, RESTYLE_INVALIDATIONS, domainLayout, layout, geometry,
  type ConfigPatchDependency as OrdinalConfigPatchDependency,
  type ConfigPatchClassification as OrdinalConfigPatchClassification
} from "./pipelineUpdates"

export type {
  RetainedDataEffect as OrdinalRetainedDataEffect,
  ConfigPatchDependency as OrdinalConfigPatchDependency,
  ConfigPatchClassification as OrdinalConfigPatchClassification
} from "./pipelineUpdates"

const rebuildStyle = /* @__PURE__ */ dependency("rebuild", RESTYLE_INVALIDATIONS)
const rebuildMark = /* @__PURE__ */ dependency("rebuild", geometry)
const rebuildScene = /* @__PURE__ */ dependency("rebuild", layout)
const rebuildDomain = /* @__PURE__ */ dependency("rebuild", domainLayout)
const rescale = /* @__PURE__ */ dependency("preserve", domainLayout)
const relayout = /* @__PURE__ */ dependency("preserve", layout)
const restyle = /* @__PURE__ */ dependency("preserve", RESTYLE_INVALIDATIONS)
const ignore = /* @__PURE__ */ dependency("preserve", [])
const repaint = /* @__PURE__ */ dependency("preserve", geometry)
const replaceData = /* @__PURE__ */ dependency("rebuild", DATA_INVALIDATIONS)

/**
 * Ordinal's key-level patch policy. Category/value/order accessors re-derive
 * retained categorical state. Layout, style, and future-only controls expose
 * distinct revision effects instead of the previous blanket scene rebuild.
 */
export const ORDINAL_CONFIG_PATCH_DEPENDENCIES: Readonly<
  Record<string, OrdinalConfigPatchDependency>
> = {
  chartType: rebuildDomain,
  runtimeMode: rebuildDomain,
  categoryAccessor: rebuildDomain,
  valueAccessor: rebuildDomain,
  oAccessor: rebuildDomain,
  rAccessor: rebuildDomain,
  stackBy: rebuildDomain,
  groupBy: rebuildDomain,
  timeAccessor: rebuildDomain,
  accessorRevision: rebuildDomain,
  colorAccessor: rebuildStyle,
  symbolAccessor: rebuildMark,
  connectorAccessor: rebuildMark,
  dataIdAccessor: rebuildMark,

  projection: rescale,
  extentPadding: rescale,
  axisExtent: rescale,
  rTickValues: rescale,
  rExtent: rescale,
  oExtent: rescale,
  multiAxis: rescale,
  normalize: rescale,
  bins: rescale,

  oSort: relayout,
  barPadding: relayout,
  roundedTop: relayout,
  baselinePadding: relayout,
  innerRadius: relayout,
  cornerRadius: relayout,
  startAngle: relayout,
  sweepAngle: relayout,
  trackFill: relayout,
  showOutliers: relayout,
  outlierRadius: relayout,
  showIQR: relayout,
  amplitude: relayout,
  connectorOpacity: relayout,
  showLabels: relayout,
  dynamicColumnWidth: rebuildScene,
  customLayout: relayout,
  layoutConfig: relayout,
  layoutMargin: relayout,
  symbolMap: repaint,

  pieceStyle: restyle,
  summaryStyle: restyle,
  connectorStyle: restyle,
  gradientFill: restyle,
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

  windowSize: replaceData,
  windowMode: replaceData,
  maxCapacity: replaceData,
  clock: ignore,
  activityClock: ignore,
  transition: ignore,
  introAnimation: ignore,
  onLayoutError: ignore
}

export function classifyOrdinalConfigPatch(
  keys: readonly string[]
): OrdinalConfigPatchClassification {
  return classifyPatch(keys, ORDINAL_CONFIG_PATCH_DEPENDENCIES, relayout)
}

export class OrdinalPipelineUpdateResults extends PipelineUpdates {
  recordConfig(keys: readonly string[]): UpdateResult {
    const classification = classifyOrdinalConfigPatch(keys)
    return this.tracker.record({ kind: "config", keys }, classification.invalidations)
  }
}
