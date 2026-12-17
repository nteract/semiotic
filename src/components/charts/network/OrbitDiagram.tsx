"use client"
import { ORBIT_DIAGRAM_SIZE } from "../shared/chartSizeDefaultsNetwork"
import type { LegendValue } from "../../types/legendTypes"
import type { NetworkPerspectiveProps } from "../shared/networkPerspectiveProps"
import type { Datum } from "../shared/datumTypes"
import type { SemanticInteractionContext } from "../shared/semanticInteractions"
import * as React from "react"
import { useMemo } from "react"
import { orbitLayoutPlugin } from "../../stream/layouts/orbitLayoutPlugin"
import { ensureLayoutPlugin } from "../../stream/layouts/registry"
import { registerNetworkPerspective } from "../../stream/networkPerspectiveRuntime"
import StreamNetworkFrame from "../../stream/StreamNetworkFrame"
import type { StreamNetworkFrameProps } from "../../stream/networkTypes"
import { getColor, DEPTH_PALETTE_COLORS, DEFAULT_COLORS, COLOR_SCHEMES } from "../shared/colorUtils"
import {
  flattenHierarchy,
  wrapNetworkNodeStyleWithSelection,
} from "../shared/networkUtils"
import type { BaseChartProps } from "../shared/types"
import { normalizeTooltip, type TooltipProp } from "../../Tooltip/Tooltip"
import { useChartMode, resolveDefaultFill } from "../shared/hooks"
import type { LegendInteractionMode, LegendPosition } from "../shared/hooks"
import { resolveAxisFreeMarginDefaults } from "../shared/chartMode"
import { useNetworkChartSetup } from "../shared/useNetworkChartSetup"
import { mergeShapeStyle } from "../shared/mergeShapeStyle"
import type { FrameStyleSelectionWrapper } from "../shared/frameStyleProps"
import { useSelectionAwareFrameStyle } from "../shared/useSelectionAwareFrameStyle"
import ChartError from "../shared/ChartError"
import { validateObjectData } from "../shared/validateChartData"
import { buildCustomBehaviorProps } from "../shared/streamPropsHelpers"
import {
  composeStyleRules,
  makeNodeRuleContext,
  type StyleRule,
} from "../shared/styleRules"
import { withChartErrorBoundary } from "../shared/withChartErrorBoundary"

// Registered at render (not import) so unused charts stay tree-shakeable.
function ensureOrbitDiagramRegistrations(): void {
  ensureLayoutPlugin("orbit", orbitLayoutPlugin)
  registerNetworkPerspective()
}

// ── Orbit layout types (kept for API compatibility) ──────────────────

export interface OrbitNode {
  datum: Datum
  x: number
  y: number
  ring: number
  angle: number
  depth: number
  parent?: OrbitNode
  children?: OrbitNode[]
  id?: string
}

type OrbitMode = "flat" | "solar" | "atomic" | number[]

// ── OrbitDiagram props ──────────────────────────────────────────────────

export interface OrbitDiagramProps<TDatum extends Datum = Datum> extends BaseChartProps {
  /** Hierarchical data — single root object with children */
  data: TDatum
  /** How to access children from each datum @default "children" */
  childrenAccessor?: string | ((d: TDatum) => TDatum[] | null | undefined)
  /** How to identify each node @default "name" */
  nodeIdAccessor?: string | ((d: Datum) => string)
  /** Field or function for node color */
  colorBy?: string | ((d: Datum) => string)
  /** Color scheme @default "category10" */
  colorScheme?: string | string[] | Record<string, string>
  /** Color by hierarchy depth instead of field @default false */
  colorByDepth?: boolean
  /** Ordered data-aware node styling. Rules see the authored hierarchy node. */
  styleRules?: StyleRule[]
  /**
   * Draw the laid-out network in a parallel projection: `"isometric"`,
   * `"pixel"`, `"dimetric"`, `"military"`, `"cabinet"`, or a config object.
   * See {@link NetworkPerspectiveProps.perspective}. @default "flat"
   */
  perspective?: NetworkPerspectiveProps["perspective"]
  /**
   * Ring arrangement mode:
   * - "flat": all children in one ring
   * - "solar": one child per ring
   * - "atomic": [2, 8] electron shell pattern
   * - number[]: custom ring capacities (last value repeats)
   * @default "flat"
   */
  orbitMode?: OrbitMode
  /** Space link endpoints around each node by at least this many degrees, capped at 360 / degree. */
  edgePortGap?: number
  /** Ring size divisor per depth. Larger = tighter orbits. @default 2.95 */
  orbitSize?: number | ((node: Datum) => number)
  /** Orbit speed in degrees per frame @default 0.25 */
  speed?: number
  /** Per-node speed modifier @default (node) => 1 / (node.depth + 1) */
  revolution?: (node: Datum) => number
  /**
   * Built-in revolution style presets:
   * - "locked": children rotate with parent at decreasing speed (default)
   * - "decay": each depth level progressively slower, independent of parent
   * - "alternate": odd-depth rings reverse direction
   * Ignored when `revolution` function is provided.
   * @default "locked"
   */
  revolutionStyle?: "locked" | "decay" | "alternate"
  /** Vertical squash for elliptical orbits. 1 = circle, 0.5 = ellipse @default 1 */
  eccentricity?: number | ((node: Datum) => number)
  /** Show orbital ring paths @default true */
  showRings?: boolean
  /** Node radius. Number or function of node. @default 6 */
  nodeRadius?: number | ((node: Datum) => number)
  /** Show node labels @default false */
  showLabels?: boolean
  /** Enable animation @default true */
  animated?: boolean
  /** Tooltip configuration. Function form receives the raw datum (not OrbitNode). */
  tooltip?: TooltipProp
  /** Enable hover @default true */
  enableHover?: boolean
  /** Show a swatch + label legend. Defaults to `true` when `colorBy` is set. */
  showLegend?: boolean
  /** Additional legend content. Categorical groups follow the inferred colorBy legend. */
  legend?: LegendValue
  /** Legend position. Default `"right"`. */
  legendPosition?: LegendPosition
  legendInteraction?: LegendInteractionMode
  /** Annotation objects */
  annotations?: Array<Datum>
  /** Additional SVG content */
  foregroundGraphics?: React.ReactNode
  /** Frame props passthrough */
  frameProps?: Partial<Omit<StreamNetworkFrameProps, "data" | "size">>
}

// ── Depth palette ─────────────────────────────────────────────────────

const DEPTH_COLORS = DEPTH_PALETTE_COLORS

// ── Component ───────────────────────────────────────────────────────────

/**
 * OrbitDiagram - Visualize a hierarchy as concentric orbits with optional rotation.
 *
 * Each level of the hierarchy becomes an orbit ring at a different radius;
 * children are placed around their parent's orbit. With `animated` set
 * (the default), nodes rotate continuously at `speed`, producing a
 * planet-system feel.
 *
 * @example
 * ```tsx
 * // Static orbits
 * <OrbitDiagram
 *   data={{
 *     name: "Sun",
 *     children: [
 *       { name: "Mercury" },
 *       { name: "Venus" },
 *       { name: "Earth", children: [{ name: "Moon" }] },
 *       { name: "Mars" },
 *     ],
 *   }}
 *   childrenAccessor="children"
 *   animated={false}
 * />
 * ```
 *
 * @example
 * ```tsx
 * // Animated, depth-colored, slower rotation
 * <OrbitDiagram
 *   data={hierarchyRoot}
 *   childrenAccessor="children"
 *   colorByDepth
 *   speed={0.2}
 * />
 * ```
 */
export const OrbitDiagram = /* @__PURE__ */ withChartErrorBoundary(function OrbitDiagram<TDatum extends Datum = Datum>(
  props: OrbitDiagramProps<TDatum>
) {
  ensureOrbitDiagramRegistrations()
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
}, ORBIT_DIAGRAM_SIZE)

  const {
    data,
    margin: userMargin,
    className,
    childrenAccessor = "children",
    nodeIdAccessor = "name",
    colorBy,
    colorScheme,
    colorByDepth = false,
    styleRules,
    orbitMode = "flat",
    orbitSize = 2.95,
    speed = 0.25,
    revolution,
    revolutionStyle,
    eccentricity = 1,
    showRings = true,
    nodeRadius: nodeRadiusProp = 6,
    showLabels = false,
    animated = true,
    tooltip,
    foregroundGraphics,
    annotations,
    frameProps = {},
    onObservation,
    onClick,
    chartId,
    selection,
    linkedHover,
    loading,
    loadingContent,
    legendPosition,
    legendInteraction,
    stroke,
    strokeWidth,
    opacity,
  } = props

  const { width, height, enableHover, showLegend, title, description, summary, accessibleTable } = resolved

  // ── Flatten for color scale ──────────────────────────────────────────────
  const allNodes = useMemo(() => {
    return flattenHierarchy(data, childrenAccessor as string | ((d: Datum) => Datum[]))
  }, [data, childrenAccessor])

  // Consolidated network setup. OrbitDiagram uses tighter margin
  // defaults (10px on all sides) than the standard chart-mode
  // defaults — pass them through so the hook's margin reservation
  // retains the 10px orbit margins.
  const setup = useNetworkChartSetup({
    responsive: props,
    nodes: allNodes,
    edges: undefined,
    inferNodes: false,
    colorBy: colorByDepth ? undefined : (colorBy as string | ((d: Datum) => string) | undefined),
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
    chartType: "OrbitDiagram",
    chartId,
    marginDefaults: resolveAxisFreeMarginDefaults(resolved),
    userMargin,
    width, height,
    hasTitle: !!title,
    loading,
    loadingContent,
  })
  const categoryIndexMap = useMemo(() => new Map<string, number>(), [])
  const {
    colorScale,
    customClickBehavior,
    customHoverBehavior,
    themeCategorical,
  } = setup

  // ── Node style — d is a RealtimeNode, user data on d.data ───────────────
  // Resolve the scheme colors array for root node coloring
  const schemeColors = useMemo(() => {
    if (Array.isArray(colorScheme)) return colorScheme
    const resolved = COLOR_SCHEMES[colorScheme as keyof typeof COLOR_SCHEMES]
    return Array.isArray(resolved) ? (resolved as readonly string[]) : DEFAULT_COLORS
  }, [colorScheme])

  const baseNodeStyleFn = useMemo(() => {
    return (d: Datum) => {
      const baseStyle: Record<string, string | number> = { stroke: "#fff", strokeWidth: 1 }
      const isRoot = (d.depth ?? 0) === 0
      if (colorByDepth) {
        // Root nodes use the first color from the scheme instead of the grey depth palette
        baseStyle.fill = isRoot
          ? schemeColors[0]
          : DEPTH_COLORS[(d.depth || 0) % DEPTH_COLORS.length]
      } else if (colorBy) {
        baseStyle.fill = getColor(d.data || d, colorBy as string | ((d: Datum) => string), colorScale)
      } else {
        baseStyle.fill = resolveDefaultFill(undefined, themeCategorical, colorScheme, undefined, categoryIndexMap)
      }
      baseStyle.opacity = isRoot ? 1 : 0.85
      return baseStyle
    }
  }, [colorBy, colorByDepth, colorScale, schemeColors, themeCategorical, colorScheme, categoryIndexMap])

  const nodeRuleContext = useMemo(
    () => makeNodeRuleContext(
      colorBy as string | ((d: Datum) => unknown) | undefined,
      "value",
    ),
    [colorBy],
  )
  const ruledNodeStyleFn = useMemo(
    () => composeStyleRules(
      baseNodeStyleFn,
      styleRules,
      nodeRuleContext,
      (d) => d.data || d,
    ),
    [baseNodeStyleFn, styleRules, nodeRuleContext],
  )

  const nodeStyleFn = useMemo(
    () => mergeShapeStyle(ruledNodeStyleFn, { stroke, strokeWidth, opacity }),
    [ruledNodeStyleFn, stroke, strokeWidth, opacity]
  )
  const nodeStyle = useMemo(
    () => wrapNetworkNodeStyleWithSelection(
      nodeStyleFn,
      setup.effectiveSelectionHook,
      setup.resolvedSelection,
    ),
    [nodeStyleFn, setup.effectiveSelectionHook, setup.resolvedSelection],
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

  // Edge style — use semi-transparent grey that works in both light and dark mode
  // (canvas cannot resolve "currentColor")
  const edgeStyleFn = useMemo(() => {
    return () => ({ stroke: "rgba(128,128,128,0.35)", strokeWidth: 0.5, opacity: 1 })
  }, [])

  // Unwrap RealtimeNode wrapper — StreamNetworkFrame's hover payload has
  // data: RealtimeNode, and the user's raw datum is on RealtimeNode.data
  const wrappedHoverBehavior = useMemo(() => {
    return (hover: Datum | null, interaction?: SemanticInteractionContext) => {
      if (hover && hover.data && hover.data.data !== undefined) {
        customHoverBehavior({ ...hover, data: hover.data.data }, interaction)
      } else {
        customHoverBehavior(hover, interaction)
      }
    }
  }, [customHoverBehavior])

  const wrappedClickBehavior = useMemo(() => {
    return (click: Datum | null, interaction?: SemanticInteractionContext) => {
      if (click && click.data && click.data.data !== undefined) {
        customClickBehavior({ ...click, data: click.data.data }, interaction)
      } else {
        customClickBehavior(click, interaction)
      }
    }
  }, [customClickBehavior])

  // Validate
  const error = validateObjectData({ componentName: "OrbitDiagram", data })
  if (error) return <ChartError componentName="OrbitDiagram" message={error} width={width} height={height} />

  // ── Loading guard (deferred to after all hooks) ────────────────────────
  if (setup.loadingEl) return setup.loadingEl

  return (
    <StreamNetworkFrame
        chartType="orbit"
        {...(data != null && { data })}
        size={[width, height]}
        responsiveWidth={props.responsiveWidth}
        responsiveHeight={props.responsiveHeight}
        maxDevicePixelRatio={props.maxDevicePixelRatio}
        margin={setup.margin}
        {...setup.legendBehaviorProps}
        nodeIDAccessor={nodeIdAccessor}
        childrenAccessor={childrenAccessor as string | ((d: Datum) => Datum[])}
        nodeStyle={nodeStyle}
        edgeStyle={edgeStyleFn}
        colorBy={colorBy}
        colorScheme={setup.effectivePalette}
        colorByDepth={colorByDepth}
        nodeSize={nodeRadiusProp}
        nodeLabel={showLabels ? nodeIdAccessor : undefined}
        showLabels={showLabels}
        enableHover={animated ? false : enableHover}
        tooltipContent={!animated ? (tooltip === false ? () => null : (normalizeTooltip(tooltip) || undefined)) : undefined}
        {...buildCustomBehaviorProps({
          linkedHover,
          selection,
          onObservation,
          onClick,
          mobileInteraction: setup.mobileInteraction,
          customHoverBehavior: wrappedHoverBehavior,
          customClickBehavior: wrappedClickBehavior,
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
        foregroundGraphics={foregroundGraphics}
        annotations={annotations}
        className={className}
        title={title}
        description={description}
        summary={summary}
        orbitMode={orbitMode}
        edgePortGap={props.edgePortGap}
        orbitSize={orbitSize}
        orbitSpeed={speed}
        orbitRevolution={revolution}
        orbitRevolutionStyle={revolutionStyle}
        orbitEccentricity={eccentricity}
        orbitShowRings={showRings}
        orbitAnimated={animated}
        accessibleTable={accessibleTable}
        {...(props.animate != null && { animate: props.animate })}
        perspective={props.perspective}
        {...frameProps}
        {...(userNodeStyle && { nodeStyle: userNodeStyle })}
      />
  )
}, "OrbitDiagram", ORBIT_DIAGRAM_SIZE)

