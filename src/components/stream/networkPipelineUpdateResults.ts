import type { UpdateResult } from "./pipelineUpdateContract"
import {
  PipelineUpdates, classifyPatch, dependency, RESTYLE_INVALIDATIONS, domainLayout, layout,
  type ConfigPatchDependency as NetworkConfigPatchDependency,
  type ConfigPatchClassification as NetworkConfigPatchClassification
} from "./pipelineUpdates"

export type {
  RetainedDataEffect as NetworkRetainedDataEffect,
  ConfigPatchDependency as NetworkConfigPatchDependency,
  ConfigPatchClassification as NetworkConfigPatchClassification
} from "./pipelineUpdates"

const rebuildDomain = /* @__PURE__ */ dependency("rebuild", domainLayout)
const relayout = /* @__PURE__ */ dependency("preserve", layout)
const restyle = /* @__PURE__ */ dependency("preserve", RESTYLE_INVALIDATIONS)
const ignore = /* @__PURE__ */ dependency("preserve", [])
const repaint = /* @__PURE__ */ dependency("preserve", ["scene-geometry", "data-paint", "overlay", "accessibility", "evidence"])

/**
 * Network's config dependency table. It is key-level rather
 * than a single conservative fallback so an integration can inspect whether
 * a patch rebuilds retained topology, relays out marks, repaints styles, or
 * only changes future work. Unknown future keys retain the safe layout
 * fallback below until they receive an explicit entry.
 */
export const NETWORK_CONFIG_PATCH_DEPENDENCIES: Readonly<
  Record<string, NetworkConfigPatchDependency>
> = {
  chartType: rebuildDomain,
  nodeIDAccessor: rebuildDomain,
  sourceAccessor: rebuildDomain,
  targetAccessor: rebuildDomain,
  valueAccessor: rebuildDomain,
  edgeIdentity: rebuildDomain,
  edgeIdAccessor: rebuildDomain,
  childrenAccessor: rebuildDomain,
  hierarchySum: rebuildDomain,

  orientation: relayout,
  nodeAlign: relayout,
  nodePaddingRatio: relayout,
  nodeWidth: relayout,
  edgeSort: relayout,
  iterations: relayout,
  forceStrength: relayout,
  padAngle: relayout,
  groupWidth: relayout,
  sortGroups: relayout,
  treeOrientation: relayout,
  edgeType: relayout,
  padding: relayout,
  paddingTop: relayout,
  paddingBottom: relayout,
  orbitMode: relayout,
  orbitSize: relayout,
  orbitSpeed: relayout,
  orbitRevolution: relayout,
  orbitRevolutionStyle: relayout,
  orbitEccentricity: relayout,
  orbitShowRings: relayout,
  orbitAnimated: relayout,
  customNetworkLayout: relayout,
  layoutConfig: relayout,
  // Projection runs after layout: rebuild the scene, keep positions.
  perspective: repaint,
  edgePortGap: repaint,

  nodeSize: repaint,
  nodeSizeRange: repaint,
  colorByDepth: repaint,
  nodeIcon: repaint,
  nodeLabel: repaint,
  showLabels: repaint,
  labelMode: repaint,

  nodeStyle: restyle,
  edgeStyle: restyle,
  colorBy: restyle,
  colorScheme: restyle,
  themeCategorical: restyle,
  themeSequential: restyle,
  themeSelectionOpacity: restyle,
  themeSemantic: restyle,
  edgeColorBy: restyle,
  edgeOpacity: restyle,
  showParticles: restyle,
  particleStyle: restyle,
  decay: restyle,
  pulse: restyle,
  thresholds: restyle,
  staleness: restyle,
  layoutSelection: restyle,

  clock: ignore,
  activityClock: ignore,
  random: ignore,
  seed: ignore,
  tensionConfig: ignore,
  transition: ignore,
  introAnimation: ignore,
  onLayoutError: ignore,
  __skipForceSimulation: ignore,
  __hierarchyRoot: ignore,
  __orbitState: ignore,
  __previousPositions: ignore,
}

export function classifyNetworkConfigPatch(
  keys: readonly string[],
  chartType?: string,
): NetworkConfigPatchClassification {
  return classifyPatch(keys, NETWORK_CONFIG_PATCH_DEPENDENCIES, relayout, key =>
    chartType === "force" && (key === "nodeSize" || key === "nodeSizeRange") ? relayout : undefined
  )
}

export class NetworkPipelineUpdateResults extends PipelineUpdates {
  recordConfig(keys: readonly string[], chartType?: string): UpdateResult {
    const classification = classifyNetworkConfigPatch(keys, chartType)
    return this.tracker.record(
      { kind: "config", keys },
      classification.invalidations,
    )
  }
}
