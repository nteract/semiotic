import type { Datum } from "../charts/shared/datumTypes"
import {
  type ChartConfig,
  type ServerAccessor,
  type ServerColorScheme,
  primitiveStyleOverrides
} from "./serverChartConfigShared"
import { flattenHierarchy, chordRibbonStyle, createEdgeStyleFn, inferNodesFromEdges } from "../charts/shared/networkUtils"
import {
  createColorScale,
  resolveCategoricalPalette,
  resolveDefaultFill,
  getColor,
  DEPTH_PALETTE_COLORS
} from "../charts/shared/colorUtils"
import { resolveTheme } from "./themeResolver"
import { mergeShapeStyle } from "../charts/shared/mergeShapeStyle"
import {
  styleRulesToNodeStyle,
  composeStyleRules,
  makeNodeRuleContext,
  type StyleRule
} from "../charts/shared/styleRules"

/** Keep hierarchy accessor and frame overrides identical across static HOCs. */
export const hierarchyFrameProps: ChartConfig["buildProps"] = (
  data,
  colorBy,
  colorScheme,
  common,
  rest
) => ({
  data,
  nodeIDAccessor: rest.nodeIdAccessor ?? rest.nodeIDAccessor ?? "name",
  childrenAccessor: rest.childrenAccessor,
  hierarchySum: rest.valueAccessor,
  colorBy,
  colorByDepth: rest.colorByDepth,
  showLabels: rest.showLabels,
  colorScheme,
  ...common,
  showLegend:
    (common.showLegend ?? Boolean(colorBy && !rest.colorByDepth)) &&
    Boolean(colorBy && !rest.colorByDepth)
})

/** Share the hierarchy HOCs' category/depth fill resolution across static layouts. */
export const createHierarchyNodeFill: (
  ...args: Parameters<ChartConfig["buildProps"]>
) => (d: Datum) => string = (data, colorBy, colorScheme, common, rest) => {
  const themeCategorical = resolveTheme(common.theme).colors.categorical
  const categoryIndexMap = new Map<string, number>()
  const nodes = flattenHierarchy(
    (data ?? null) as Datum | null,
    rest.childrenAccessor ?? "children"
  )
  const colorByFn = typeof colorBy === "function" ? colorBy : null
  const key = colorByFn
    ? "__hierarchyColor"
    : typeof colorBy === "string"
      ? colorBy
      : undefined
  const source = colorByFn
    ? nodes.map((node) => ({ __hierarchyColor: colorByFn(node) }))
    : nodes
  const scale =
    colorBy && key
      ? createColorScale(
          source,
          key,
          colorScheme ?? common.colorScheme ?? themeCategorical
        )
      : undefined
  return (d) => {
    if (rest.colorByDepth)
      return DEPTH_PALETTE_COLORS[
        Number(d?.depth || 0) % DEPTH_PALETTE_COLORS.length
      ]
    const raw = (d?.data as Datum) || d
    return colorBy
      ? getColor(
          colorByFn ? { __hierarchyColor: colorByFn(raw) } : raw,
          key!,
          scale ?? undefined
        )
      : resolveDefaultFill(
          undefined,
          themeCategorical,
          colorScheme,
          undefined,
          categoryIndexMap
        )
  }
}

/**
 * Compose user/frame node styling over a hierarchy HOC's built-in encoding,
 * then apply chart-level primitives with their documented final precedence.
 */
export function composeHierarchyNodeStyle(
  baseNodeStyle: (d: Datum) => Record<string, unknown>,
  colorBy: Parameters<ChartConfig["buildProps"]>[1],
  common: Datum,
  rest: Datum
): (d: Datum) => Record<string, unknown> {
  const ruledStyle = composeStyleRules(
    baseNodeStyle,
    rest.styleRules as StyleRule[] | undefined,
    makeNodeRuleContext(colorBy, rest.valueAccessor),
    (d) => (d?.data as Datum) || d
  )
  const userNodeStyle = common.nodeStyle || rest.nodeStyle
  const composed = !userNodeStyle
    ? ruledStyle
    : typeof userNodeStyle === "function"
      ? (d: Datum) => ({ ...ruledStyle(d), ...(userNodeStyle(d) ?? {}) })
      : (d: Datum) => ({ ...ruledStyle(d), ...userNodeStyle })
  return mergeShapeStyle(composed, primitiveStyleOverrides(rest)) as (
    d: Datum
  ) => Record<string, unknown>
}

/**
 * Mirror ForceDirectedGraph's edge primitive resolution on the static path.
 * An explicit edgeStyle remains the final escape hatch.
 */
export function resolveForceEdgeStyle(rest: Datum) {
  if (rest.edgeStyle !== undefined) return rest.edgeStyle

  const { edgeWidth, edgeColor, edgeOpacity } = rest
  const fallbackWidth = (rest.strokeWidth as number | undefined) ?? 1
  const hasPrimitives =
    edgeWidth !== undefined ||
    edgeColor !== undefined ||
    edgeOpacity !== undefined ||
    rest.stroke !== undefined ||
    rest.strokeWidth !== undefined ||
    rest.opacity !== undefined
  if (!hasPrimitives) return undefined

  return (d: Datum) => {
    const edge = (d?.data as Datum) || d
    let strokeWidth = fallbackWidth
    if (typeof edgeWidth === "number") {
      strokeWidth = edgeWidth
    } else if (typeof edgeWidth === "function") {
      strokeWidth = edgeWidth(edge)
    } else if (typeof edgeWidth === "string") {
      const raw = edge?.[edgeWidth]
      const width = typeof raw === "number" ? raw : Number(raw)
      strokeWidth = Number.isFinite(width) && width > 0 ? width : fallbackWidth
    }
    return {
      stroke: edgeColor ?? rest.stroke ?? "#999",
      strokeWidth,
      opacity: edgeOpacity ?? rest.opacity ?? 0.6
    }
  }
}

/** Rules, explicit overrides and theme defaults must agree for both flow charts. */
export function flowStyles(
  type: "sankey" | "chord",
  colorBy: ServerAccessor | undefined,
  colorScheme: ServerColorScheme,
  common: Datum,
  rest: Datum
) {
  const chord = type === "chord"
  const edges = Array.isArray(rest.edges) ? (rest.edges as Datum[]) : []
  const nodes =
    Array.isArray(rest.nodes) && (rest.nodes as Datum[]).length > 0
      ? (rest.nodes as Datum[])
      : (inferNodesFromEdges(
          [],
          edges,
          (rest.sourceAccessor || "source") as
            string | ((d: Datum) => string),
          (rest.targetAccessor || "target") as string | ((d: Datum) => string)
        ) as Datum[])
  const { categorical: themeCategorical, cellBorder, border } = resolveTheme(
    common.theme as Parameters<typeof resolveTheme>[0]
  ).colors
  const palette = resolveCategoricalPalette(
    colorScheme as string | string[] | Record<string, string> | undefined,
    themeCategorical as string[]
  )
  const colorKey = typeof colorBy === "string" ? colorBy : "__ssrFlowColorBy"
  const colorRows =
    typeof colorBy === "function"
      ? nodes.map((d) => ({ ...d, __ssrFlowColorBy: colorBy(d) }))
      : nodes
  const colorScale = colorBy
    ? createColorScale(
        colorRows,
        colorKey,
        (colorScheme ?? common.colorScheme ?? themeCategorical) as
          string | string[] | Record<string, string>
      )
    : undefined
  const nodeIndexMap = new Map<string, number>()
  const nodeIdAccessor = (rest.nodeIdAccessor ||
    rest.nodeIDAccessor ||
    "id") as string
  const baseNodeStyle = (d: Datum, i?: number) => {
    const raw = (d?.data as Datum) || d
    let fill: string
    if (colorBy) {
      fill = getColor(
        raw,
        colorBy as string | ((node: Datum) => string),
        colorScale
      ) as string
    } else if (!chord) {
      fill = resolveDefaultFill(undefined, themeCategorical, colorScheme, undefined, nodeIndexMap)
    } else {
      const id = String(
        (d as { id?: unknown }).id ?? raw?.[nodeIdAccessor] ?? ""
      )
      if (!nodeIndexMap.has(id)) nodeIndexMap.set(id, nodeIndexMap.size)
      const index =
        (d as { index?: number }).index ?? i ?? nodeIndexMap.get(id)!
      fill = palette[index % palette.length]
    }
    return {
      fill,
      // Top-level primitive styling lives in rest, outside COMMON_FRAME_PROP_KEYS.
      stroke: (rest.stroke as string | undefined) ?? (cellBorder || border),
      strokeWidth: (rest.strokeWidth as number | undefined) ?? 1,
      ...(rest.opacity !== undefined && { opacity: rest.opacity })
    }
  }
  const ruleNodeStyle = styleRulesToNodeStyle(
    rest.styleRules as Parameters<typeof styleRulesToNodeStyle>[0],
    colorBy as string | ((d: Datum) => unknown) | undefined,
    rest.valueAccessor as string | ((d: Datum) => unknown) | undefined
  )
  // The shared server helper preserves an explicitly authored nodeStyle by
  // placing it over rules. Here the first layer is only Chord's generated
  // palette/base style, so declarative rules must win just as they do in the
  // client HOC's composeStyleRules(base, rules) path.
  const configuredNodeStyle = ruleNodeStyle
    ? (d: Datum, i?: number) => ({
        ...baseNodeStyle(d, i),
        ...ruleNodeStyle(d, i)
      })
    : baseNodeStyle
  const edgeOpacity = rest.edgeOpacity ?? 0.5
  const overrides = primitiveStyleOverrides(rest)
  const edgeStyle = createEdgeStyleFn({
    edgeColorBy: rest.edgeColorBy ?? "source",
    colorBy: colorBy as string | ((d: Datum) => string) | undefined,
    colorScale,
    nodeStyleFn: configuredNodeStyle,
    edgeOpacity,
    baseStyle: chord ? chordRibbonStyle(cellBorder || border, edgeOpacity) : { stroke: "none", strokeWidth: 0 }
  })
  return {
    nodeStyle: mergeShapeStyle(
      (rest.nodeStyle || configuredNodeStyle) as (d: Datum) => Datum,
      overrides
    ),
    edgeStyle: mergeShapeStyle(
      (rest.edgeStyle || edgeStyle) as (d: Datum) => Datum,
      overrides
    ),
  }
}
