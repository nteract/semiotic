import type { RealtimeResponsiveProps } from "./realtimeChartTypes"
import type * as React from "react"
import { useImperativeHandle, useMemo } from "react"
import type { HoverAnnotationConfig, RealtimeFrameHandle } from "../../realtime/types"
import type { StreamXYFrameHandle } from "../../stream/types"
import type { Datum } from "../shared/datumTypes"
import type { ChartModeInput, ChartModeResult } from "../shared/chartMode"
import { useChartMode } from "../shared/hooks"
import type {
  LegendInteractionMode,
  LegendInteractionState
} from "../shared/hooks"
import {
  wrapStyleWithSelection,
  type SelectionHookResult
} from "../shared/selectionUtils"
import type { ChartMode, SelectionConfig } from "../shared/types"

export { readRealtimeNumber, readRealtimeTime } from "./realtimeAccessors"

interface RealtimeModeProps extends Omit<ChartModeInput, "enableHover">, RealtimeResponsiveProps {
  mode?: ChartMode
  size?: [number, number]
  enableHover?: unknown
}

export function useRealtimeChartMode(
  props: RealtimeModeProps
): ChartModeResult & RealtimeResponsiveProps {
  const mode = useChartMode(props.mode, {
    width: props.size?.[0] ?? props.width,
    height: props.size?.[1] ?? props.height,
    showAxes: props.showAxes,
    showGrid: props.showGrid,
    showLegend: props.showLegend,
    enableHover: props.enableHover == null ? undefined : !!props.enableHover,
    linkedHover: props.linkedHover,
    title: props.title,
    description: props.description,
    summary: props.summary,
    accessibleTable: props.accessibleTable,
    mobileInteraction: props.mobileInteraction,
    mobileSemantics: props.mobileSemantics,
    responsiveRules: props.responsiveRules
  })
  return { ...mode, responsiveWidth: props.responsiveWidth, responsiveHeight: props.responsiveHeight }
}

/**
 * The frame's hover setting: whether the chart mode allows hover, and the
 * caller's own config (crosshair, snapping, indicator color) when it gave
 * one. The mode decides on or off; it must not flatten the config away.
 */
export function resolveRealtimeHover(
  allowed: boolean,
  enableHover: unknown
): boolean | HoverAnnotationConfig {
  return allowed && typeof enableHover === "object" && enableHover !== null
    ? (enableHover as HoverAnnotationConfig)
    : allowed
}

export function useRealtimeFrameHandle<TDatum extends Datum = Datum>(
  ref: React.Ref<RealtimeFrameHandle<TDatum>>,
  frameRef: React.RefObject<StreamXYFrameHandle | null>
): void {
  useImperativeHandle(
    ref,
    () => ({
      push: (point) => frameRef.current?.push(point),
      pushMany: (points) => frameRef.current?.pushMany(points),
      remove: (id) => (frameRef.current?.remove(id) ?? []) as TDatum[],
      update: (id, updater) =>
        (frameRef.current?.update(id, (datum) => updater(datum as TDatum)) ??
          []) as TDatum[],
      clear: () => frameRef.current?.clear(),
      getData: () => (frameRef.current?.getData() ?? []) as TDatum[],
      getScales: () => frameRef.current?.getScales() ?? null,
      replayIntro: () => frameRef.current?.replayIntro()
    }),
    [frameRef]
  )
}

const EMPTY_STYLE = () => ({})

export function useRealtimeSelectionStyle<TStyle extends Datum>(
  baseStyle: ((datum: Datum) => TStyle) | undefined,
  hooks: readonly (SelectionHookResult | null)[],
  selection: SelectionConfig | undefined,
  /** Maps a mark's datum to the datum the selection predicate tests. */
  selectionDatum?: (datum: Datum) => Datum
): ((datum: Datum) => TStyle) | undefined {
  const activeHook = hooks.find(Boolean) ?? null
  return useMemo<((datum: Datum) => TStyle) | undefined>(
    () =>
      activeHook
        ? (wrapStyleWithSelection(
            (baseStyle ?? EMPTY_STYLE) as (datum: Datum) => TStyle,
            activeHook,
            selection,
            selectionDatum
          ) as (datum: Datum) => TStyle)
        : baseStyle,
    [activeHook, baseStyle, selection, selectionDatum]
  )
}

export function buildRealtimeFrameChromeProps(
  resolved: ChartModeResult & RealtimeResponsiveProps,
  legend: LegendInteractionState,
  mode: LegendInteractionMode | undefined
) {
  return {
    responsiveWidth: resolved.responsiveWidth,
    responsiveHeight: resolved.responsiveHeight,
    title: resolved.title,
    description: resolved.description,
    summary: resolved.summary,
    accessibleTable: resolved.accessibleTable,
    legendHoverBehavior: legend.onLegendHover,
    legendClickBehavior: legend.onLegendClick,
    legendHighlightedCategory: legend.highlightedCategory,
    legendIsolatedCategories:
      mode === "isolate" ? legend.isolatedCategories : undefined
  }
}
