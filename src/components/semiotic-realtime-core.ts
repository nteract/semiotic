/**
 * Established primary realtime runtime surface.
 *
 * Despite its `/core` name, this entry includes React Stream
 * Frames, chart HOCs, and tooltips alongside buffer/aggregation helpers. It is
 * a client entry. Use narrower data utilities from `semiotic/utils/core` when
 * a React-free server surface is required.
 */

import StreamXYFrame from "./stream/StreamXYFrame"
import StreamNetworkFrame from "./stream/StreamNetworkFrame"

// Data structures
import { RingBuffer } from "./realtime/RingBuffer"
import { IncrementalExtent } from "./realtime/IncrementalExtent"
import { RunningStats } from "./realtime/RunningStats"
import {
  WindowAccumulator,
  statValue,
  bandBounds,
} from "./realtime/WindowAccumulator"
import { TDigest } from "./realtime/TDigest"
import { HyperLogLog } from "./realtime/HyperLogLog"
import { applyChangelog } from "./realtime/applyChangelog"
import { parseWindowDuration } from "./realtime/parseWindowDuration"
import { ReorderBuffer } from "./realtime/ReorderBuffer"

// Chart HOCs
import { RealtimeLineChart } from "./charts/realtime/RealtimeLineChart"
import { RealtimeHistogram, TemporalHistogram } from "./charts/realtime/RealtimeHistogram"
import { RealtimeSwarmChart } from "./charts/realtime/RealtimeSwarmChart"
import { RealtimeWaterfallChart } from "./charts/realtime/RealtimeWaterfallChart"
import { RealtimeHeatmap } from "./charts/realtime/RealtimeHeatmap"

export { registerBuiltInXYPlugins } from "./stream/xyPlugins/registerBuiltIn"

export {
  StreamXYFrame,
  StreamNetworkFrame,
  RingBuffer,
  IncrementalExtent,
  RunningStats,
  WindowAccumulator,
  statValue,
  bandBounds,
  TDigest,
  HyperLogLog,
  applyChangelog,
  parseWindowDuration,
  ReorderBuffer,
  RealtimeLineChart,
  RealtimeHistogram,
  TemporalHistogram,
  RealtimeSwarmChart,
  RealtimeWaterfallChart,
  RealtimeHeatmap
}

export {
  Tooltip,
  TooltipRoot,
  MultiLineTooltip,
  MultiPointTooltip,
  hasOwnTooltipChrome,
  hasTooltipContent,
  markTooltipChrome,
} from "./Tooltip/Tooltip"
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

// Windowed aggregation types
export type {
  WindowType,
  AggregateStat,
  AggregateBand,
  WindowAccumulatorConfig,
  AggregatedWindow,
} from "./realtime/WindowAccumulator"
export type {
  ChangelogOp,
  ApplyChangelogOptions,
  ApplyChangelogResult,
} from "./realtime/applyChangelog"
export type { AggregateConfig, AggregatedRealtimeDatum } from "./charts/realtime/aggregate"

// Event-time ingestion types
export type {
  LatePolicy,
  ReorderBufferConfig,
  ReorderResult,
} from "./realtime/ReorderBuffer"
export type { EventTimeConfig } from "./charts/realtime/eventTime"

// Types
export type {
  RealtimeLineChartHandle,
  RealtimeLineChartProps
} from "./charts/realtime/RealtimeLineChart"
export type { RealtimeHistogramProps, TemporalHistogramProps } from "./charts/realtime/RealtimeHistogram"
export type {
  CategoricalLegendConfig,
  GradientLegendConfig,
  GradientLegendValue,
  LegendGroup,
  LegendItem,
  LegendLayout,
  LegendValue,
} from "./types/legendTypes"
export type { RealtimeSwarmChartProps } from "./charts/realtime/RealtimeSwarmChart"
export type { RealtimeWaterfallChartProps } from "./charts/realtime/RealtimeWaterfallChart"
export type { RealtimeHeatmapProps } from "./charts/realtime/RealtimeHeatmap"
export type {
  FrameTextAnnotation,
  FrameTextPosition,
} from "./charts/shared/frameTextAnnotation"

export type {
  ArrowOfTime,
  WindowMode,
  ThresholdType,
  LineStyle,
  BarStyle,
  ValueBand,
  WaterfallStyle,
  SwarmStyle,
  AnnotationContext,
  CrosshairStyle,
  HoverAnnotationConfig,
  HoverData,
  HistogramBinDatum,
  RealtimeFrameHandle
} from "./realtime/types"

// Authored rows behind a histogram bin, stacked segment, or `categories`
// entry, read from the datum or from the hover that wraps it.
export { getSourceRows } from "./store/selectionProvenance"
// A histogram bin as the chart's selection matching sees it, for finding the
// bins a selection matches outside the chart.
export { histogramBinSelectionDatum } from "./charts/realtime/histogramSelectionCoverage"

export type {
  Style,
  StreamXYFrameProps,
  StreamXYFrameHandle,
  StreamChartType,
  SourceLiveness,
  StalenessConfig,
  DecayConfig,
  PulseConfig
} from "./stream/types"

export type {
  StreamNetworkFrameProps,
  StreamNetworkFrameHandle,
  NetworkChartType
} from "./stream/networkTypes"

// Shared lifecycle classifier — used by the annotation freshness
// surface today, available to future banded-decay / banded-staleness
// opt-ins without each system re-implementing the schedule.
export { bandFromAge, DEFAULT_LIFECYCLE_THRESHOLDS } from "./realtime/lifecycleBands"
export type { LifecycleBand, LifecycleBandThresholds } from "./realtime/lifecycleBands"

// Runtime-neutral motion encodings shared with physics adapters.
export {
  compileMotionEncoding,
  resolveMotionAccessor,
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
  MotionAgeOpacityType,
  MotionAgeOpacityOptions,
  MotionPoint,
  ResolvedMotionVector
} from "./charts/shared/motionEncoding"

// Data states and the fill patterns they draw with, for realtime charts.
export { preloadFillPatterns } from "./stream/fillPattern/runtime"
export { dataStateLegend } from "./charts/shared/dataStateLegend"
export type { DataStateLegendOptions, DataStateSwatchContext } from "./charts/shared/dataStateLegend"
export type { DataState } from "./charts/shared/dataState"
export type { DataStateLook, DataStateLooks, DataStateLookSet, DataStateMarkKind } from "./stream/dataStateStyle"
export type { XZone, ResolvedXZone, ResolvedXBin, BinSizeSpec } from "./stream/xZoneTypes"
export type { HistogramBarWidth } from "./charts/realtime/RealtimeHistogram.types"
// `Datum` is the default row type of the frame props and style rules exported here, so a
// consumer that infers a type from them can name it.
export type { Datum } from "./charts/shared/datumTypes"
