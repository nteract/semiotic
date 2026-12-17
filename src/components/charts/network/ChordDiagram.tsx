"use client"
import { resolveAxisFreeMarginDefaults } from "../shared/chartMode"
import { networkFrameDefaultMargin } from "../../stream/frameDefaultMargins"
import { CHORD_DIAGRAM_SIZE } from "../shared/chartSizeDefaultsNetwork"
import type { LegendValue } from "../../types/legendTypes"
import type { NetworkPerspectiveProps } from "../shared/networkPerspectiveProps"
import type { Datum } from "../shared/datumTypes"
import { useFrameImperativeHandle } from "../shared/useFrameImperativeHandle"
import * as React from "react"
import { useMemo, forwardRef, useRef } from "react"
import { chordLayoutPlugin } from "../../stream/layouts/chordLayoutPlugin"
import { ensureLayoutPlugin } from "../../stream/layouts/registry"
import { registerNetworkPerspective } from "../../stream/networkPerspectiveRuntime"
import StreamNetworkFrame from "../../stream/StreamNetworkFrame"
import type { StreamNetworkFrameProps, StreamNetworkFrameHandle } from "../../stream/networkTypes"
import type { RealtimeFrameHandle } from "../../realtime/types"
import { getColor, COLOR_SCHEMES, DEFAULT_COLORS } from "../shared/colorUtils"
import type { BaseChartProps, ChartAccessor } from "../shared/types"
import { normalizeTooltip, type TooltipProp } from "../../Tooltip/Tooltip"
import {
  NETWORK_CELL_BORDER,
  chordRibbonStyle,
  createEdgeStyleFn,
  wrapNetworkEdgeStyleWithSelection,
  wrapNetworkNodeStyleWithSelection,
} from "../shared/networkUtils"
import { useChartMode, resolveDefaultFill } from "../shared/hooks"
import type { LegendInteractionMode, LegendPosition } from "../shared/hooks"
import { useNetworkChartSetup } from "../shared/useNetworkChartSetup"
import { mergeShapeStyle } from "../shared/mergeShapeStyle"
import type { FrameStyleSelectionWrapper } from "../shared/frameStyleProps"
import { useSelectionAwareFrameStyle } from "../shared/useSelectionAwareFrameStyle"
import { composeStyleRules, makeNodeRuleContext, type StyleRule } from "../shared/styleRules"
import ChartError from "../shared/ChartError"
import { validateNetworkData } from "../shared/validateChartData"
import { buildCustomBehaviorProps } from "../shared/streamPropsHelpers"
import { withChartErrorBoundary } from "../shared/withChartErrorBoundary"

// Registered at render (not import) so unused charts stay tree-shakeable.
function ensureChordDiagramRegistrations(): void {
  ensureLayoutPlugin("chord", chordLayoutPlugin)
  registerNetworkPerspective()
}

/**
 * ChordDiagram component props
 */
export interface ChordDiagramProps<TNode extends Datum = Datum, TEdge extends Datum = Datum> extends BaseChartProps {
  nodes?: TNode[]
  edges?: TEdge[]
  sourceAccessor?: ChartAccessor<TEdge, string>
  targetAccessor?: ChartAccessor<TEdge, string>
  valueAccessor?: ChartAccessor<TEdge, number>
  nodeIdAccessor?: ChartAccessor<TNode, string>
  colorBy?: ChartAccessor<TNode, string>
  colorScheme?: string | string[] | Record<string, string>
  /**
   * Declarative, threshold-aware node styling (see ForceDirectedGraph).
   * Ordered `{ when, style }` rules; last applicable rule wins. Rules see the
   * raw node object. A rule `fill` may be a color or a HatchFill.
   */
  styleRules?: StyleRule[]
  /**
   * Draw the laid-out network in a parallel projection: `"isometric"`,
   * `"pixel"`, `"dimetric"`, `"military"`, `"cabinet"`, or a config object.
   * See {@link NetworkPerspectiveProps.perspective}. @default "flat"
   */
  perspective?: NetworkPerspectiveProps["perspective"]
  edgeColorBy?: "source" | "target" | ((d: Datum) => string)
  padAngle?: number
  groupWidth?: number
  /** Compare D3 chord group indices to control their angular order. */
  sortGroups?: (a: number, b: number) => number
  nodeLabel?: ChartAccessor<TNode, string>
  showLabels?: boolean
  enableHover?: boolean
  /** Show a swatch + label legend. Defaults to `true` when `colorBy` is set. */
  showLegend?: boolean
  /** Additional legend content. Categorical groups follow the inferred colorBy legend. */
  legend?: LegendValue
  /** Legend position. Default `"right"`. */
  legendPosition?: LegendPosition
  legendInteraction?: LegendInteractionMode
  edgeOpacity?: number
  tooltip?: TooltipProp
  frameProps?: Partial<Omit<StreamNetworkFrameProps, "edges" | "size">>
}

/**
 * ChordDiagram - Visualize bidirectional flows between a small set of categories.
 *
 * Each node is a wedge around a circle; ribbons inside connect nodes whose
 * `valueAccessor` describes the flow magnitude. Best for ≤30 categories
 * with a square many-to-many relationship matrix.
 *
 * For directed many-step flows prefer {@link SankeyDiagram}; for
 * unbounded networks prefer {@link ForceDirectedGraph}.
 *
 * @example
 * ```tsx
 * // Trade flows between regions
 * <ChordDiagram
 *   nodes={[{ id: "EMEA" }, { id: "Americas" }, { id: "APAC" }]}
 *   edges={[
 *     { source: "EMEA", target: "Americas", value: 32 },
 *     { source: "Americas", target: "APAC", value: 18 },
 *     { source: "APAC", target: "EMEA", value: 24 },
 *   ]}
 *   valueAccessor="value"
 *   showLabels
 * />
 * ```
 *
 * @example
 * ```tsx
 * // Color ribbons by source, custom padAngle
 * <ChordDiagram
 *   nodes={nodes}
 *   edges={edges}
 *   valueAccessor="value"
 *   edgeColorBy="source"
 *   padAngle={0.04}
 * />
 * ```
 */
export const ChordDiagram = /* @__PURE__ */ withChartErrorBoundary(/* @__PURE__ */ forwardRef(function ChordDiagram<TNode extends Datum = Datum, TEdge extends Datum = Datum>(props: ChordDiagramProps<TNode, TEdge>, ref: React.Ref<RealtimeFrameHandle>) {
  ensureChordDiagramRegistrations()
  const frameRef = useRef<StreamNetworkFrameHandle>(null)
    // getData exposes original edge payloads, including absent payloads.
    useFrameImperativeHandle(ref, {
    variant: "network",
    frameRef,
    overrides: {
      getData: () =>
        (frameRef.current?.getTopology()?.edges?.map((e: { data?: Datum }) => e.data) as Datum[] | undefined) ?? [],
    },
  })

  const resolved = useChartMode(props.mode, {
    width: props.width,
    height: props.height,
    enableHover: props.enableHover,
    showLegend: props.showLegend,
    showLabels: props.showLabels,
    title: props.title,
    description: props.description,
    accessibleTable: props.accessibleTable,
    summary: props.summary,
      mobileInteraction: props.mobileInteraction,
    mobileSemantics: props.mobileSemantics,
    responsiveRules: props.responsiveRules,
}, CHORD_DIAGRAM_SIZE)

  const {
    nodes,
    edges,
    margin: userMargin,
    className,
    sourceAccessor = "source",
    targetAccessor = "target",
    valueAccessor = "value",
    nodeIdAccessor = "id",
    colorBy,
    colorScheme,
    styleRules,
    edgeColorBy = "source",
    padAngle = 0.01,
    groupWidth = 20,
    sortGroups,
    nodeLabel,
    edgeOpacity = 0.5,
    tooltip,
    frameProps = {},
    onObservation,
    onClick,
    chartId,
    selection,
    linkedHover,
    loading,
    loadingContent,
    emptyContent,
    legendPosition,
    legendInteraction,
    stroke,
    strokeWidth,
    opacity,
  } = props

  const { width, height, enableHover, showLegend, showLabels = true, title, description, summary, accessibleTable } = resolved

  // Consolidated network setup. `showLegend` is auto-on when colorBy is set;
  // legend interaction shares the same categories and color scale.
  const setup = useNetworkChartSetup({
    responsive: props,
    nodes,
    edges,
    inferNodes: true,
    nodeIdAccessor,
    sourceAccessor,
    targetAccessor,
    colorBy,
    colorScheme,
    showLegend,
    legendPosition,
    legendInteraction,
    additionalLegend: props.legend,
    frameLegend: frameProps,
    selection,
    linkedHover,
    onObservation,
    onClick,
    mobileInteraction: resolved.mobileInteraction,
    mobileSemantics: resolved.mobileSemantics,
    chartType: "ChordDiagram",
    chartId,
    marginDefaults: resolveAxisFreeMarginDefaults(resolved, networkFrameDefaultMargin("chord")),
    userMargin,
    width, height,
    hasTitle: !!title,
    loading,
    loadingContent,
    emptyContent,
  })
  const categoryIndexMap = useMemo(() => new Map<string, number>(), [])
  const nodeIndexMap = useMemo(() => new Map<string, number>(), [])

  // Before push-mode category feedback arrives, let the chord plugin use its
  // built-in palette. Once the frame reports a live domain, setup can build a
  // matching scale and selection-aware styles for the pushed nodes.
  const hasColorData = setup.safeNodes.length > 0 || setup.allCategories.length > 0

  // Node style function — d is a RealtimeNode, user data on d.data
  const baseNodeStyle = useMemo(() => {
    if (!hasColorData) return undefined
    return (d: Datum, i?: number) => {
      const baseStyle: Record<string, string | number> = {
        stroke: NETWORK_CELL_BORDER,
        strokeWidth: 1
      }
      if (colorBy) {
        baseStyle.fill = getColor(d.data || d, colorBy, setup.colorScale)
      } else {
        const palette = Array.isArray(colorScheme) ? colorScheme : COLOR_SCHEMES[colorScheme as keyof typeof COLOR_SCHEMES] || DEFAULT_COLORS
          const colors = Array.isArray(palette) ? palette : DEFAULT_COLORS
        // `nodeStyle` is called with the realtime node wrapper but no reliable
        // positional index. The old `i ?? 0` fallback therefore painted every
        // CSR arc with palette[0]. Assign a stable slot from its node id.
        const id = String((d as { id?: unknown }).id ?? (d as { data?: Datum }).data?.[nodeIdAccessor as string] ?? "")
        if (!nodeIndexMap.has(id)) nodeIndexMap.set(id, nodeIndexMap.size)
        const index = (d as { index?: number }).index ?? i ?? nodeIndexMap.get(id)!
        baseStyle.fill = colors[index % colors.length]
      }
      return baseStyle
    }
  }, [hasColorData, colorBy, setup.colorScale, colorScheme, nodeIdAccessor, nodeIndexMap])

  const nodeRuleContext = useMemo(
    () => makeNodeRuleContext(colorBy as string | ((d: Datum) => unknown) | undefined),
    [colorBy],
  )

  // Overlay top-level primitive props (stroke/strokeWidth/opacity) last.
  // Declarative style rules layer over the base node color; when there's no
  // color base but rules are set, they still apply (rules-only styling).
  const nodeStyleWithoutSelection = useMemo(
    () => {
      if (!baseNodeStyle && !(styleRules && styleRules.length > 0)) return undefined
      return mergeShapeStyle(
        composeStyleRules(baseNodeStyle, styleRules, nodeRuleContext, (d) => d.data || d),
        { stroke, strokeWidth, opacity },
      )
    },
    [baseNodeStyle, styleRules, nodeRuleContext, stroke, strokeWidth, opacity]
  )
  const nodeStyle = useMemo(
    () => wrapNetworkNodeStyleWithSelection(
      nodeStyleWithoutSelection,
      setup.effectiveSelectionHook,
      setup.resolvedSelection,
    ),
    [nodeStyleWithoutSelection, setup.effectiveSelectionHook, setup.resolvedSelection],
  )

  // Edge style function — d is a RealtimeEdge
  const baseEdgeStyle = useMemo(() => {
    if (!hasColorData) return undefined
    return createEdgeStyleFn({
      edgeColorBy,
      colorBy,
      colorScale: setup.colorScale,
      nodeStyleFn: nodeStyle || ((_d: Datum) => ({ fill: resolveDefaultFill(undefined, setup.themeCategorical, colorScheme, undefined, categoryIndexMap) })),
      edgeOpacity,
      baseStyle: chordRibbonStyle(NETWORK_CELL_BORDER, edgeOpacity)
    })
  }, [hasColorData, edgeColorBy, colorBy, setup.colorScale, nodeStyle, edgeOpacity, setup.themeCategorical, colorScheme, categoryIndexMap])

  const edgeStyleWithoutSelection = useMemo(
    () => baseEdgeStyle ? mergeShapeStyle(baseEdgeStyle, { stroke, strokeWidth, opacity }) : undefined,
    [baseEdgeStyle, stroke, strokeWidth, opacity]
  )
  const edgeStyle = useMemo(
    () => wrapNetworkEdgeStyleWithSelection(
      edgeStyleWithoutSelection,
      setup.effectiveSelectionHook,
      setup.resolvedSelection,
    ),
    [edgeStyleWithoutSelection, setup.effectiveSelectionHook, setup.resolvedSelection],
  )
  // Styles passed through `frameProps` take the place of the ones above.
  // Keep them selection-aware so linked selection and legend highlighting
  // still dim the marks that do not match.
  const userNodeStyle = useSelectionAwareFrameStyle(
    frameProps.nodeStyle,
    setup.effectiveSelectionHook,
    setup.resolvedSelection,
    { wrap: wrapNetworkNodeStyleWithSelection as FrameStyleSelectionWrapper },
  )
  const userEdgeStyle = useSelectionAwareFrameStyle(
    frameProps.edgeStyle,
    setup.effectiveSelectionHook,
    setup.resolvedSelection,
    { wrap: wrapNetworkEdgeStyleWithSelection as FrameStyleSelectionWrapper },
  )

  // Node label accessor
  const nodeLabelFn = useMemo(() => {
    if (!showLabels) return undefined
    const accessor = nodeLabel || nodeIdAccessor
    if (typeof accessor === "function") return accessor
    // d is a RealtimeNode — user data lives at d.data, fall back to d.id
    return (d: Datum) => d.data?.[accessor] ?? d[accessor] ?? d.id
  }, [showLabels, nodeLabel, nodeIdAccessor])

  // Validate
  const error = validateNetworkData({
    componentName: "ChordDiagram",
    edges,
    edgesRequired: true,
  })
  if (error) return (
        <ChartError componentName="ChordDiagram" message={error} width={width} height={height} />
      )

    // ── Loading / empty guards (deferred to after all hooks) ───────────────
  if (setup.loadingEl) return setup.loadingEl
  if (setup.emptyEl) return setup.emptyEl

  return (
    <StreamNetworkFrame
      ref={frameRef}
      chartType="chord"
      {...(setup.safeNodes.length > 0 && { nodes: setup.safeNodes })}
      {...(edges != null && { edges: setup.safeEdges })}
      size={[width, height]}
      responsiveWidth={props.responsiveWidth}
      responsiveHeight={props.responsiveHeight}
      maxDevicePixelRatio={props.maxDevicePixelRatio}
      margin={setup.margin}
      {...setup.legendBehaviorProps}
      nodeIDAccessor={nodeIdAccessor}
      sourceAccessor={sourceAccessor}
      targetAccessor={targetAccessor}
      valueAccessor={valueAccessor}
      padAngle={padAngle}
      groupWidth={groupWidth}
      sortGroups={sortGroups}
      nodeStyle={nodeStyle}
      edgeStyle={edgeStyle}
      colorBy={colorBy}
      colorScheme={setup.effectivePalette}
      edgeColorBy={edgeColorBy}
      edgeOpacity={edgeOpacity}
      nodeLabel={nodeLabelFn}
      showLabels={showLabels}
      enableHover={enableHover}
      tooltipContent={tooltip === false ? () => null : normalizeTooltip(tooltip) || undefined
          }
      {...buildCustomBehaviorProps({
        linkedHover,
        selection,
        onObservation,
        onClick,
        mobileInteraction: setup.mobileInteraction,
        customHoverBehavior: setup.customHoverBehavior,
        customClickBehavior: setup.customClickBehavior,
        linkedHoverInClickPredicate: false,
      })}
      legend={setup.legend}
      legendPosition={setup.legendPosition}
      {...(legendInteraction && legendInteraction !== "none" && {
        legendHoverBehavior: setup.legendState.onLegendHover,
        legendClickBehavior: setup.legendState.onLegendClick,
        legendHighlightedCategory: setup.legendState.highlightedCategory,
        legendIsolatedCategories: setup.legendState.isolatedCategories,
      })}
      className={className}
      title={title}
      description={description}
      summary={summary}
      accessibleTable={accessibleTable}
      {...(props.animate != null && { animate: props.animate })}
      perspective={props.perspective}
      {...frameProps}
      {...(userNodeStyle && { nodeStyle: userNodeStyle })}
      {...(userEdgeStyle && { edgeStyle: userEdgeStyle })}
    />
  )
}), "ChordDiagram", CHORD_DIAGRAM_SIZE) as unknown as {
  <TNode extends Datum = Datum, TEdge extends Datum = Datum>(props: ChordDiagramProps<TNode, TEdge> & React.RefAttributes<RealtimeFrameHandle>): React.ReactElement | null
  displayName?: string
}
