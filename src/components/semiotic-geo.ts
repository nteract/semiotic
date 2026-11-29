/**
 * Geo entry point — geographic visualization: choropleth, proportional symbol, flow maps.
 * Import from "semiotic/geo" instead of the full bundle to reduce bundle size.
 */

import StreamGeoFrame from "./stream/StreamGeoFrame"

export { StreamGeoFrame }

export { Tooltip, TooltipRoot, MultiLineTooltip, hasOwnTooltipChrome, hasTooltipContent, markTooltipChrome } from "./Tooltip/Tooltip"
export type {
  TooltipProp,
  TooltipConfig,
  TooltipField,
  MultiLineTooltipConfig,
  MultiTooltipConfig,
  CustomTooltipConfig,
  TooltipRootProps,
  TooltipChromeMode,
} from "./Tooltip/Tooltip"

// Chart HOCs
export { ChoroplethMap } from "./charts/geo/ChoroplethMap"
export { ProportionalSymbolMap } from "./charts/geo/ProportionalSymbolMap"
export { FlowMap } from "./charts/geo/FlowMap"
export { DistanceCartogram } from "./charts/geo/DistanceCartogram"
export { GeoCustomChart } from "./charts/custom/GeoCustomChart"
export { responsiveRuleMatches, resolveResponsiveRules } from "./charts/shared/responsiveRules"
export type {
  ResponsiveOrientation,
  ResponsiveRuleCondition,
  ResponsiveRuleContext,
  ResponsiveRule,
  ResponsiveRuleMatch,
  ResponsiveRuleResult,
} from "./charts/shared/responsiveRules"
export type {
  FrameTextAnnotation,
  FrameTextPosition,
} from "./charts/shared/frameTextAnnotation"

// Custom-layout hit targets — make overlay-drawn geographic marks navigable.
export { geoHitTarget, geoAreaHitTarget, hitTargetPoint, DEFAULT_HIT_RADIUS } from "./stream/hitTarget"
export type { GeoAreaHitTargetProps, HitTargetPointProps } from "./stream/hitTarget"
// glyph — projected composite pictograms standing on the map.
export { glyphPlacement, glyphExtent } from "./stream/glyphDef"
export type { GlyphDef, GlyphPart } from "./stream/glyphDef"
export type {
  GlyphSceneNode,
  FrameGraphicsContext,
  FrameGraphicsProp,
  SceneAccessibilityMetadata,
  Style
} from "./stream/types"
export type {
  CategoricalLegendConfig,
  GradientLegendConfig,
  GradientLegendValue,
  LegendGroup,
  LegendItem,
  LegendLayout,
  LegendValue,
} from "./types/legendTypes"

// Stream Frame types
export type {
  StreamGeoFrameProps,
  StreamGeoFrameHandle,
  GeoAreaSceneNode,
  GeoSceneNode,
  GeoScales,
  ProjectionProp,
  ProjectionName,
  GraticuleConfig,
  DistanceCartogramConfig,
  GeoPipelineConfig
} from "./stream/geoTypes"
export type {
  GeoCustomLayout,
  GeoLayoutContext,
  GeoLayoutResult
} from "./stream/geoCustomLayout"
// Geographic grid/cartogram recipe. Re-exported here for discoverability; it
// is also available from `semiotic/recipes`.
export {
  geographicGridLayout,
  gridifyGeographicPoints,
} from "./recipes/geographicGrid"
export type {
  GeographicGridConfig,
  GeographicGridInput,
  GeographicGridShape,
  GeographicGridSource,
  GridifiedGeographicPoint,
  GridifyGeographicPointsOptions,
} from "./recipes/geographicGrid"
// Projected polygon masks sampled onto a regular dot/pixel lattice.
export {
  geographicDotGridLayout,
  sampleGeographicDotGrid,
} from "./recipes/geographicDotGrid"
export type {
  GeographicDotGridAccessor,
  GeographicDotGridConfig,
  GeographicDotGridDatum,
  GeographicDotGridSampleOptions,
  GeographicDotGridShape,
} from "./recipes/geographicDotGrid"
export type {
  CustomLayoutFailureDiagnostic,
  CustomLayoutFailureRecovery,
  CustomLayoutFamily
} from "./stream/customLayoutFailure"

// Particle types
export type { GeoParticleStyle } from "./stream/GeoParticlePool"

// Geo data helpers
export { mergeData } from "./geo/mergeData"
export { resolveReferenceGeography } from "./geo/referenceGeography"
export type { ReferenceGeography } from "./geo/referenceGeography"
export type { AreasProp } from "./geo/useReferenceAreas"

// Chart prop types
export type { ChoroplethMapProps } from "./charts/geo/ChoroplethMap"
export type { ProportionalSymbolMapProps } from "./charts/geo/ProportionalSymbolMap"
export type { FlowMapProps } from "./charts/geo/FlowMap"
export type { DistanceCartogramProps } from "./charts/geo/DistanceCartogram"
export type { GeoCustomChartProps } from "./charts/custom/GeoCustomChart"

// Declarative threshold-aware feature/point style rules (ChoroplethMap/ProportionalSymbolMap `styleRules`) + hatch fills.
export { resolveStyleRules, matchesThreshold, ruleMatches, makeRuleValueResolver, makeNodeRuleContext, composeStyleRules } from "./charts/shared/styleRules"
export type { StyleRule, StyleRuleStyle, StyleRuleThreshold, StyleRuleContext, StyleRulePredicate } from "./charts/shared/styleRules"
export { isHatchFill, hatchPatternDef, resolveSvgFill, hatchFillId } from "./charts/shared/hatchFill"
export type { HatchFill } from "./charts/shared/hatchFill"
export type { FillPattern, FillPatternSpec, FillPatternShape, FillPatternDensityRamp, FillPatternOpacityRamp, FillPatternMotion, FillPatternDirection, FillPatternCellFn, FillPatternCellContext, FillPatternCellEdge, FillPatternCellMark } from "./stream/fillPattern/types"
export { preloadFillPatterns } from "./stream/fillPattern/runtime"
export { dataStateLegend } from "./charts/shared/dataStateLegend"
export type { DataStateLegendOptions, DataStateSwatchContext } from "./charts/shared/dataStateLegend"
export type { DataState } from "./charts/shared/dataState"
export type { DataStateLook, DataStateLooks, DataStateLookSet, DataStateMarkKind } from "./stream/dataStateStyle"
// `Datum` is the default row type of the frame props and style rules exported here, so a
// consumer that infers a type from them can name it.
export type { Datum } from "./charts/shared/datumTypes"
