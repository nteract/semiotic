/**
 * Network entry point — force graphs, sankey, chord, trees, treemaps, circle packing.
 * Import from "semiotic/network" instead of the full bundle to reduce bundle size.
 */

import StreamNetworkFrame from "./stream/StreamNetworkFrame"

export { StreamNetworkFrame }
export { registerBuiltInNetworkLayouts } from "./stream/layouts/registerBuiltIn"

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
export { ForceDirectedGraph } from "./charts/network/ForceDirectedGraph"
export { useForceLayout } from "./charts/network/useForceLayout"
export type {
  ForceLayoutStatus,
  UseForceLayoutResult
} from "./charts/network/useForceLayout"
export { SankeyDiagram } from "./charts/network/SankeyDiagram"
export { ChordDiagram } from "./charts/network/ChordDiagram"
export { TreeDiagram } from "./charts/network/TreeDiagram"
export { Treemap } from "./charts/network/Treemap"
export { CirclePack } from "./charts/network/CirclePack"
export { OrbitDiagram } from "./charts/network/OrbitDiagram"
export { ProcessSankey } from "./charts/network/ProcessSankey"
export { NetworkCustomChart } from "./charts/custom/NetworkCustomChart"
export { responsiveRuleMatches, resolveResponsiveRules } from "./charts/shared/responsiveRules"
export { useSelectionActions } from "./store/useSelection"
export type { UseSelectionActionsResult } from "./store/useSelection"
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
export { useCustomLayoutSelection } from "./stream/customLayoutSelection"
export type { CustomLayoutSelection } from "./stream/customLayoutSelection"
export type {
  CustomLayoutFailureDiagnostic,
  CustomLayoutFailureRecovery,
  CustomLayoutFamily
} from "./stream/customLayoutFailure"
// hitTarget — invisible, interaction-bearing scene node for custom network
// layouts (keyboard nav + focus ring, pointId annotation anchoring,
// onObservation, shared selection). See also semiotic/recipes.
export {
  networkEdgeHitTarget,
  networkHitTarget,
  DEFAULT_HIT_RADIUS,
} from "./stream/hitTarget"
export type {
  NetworkEdgeHitTargetBaseProps,
  NetworkHitTargetCircleProps,
  NetworkHitTargetRectProps,
  NetworkLineEdgeHitTargetProps,
  NetworkPathEdgeHitTargetProps,
} from "./stream/hitTarget"
// perspective — parallel projection (isometric, pixel, dimetric, military,
// cabinet) applied to any network chart after layout.
export { resolveNetworkPerspective } from "./stream/networkPerspective"
export { createNetworkPerspectiveFrame } from "./stream/networkPerspectiveFit"
export { useNetworkPerspective } from "./stream/networkPerspectiveContext"
export {
  NetworkPerspectiveBillboard,
  NetworkPerspectiveGround
} from "./stream/networkPerspectivePlacement"
export type { NetworkPerspectiveHeight } from "./stream/networkPerspectivePlacement"
export { projectNetworkScene } from "./stream/networkPerspectiveScene"
export type {
  NetworkPerspectiveScene,
  NetworkPerspectiveSceneInput
} from "./stream/networkPerspectiveScene"
export { preloadNetworkPerspectiveExtras } from "./stream/networkPerspectiveLoader"
export type {
  NetworkPerspective,
  NetworkPerspectiveAccessor,
  NetworkPerspectiveBound,
  NetworkPerspectiveConfig,
  NetworkPerspectiveEdgeConfig,
  NetworkPerspectiveFrame,
  NetworkPerspectiveGridConfig,
  NetworkPerspectiveGuideConfig,
  NetworkPerspectiveLabelConfig,
  NetworkPerspectiveMarkMode,
  NetworkPerspectiveName,
  NetworkPerspectivePlateConfig,
  NetworkPerspectiveRegion,
  NetworkPerspectiveTransitionConfig,
  ResolvedNetworkPerspective,
} from "./stream/networkPerspective"
export type { NetworkPerspectiveProps } from "./charts/shared/networkPerspectiveProps"
// glyph — the composite-pictogram scene node for custom network layouts.
export { glyphPlacement, glyphExtent } from "./stream/glyphDef"
export type { GlyphDef, GlyphPart } from "./stream/glyphDef"
export type { NetworkGlyphNode } from "./stream/networkTypes"
export type { FrameGraphicsContext, FrameGraphicsProp, SceneAccessibilityMetadata, Style } from "./stream/types"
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
  StreamNetworkFrameProps,
  StreamNetworkFrameHandle,
  NetworkChartType,
  NetworkSceneNode,
  NetworkSceneEdge,
  NetworkMarkStyle,
  NetworkMarkIcon,
  HierarchyStrip,
  NetworkLabel,
  ThresholdAlertConfig
} from "./stream/networkTypes"

// Chart prop types
export type { ForceDirectedGraphProps } from "./charts/network/ForceDirectedGraph"
export type { SankeyDiagramProps } from "./charts/network/SankeyDiagram"
export type { ProcessSankeyProps, ProcessSankeyTick } from "./charts/network/ProcessSankey"
export type { ChordDiagramProps } from "./charts/network/ChordDiagram"
export type { TreeDiagramProps } from "./charts/network/TreeDiagram"
export type { TreemapProps } from "./charts/network/Treemap"
export type { CirclePackProps } from "./charts/network/CirclePack"
export type { OrbitDiagramProps } from "./charts/network/OrbitDiagram"
export type { NetworkCustomChartProps } from "./charts/custom/NetworkCustomChart"

// customLayout escape hatch
export type {
  NetworkViewTransform,
  NetworkViewportRect,
  NetworkViewportOptions,
  NetworkHtmlMarkCulling,
  NetworkViewportSnapshot,
  NetworkViewportProps
} from "./stream/networkViewportTypes"
export type {
  NetworkCustomLayout,
  NetworkLayoutContext,
  NetworkLayoutResult,
  NetworkHtmlMark,
} from "./stream/networkCustomLayout"

// ProcessSankey temporal-validation primitives. External code
// (data pipelines, AI agents constructing graphs, server-side
// validators) can pre-check node/edge sets against the same rules
// the chart enforces — value conservation per node, edge endpoints
// resolve, etc.
export {
  validateProcessSankey,
  formatProcessSankeyIssue,
  diagnoseProcessSankeyLayout,
  diagnoseProcessSankeyProps,
  explainProcessSankeyLayout,
  inventoryAtTime,
  toProcessSankeyTime,
} from "./charts/network/processSankey/algorithm"
export type {
  ProcessSankeyNode as ProcessSankeyValidatorNode,
  ProcessSankeyEdge as ProcessSankeyValidatorEdge,
  ProcessSankeyIssue,
  InventoryEdge,
  InventoryAtTimeOptions,
  ProcessSankeyTimeLike,
} from "./charts/network/processSankey/algorithm"

// Declarative threshold-aware node style rules (ForceDirectedGraph/Sankey/Chord `styleRules`) + hatch fills.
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
