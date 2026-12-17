import type { UpdateResult } from "./pipelineUpdateContract"
import {
  PipelineUpdates, classifyPatch, dependency, RESTYLE_INVALIDATIONS, domainLayout, geometry,
  type ConfigPatchDependency as GeoConfigPatchDependency,
  type ConfigPatchClassification as GeoConfigPatchClassification
} from "./pipelineUpdates"

export type {
  RetainedDataEffect as GeoRetainedDataEffect,
  ConfigPatchDependency as GeoConfigPatchDependency,
  ConfigPatchClassification as GeoConfigPatchClassification
} from "./pipelineUpdates"

const rebuildDomain = /* @__PURE__ */ dependency("rebuild", domainLayout)
const rescale = /* @__PURE__ */ dependency("preserve", domainLayout)
const restyle = /* @__PURE__ */ dependency("preserve", RESTYLE_INVALIDATIONS)
const ignore = /* @__PURE__ */ dependency("preserve", [])
const overlay = /* @__PURE__ */ dependency("preserve", ["overlay", "accessibility", "evidence"])
const pointStyle = /* @__PURE__ */ dependency("preserve", ["scene-geometry", "scene-style", "data-paint", "accessibility", "evidence"])
const rebuildGeometry = /* @__PURE__ */ dependency("rebuild", geometry)

/**
 * Geo's key-level config-patch dependency table. `windowSize` is a retained
 * resource rebuild: its `data` revision is added only when an active stream
 * actually resizes, so a bounded config-only patch is never reported as an
 * ingest.
 */
export const GEO_CONFIG_PATCH_DEPENDENCIES: Readonly<
  Record<string, GeoConfigPatchDependency>
> = {
  xAccessor: rebuildDomain,
  yAccessor: rebuildDomain,
  lineDataAccessor: rebuildDomain,
  pointIdAccessor: rebuildGeometry,
  lineIdAccessor: rebuildGeometry,
  windowSize: rebuildDomain,

  projection: rescale,
  projectionExtent: rescale,
  fitPadding: rescale,
  lineType: rescale,
  flowStyle: rescale,
  graticule: rescale,
  projectionTransform: rescale,
  customLayout: rescale,
  layoutConfig: rescale,
  layoutMargin: rescale,

  areaStyle: restyle,
  pointStyle: pointStyle,
  lineStyle: restyle,
  colorScheme: restyle,
  themeCategorical: restyle,
  themeDiverging: restyle,
  themeSemantic: restyle,
  themeSequential: restyle,
  decay: restyle,
  pulse: restyle,
  layoutSelection: restyle,

  annotations: overlay,
  autoPlaceAnnotations: overlay,

  clock: ignore,
  activityClock: ignore,
  transition: ignore,
  introAnimation: ignore,
  onLayoutError: ignore,
}

export function classifyGeoConfigPatch(
  keys: readonly string[],
): GeoConfigPatchClassification {
  return classifyPatch(keys, GEO_CONFIG_PATCH_DEPENDENCIES, rescale)
}

export class GeoPipelineUpdateResults extends PipelineUpdates {
  recordConfig(
    keys: readonly string[],
    options: { retainedDataChanged?: boolean } = {},
  ): UpdateResult {
    const classification = classifyGeoConfigPatch(keys)
    const invalidations = new Set(classification.invalidations)
    if (options.retainedDataChanged) invalidations.add("data")
    return this.tracker.record({ kind: "config", keys }, invalidations)
  }
}
