/**
 * Physics entry point — experimental process-driven charts backed by
 * StreamPhysicsFrame. Import from "semiotic/physics" to avoid the full bundle.
 */

import { GaltonBoardChart } from "./charts/physics/GaltonBoardChart"
import { EventDropChart } from "./charts/physics/EventDropChart"
export {
  syntheticArrivals,
  createSyntheticEmitter,
  WATERMARK_LONG_TAIL_JITTER
} from "./recipes/syntheticArrivals"
export type {
  SyntheticArrival,
  SyntheticEmitterLimits,
  SyntheticEmitterSnapshot,
  SyntheticSourceSpec,
  ArrivalJitterBucket
} from "./recipes/syntheticArrivals"
export { useEmitters } from "./recipes/useEmitters"
export type { EmittersHandle, UseEmittersOptions } from "./recipes/useEmitters"
export type {
  PhysicsEmitterOptions,
  PhysicsEmitterSnapshot
} from "./stream/physics/PhysicsEmitterSchedule"
export type {
  EventDropLiveOptions,
  EventDropLiveConfig,
  EventDropLiveSnapshot
} from "./charts/physics/EventDropLiveRuntime"
import { UnitPileChart, PhysicsPileChart } from "./charts/physics/UnitPileChart"
import { PhysicsCustomChart } from "./charts/physics/PhysicsCustomChart"
import { CollisionSwarmChart } from "./charts/physics/CollisionSwarmChart"
import {
  compilePhysicsEncoding,
  createPhysicsEncodingLayout
} from "./charts/physics/physicsEncoding"
import {
  GauntletChart,
  GuantletChart,
  planGauntletPropertyWork,
  replaceGauntletNegative
} from "./charts/physics/GauntletChart"
import {
  resolveGauntletTerminalState,
  resolveGauntletTerminalStates
} from "./charts/physics/gauntletTerminal"
import {
  PacketFlowChart,
  PhysicalFlowChart
} from "./charts/physics/PacketFlowChart"
import { ProcessFlowChart } from "./charts/physics/ProcessFlowChart"
import {
  physicsProcessBoundaryColliders,
  physicsProcessGroupSemanticItems,
  physicsProcessRegionSemanticItem,
  physicsProcessStageSemanticItems
} from "./charts/physics/physicsProcessPrimitives"
import {
  buildCollisionSwarmPhysics,
  buildEventDropPhysics,
  readEventDropOccupancy,
  buildGaltonBoardPhysics,
  buildPhysicalFlowPhysics,
  buildPhysicsPile,
  buildProcessFlowPhysics
} from "./charts/physics/physicsChartUtils"
import StreamPhysicsFrame, {
  StreamPhysicsFrame as NamedStreamPhysicsFrame
} from "./stream/physics/StreamPhysicsFrame"
import {
  Tooltip,
  TooltipRoot,
  MultiLineTooltip,
  hasOwnTooltipChrome,
  hasTooltipContent,
  markTooltipChrome
} from "./Tooltip/Tooltip"
import { PhysicsPipelineStore } from "./stream/physics/PhysicsPipelineStore"
import {
  BuiltInPhysicsEngineAdapter,
  createDefaultPhysicsEngineAdapter
} from "./stream/physics/PhysicsEngineAdapter"
export type {
  CategoricalLegendConfig,
  GradientLegendConfig,
  GradientLegendValue,
  LegendGroup,
  LegendItem,
  LegendLayout,
  LegendValue
} from "./types/legendTypes"
export type { Style } from "./stream/types"
export type {
  FrameTextAnnotation,
  FrameTextPosition
} from "./charts/shared/frameTextAnnotation"
import { evaluatePhysicsBodyBudget } from "./stream/physics/PhysicsBodyBudget"
import {
  PhysicsSedimentAccumulator,
  sedimentHeightfield
} from "./stream/physics/PhysicsSediment"
import {
  composePhysicsControllers,
  createCapacityQueueController,
  createPortalController
} from "./stream/physics/PhysicsControllers"
import {
  createDependencyGateController,
  createServiceLevelController,
  createServiceResourcePoolController
} from "./stream/physics/ServiceOperationsControllers"
import { processChrome } from "./recipes/processChrome"
import {
  absorbRegion,
  aggregateRegionCounts,
  arrivalReplay,
  bodyGroupSpec,
  capacitatedRegion,
  chargeGateRegion,
  collidersFromScales,
  createProcessJourneyLedger,
  forceFieldRegion,
  galtonPegs,
  groupCompletionRows,
  comparePhysicsTrace,
  membraneRegion,
  portalRegion,
  pressureFieldRegion,
  processLaneWalls,
  processJourneyRows,
  processStageLayout,
  describePhysicsStageGeography,
  physicsChargePoint,
  physicsDestination,
  physicsStageColliders,
  physicsStageGeography,
  processStageRegions,
  processVolumePolygons,
  physicsReferenceEnvelope,
  regionCountsToProjectionRows,
  routeSurfaceRegion,
  sedimentBake,
  spawnFromTokens,
  stageTargetInVolume,
  updateProcessJourney
} from "./recipes/physics"

export {
  BuiltInPhysicsEngineAdapter,
  CollisionSwarmChart,
  EventDropChart,
  GauntletChart,
  GaltonBoardChart,
  GuantletChart,
  PacketFlowChart,
  PhysicalFlowChart,
  PhysicsCustomChart,
  PhysicsPileChart,
  UnitPileChart,
  Tooltip,
  TooltipRoot,
  MultiLineTooltip,
  hasOwnTooltipChrome,
  hasTooltipContent,
  markTooltipChrome,
  PhysicsPipelineStore,
  PhysicsSedimentAccumulator,
  ProcessFlowChart,
  absorbRegion,
  aggregateRegionCounts,
  arrivalReplay,
  bodyGroupSpec,
  buildCollisionSwarmPhysics,
  buildEventDropPhysics,
  readEventDropOccupancy,
  buildGaltonBoardPhysics,
  buildPhysicalFlowPhysics,
  buildPhysicsPile,
  buildProcessFlowPhysics,
  capacitatedRegion,
  chargeGateRegion,
  collidersFromScales,
  compilePhysicsEncoding,
  composePhysicsControllers,
  createCapacityQueueController,
  createDependencyGateController,
  createDefaultPhysicsEngineAdapter,
  createPortalController,
  createPhysicsEncodingLayout,
  createServiceLevelController,
  createServiceResourcePoolController,
  createProcessJourneyLedger,
  evaluatePhysicsBodyBudget,
  processChrome,
  forceFieldRegion,
  galtonPegs,
  groupCompletionRows,
  comparePhysicsTrace,
  planGauntletPropertyWork,
  membraneRegion,
  physicsProcessBoundaryColliders,
  physicsProcessGroupSemanticItems,
  physicsProcessRegionSemanticItem,
  physicsProcessStageSemanticItems,
  portalRegion,
  pressureFieldRegion,
  processLaneWalls,
  processJourneyRows,
  processStageLayout,
  describePhysicsStageGeography,
  physicsChargePoint,
  physicsDestination,
  physicsStageColliders,
  physicsStageGeography,
  processStageRegions,
  processVolumePolygons,
  physicsReferenceEnvelope,
  regionCountsToProjectionRows,
  replaceGauntletNegative,
  resolveGauntletTerminalState,
  resolveGauntletTerminalStates,
  routeSurfaceRegion,
  sedimentBake,
  sedimentHeightfield,
  spawnFromTokens,
  stageTargetInVolume,
  updateProcessJourney,
  NamedStreamPhysicsFrame as StreamPhysicsFrame
}

export default StreamPhysicsFrame

export type {
  TooltipProp,
  TooltipConfig,
  TooltipField,
  MultiLineTooltipConfig,
  MultiTooltipConfig,
  CustomTooltipConfig,
  TooltipRootProps,
  TooltipChromeMode
} from "./Tooltip/Tooltip"

export type { CollisionSwarmChartProps } from "./charts/physics/CollisionSwarmChart"
export type { EventDropChartProps } from "./charts/physics/EventDropChart"
export type { EventDropArrival } from "./charts/physics/eventDropArrival"
export type {
  PhysicsBodyTravel,
  PhysicsTravelPoint
} from "./stream/physics/physicsBodyTravel"
export * from "./charts/physics/CrucibleChart"
export type { GauntletTerminalOptions } from "./charts/physics/gauntletTerminal"
export type {
  PhysicsDestinationZone,
  PhysicsStageColliderOptions,
  PhysicsStageGeography,
  PhysicsStageGeographyOptions,
  PhysicsZone
} from "./recipes/physicsStageGeography"
export type {
  GauntletChartProps,
  GauntletEffect,
  GauntletEvent,
  GauntletEventContext,
  GauntletEventLogItem,
  GauntletGate,
  GauntletLayout,
  GauntletNegativeReplacementOptions,
  GauntletPopSpec,
  GauntletProjectPlacement,
  GauntletProjectState,
  GauntletPropertyForceContext,
  GauntletPropertyDefinition,
  GauntletPropertyWorkPlan,
  GauntletPropertyWorkPlanOptions
} from "./charts/physics/GauntletChart"
export type {
  PhysicsProcessBodyGroup,
  PhysicsProcessBoundaryOptions,
  PhysicsProcessStage
} from "./charts/physics/physicsProcessPrimitives"
export type {
  GaltonBoardChartProps,
  GaltonBoardReferenceLine
} from "./charts/physics/GaltonBoardChart"
export type {
  PacketFlowChartProps,
  PhysicalFlowChartProps
} from "./charts/physics/PacketFlowChart"
export type {
  ProcessFlowChartProps,
  ProcessFlowProjectionMetadata,
  ProcessFlowStageDef
} from "./charts/physics/ProcessFlowChart"
export type {
  PhysicsCustomChartProps,
  PhysicsCustomLayout,
  PhysicsCustomLayoutContext,
  PhysicsCustomLayoutResult,
  PhysicsCustomSpawnDatumResult
} from "./charts/physics/PhysicsCustomChart"
export type {
  UnitPileChartProps,
  PhysicsPileChartProps
} from "./charts/physics/UnitPileChart"
export type {
  CompilePhysicsEncodingOptions,
  CreatePhysicsEncodingLayoutOptions,
  PhysicsAccessibleEncoding,
  PhysicsAppearanceEncoding,
  PhysicsDynamicsEncoding,
  PhysicsEncoding,
  PhysicsEncodingAccessor,
  PhysicsEncodingCompilation,
  PhysicsEncodingConstant,
  PhysicsEncodingDefaults,
  PhysicsEncodingLayoutExtension,
  PhysicsKinematicsEncoding,
  PhysicsPlacementEncoding,
  PhysicsProcessEncoding,
  PhysicsTimeEncoding,
  ResolvedPhysicsEncodingRow
} from "./charts/physics/physicsEncoding"
export type {
  PhysicsChartLayout,
  CollisionSwarmPhysicsOptions,
  CollisionSwarmProjectionMetadata,
  EventDropWindowOptions,
  EventDropProjectionMetadata,
  EventDropPhysicsOptions,
  GaltonBoardProjectionMetadata,
  GaltonBoardPhysicsOptions,
  PhysicalFlowCoordinateMode,
  PhysicalFlowOptions,
  PhysicalFlowPathConstraint,
  PhysicalFlowPoint,
  PhysicalFlowProjectionMetadata,
  PhysicalFlowRawPath,
  PhysicsPileOptions,
  ProcessFlowPhysicsOptions
} from "./charts/physics/physicsChartUtils"
export type {
  CapacityQueueAbandonedInfo,
  CapacityQueueAgeSummary,
  CapacityQueueBlockedInfo,
  CapacityQueueControllerOptions,
  CapacityQueueProcessedInfo,
  CapacityQueueSnapshot,
  CapacityQueueVisitInfo,
  CapacityQueueWindowSnapshot,
  ComposedPhysicsControllers,
  PhysicsController,
  PhysicsControllerTickContext
} from "./stream/physics/PhysicsControllers"
export type {
  DependencyGateController,
  ServiceLevelController,
  ServiceResourcePoolController
} from "./stream/physics/ServiceOperationsControllers"
export type {
  DependencyGateOptions,
  DependencyGateSnapshot,
  ServiceLevelCaseInfo,
  ServiceLevelCaseState,
  ServiceLevelControllerOptions,
  ServiceLevelSnapshot,
  ServiceResourceAssignment,
  ServiceResourceDefinition,
  ServiceResourcePoolOptions,
  ServiceResourcePoolSnapshot
} from "./stream/physics/ServiceOperationsTypes"
export type {
  ProcessChromeGroup,
  ProcessChromeLayout,
  ProcessChromeOptions,
  ProcessChromeStage
} from "./recipes/processChrome"
export type { PhysicsBodyMark } from "./stream/physics/StreamPhysicsFrame"
export type {
  ArrivalReplayOptions,
  BandScale,
  BodyGroupSpec,
  BodyGroupSpecOptions,
  GaltonPegsOptions,
  NumericScale,
  PhysicsBandColliderOptions,
  PhysicsScaleColliderOptions,
  ProcessMembraneDef,
  ProcessJourneyEntityState,
  ProcessJourneyLedger,
  ProcessJourneyRow,
  ProcessJourneyStage,
  ProcessJourneyUpdateOptions,
  ProcessRegionBaseOptions,
  ProcessStageRegionOptions,
  ProcessStageDef,
  ProcessVolumeLayout,
  ProcessVolumeLayoutOptions,
  ProcessVolumeMembraneBand,
  ProcessVolumePoint,
  ProcessVolumePolygon,
  ProcessVolumePolygonRole,
  ProcessVolumeShape,
  ProcessVolumeStageBand,
  RegionCountBucket,
  RegionCountMap,
  PhysicsReferenceBandSelector,
  PhysicsReferenceEnvelope,
  PhysicsReferenceEnvelopeOptions,
  PhysicsReferenceEnvelopePoint,
  PhysicsReferenceSampleGrid,
  PhysicsReferenceTrace,
  PhysicsScalarTraceSample,
  PhysicsTraceAccessor,
  PhysicsTraceComparison,
  PhysicsTraceComparisonOptions,
  PhysicsTraceComparisonPoint,
  PhysicsTraceComparisonStatus,
  PhysicsTraceInterpolation,
  PhysicsTraceOutsideDomain,
  SedimentBakeOptions,
  SedimentBakeResult,
  SpawnFromTokensOptions
} from "./recipes/physics"
// The imperative handle every physics HOC exposes (push/remove/update + the
// `popBodies` exit-emphasis burst).
export type { PhysicsFrameHandle } from "./charts/physics/physicsHocHandle"
export type {
  StreamPhysicsFrameHandle,
  StreamPhysicsFrameProps,
  PhysicsBodySemanticItemAccessor,
  PhysicsBodySemanticItemContext,
  PhysicsBodySelection,
  PhysicsBodyStyleContext,
  PhysicsCanvasPaintContext,
  StreamPhysicsBodyForce,
  StreamPhysicsBodyForceContext,
  StreamPhysicsPopOptions,
  StreamPhysicsBodyRegionState,
  StreamPhysicsRegionEffect,
  StreamPhysicsRegionEffectContext,
  StreamPhysicsRegionEvent,
  StreamPhysicsRegionKind,
  StreamPhysicsRegionVector,
  StreamPhysicsExecutionState
} from "./stream/physics/StreamPhysicsFrame"
export {
  PhysicsSVGOverlay,
  bodiesToAnnotationAnchors,
  buildPhysicsAnnotationContext,
  normalizePhysicsAnnotations
} from "./stream/physics/PhysicsSVGOverlay"
export type {
  PhysicsAnnotationAnchorNode,
  PhysicsSVGOverlayProps
} from "./stream/physics/PhysicsSVGOverlay"
export type { PhysicsExecution } from "./stream/physics/PhysicsWorkerProtocol"
export type {
  PhysicsEngineAdapter,
  PhysicsEngineAdapterFactory,
  PhysicsEngineAdapterInput,
  PhysicsEngineCapabilities,
  PhysicsEngineDeterminism
} from "./stream/physics/PhysicsEngineAdapter"
export type {
  PhysicsPipelineConfig,
  PhysicsPipelineControlSurface,
  PhysicsPlotBounds,
  PhysicsPipelineSnapshot,
  PhysicsPipelineTickResult,
  PhysicsLifecycleObservationEventType,
  PhysicsLifecycleObservationEvent,
  PhysicsLifecycleObservationRecord,
  PhysicsPipelineExecution,
  PhysicsQueuedSpawn,
  PhysicsSpawnPacing,
  PhysicsSpawnPacingOptions,
  PhysicsSpawnTimeAccessor
} from "./stream/physics/PhysicsPipelineStore"
export type {
  PhysicsBodyBudgetAction,
  PhysicsBodyBudgetDecision,
  PhysicsBodyBudgetInput,
  PhysicsBodyBudgetOptions,
  PhysicsBodyBudgetState
} from "./stream/physics/PhysicsBodyBudget"
export type {
  PhysicsSedimentAccessor,
  PhysicsSedimentBinSnapshot,
  PhysicsSedimentColumn,
  PhysicsSedimentConfig,
  PhysicsSedimentHeightfieldOptions,
  PhysicsSedimentTotals,
  PhysicsSedimentValueAccessor,
  RunningStatsSnapshot
} from "./stream/physics/PhysicsSediment"
export type {
  PhysicsBodyShape,
  PhysicsBodySpec,
  PhysicsBodyState,
  PhysicsColliderBodyFilter,
  PhysicsColliderBodyFilterSpec,
  PhysicsColliderShape,
  PhysicsColliderSpec,
  PhysicsKernelOptions,
  PhysicsSpringSpec
} from "./stream/physics/PhysicsKernel"

// Dependency enactment and directed blocker reachability.
export { ChainReactionChart } from "./charts/physics/ChainReactionChart"
export type {
  ChainReactionChartProps,
  ChainReactionChartHandle,
  ChainReactionMode,
  ChainReactionInsight,
  ChainReactionObservation,
  ChainReactionMachineState
} from "./charts/physics/ChainReactionChart"
export {
  compileDependencyMachine,
  routeDependencyTracks,
  createLogicalJoin,
  replayStateTransitions,
  calculateBlockerAmplification
} from "./charts/physics/dependencyMachine"
export type {
  DependencyAccessor,
  DependencyTaskStatus,
  DependencyMachineAccessors,
  CompileDependencyMachineOptions,
  DependencyMachineDiagnosticCode,
  DependencyMachineDiagnostic,
  DependencyMachineNode,
  DependencyMachineEdge,
  DependencyMachine,
  DependencyPoint,
  DependencyTrackDimensions,
  DependencyTrackOptions,
  DependencyTaskPlacement,
  DependencySocketPlacement,
  DependencyTrackRoute,
  DependencyTrackLayout,
  LogicalJoinSnapshot,
  LogicalJoin,
  DependencyReplayEvent,
  DependencyReplayClock,
  DependencyReplayState,
  BlockerAmplification,
  BlockerAmplificationOptions
} from "./charts/physics/dependencyMachine"

// Re-export the neutral core so physics consumers can compose one encoding
// without importing the root entry as a second dependency.
export {
  compileMotionEncoding,
  resolveMotionAccessor,
  resolveMotionAge,
  opacityFromAge,
  resolveMotionVector,
  deriveMotionVector
} from "./charts/shared/motionEncoding"
export type {
  MotionEncodingConstant,
  MotionEncodingAccessor,
  MotionTimeBasis,
  MotionTimeUnit,
  MotionCoordinateSpace,
  MotionTimeEncoding,
  MotionPlacementEncoding,
  MotionKinematicsEncoding,
  MotionProcessEncoding,
  MotionAccessibleEncoding,
  MotionEncoding,
  ResolvedMotionEncodingRow,
  MotionEncodingCompilation,
  CompileMotionEncodingOptions,
  ResolveMotionAgeOptions,
  ResolvedMotionAge,
  MotionAgeOpacityType,
  MotionAgeOpacityOptions,
  MotionPoint,
  ResolvedMotionVector
} from "./charts/shared/motionEncoding"

// Declarative threshold-aware particle style rules (GaltonBoard/Pile/CollisionSwarm/EventDrop `styleRules`) + hatch fills.
export {
  resolveStyleRules,
  matchesThreshold,
  ruleMatches,
  makeRuleValueResolver,
  composeStyleRules
} from "./charts/shared/styleRules"
export type {
  StyleRule,
  StyleRuleStyle,
  StyleRuleThreshold,
  StyleRuleContext,
  StyleRulePredicate
} from "./charts/shared/styleRules"
export {
  isHatchFill,
  hatchPatternDef,
  resolveSvgFill,
  hatchFillId
} from "./charts/shared/hatchFill"
export type { HatchFill } from "./charts/shared/hatchFill"
export type { FillPattern, FillPatternSpec, FillPatternShape, FillPatternDensityRamp, FillPatternOpacityRamp, FillPatternMotion, FillPatternDirection, FillPatternCellFn, FillPatternCellContext, FillPatternCellEdge, FillPatternCellMark } from "./stream/fillPattern/types"
export { preloadFillPatterns } from "./stream/fillPattern/runtime"
export { dataStateLegend } from "./charts/shared/dataStateLegend"
export type { DataStateLegendOptions, DataStateSwatchContext } from "./charts/shared/dataStateLegend"
export type { DataState } from "./charts/shared/dataState"
export type { DataStateLook, DataStateLooks, DataStateLookSet, DataStateMarkKind } from "./stream/dataStateStyle"

export { EventDropLedger } from "./charts/physics/eventDropLedger"
export { registerPhysicsLivePrograms } from "./charts/physics/registerPhysicsLivePrograms"
export type {
  EventDropLedgerRow,
  EventDropWatermark,
  EventDropWatermarkOptions,
  EventDropLedgerEvent
} from "./charts/physics/eventDropLedger"
export type {
  EventDropChartHandle,
  EventDropClock
} from "./charts/physics/useEventDropHandle"
export type {
  EventDropSource,
  EventDropSourceRail
} from "./charts/physics/eventDropSources"
export type { PhysicsCanvasTheme } from "./stream/physics/PhysicsCanvasTheme"
export type { GlyphDef, GlyphPart } from "./stream/glyphDef"
// Physics overlays receive size and margin; scale-aware frame types live in the
// corresponding XY/ordinal/network/geo entries.
export type { FrameGraphicsProp } from "./stream/useFrame"
// `Datum` is the default row type of the frame props and style rules exported here, so a
// consumer that infers a type from them can name it.
export type { Datum } from "./charts/shared/datumTypes"
