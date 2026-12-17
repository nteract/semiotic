import { networkFrameDefaultMargin } from "../stream/frameDefaultMargins"
import { resolveAxisFreeMarginDefaults } from "../charts/shared/chartMode"
import type { Datum } from "../charts/shared/datumTypes"
import { createColorScale, getColor, resolveDefaultFill } from "../charts/shared/colorUtils"
import { mergeShapeStyle } from "../charts/shared/mergeShapeStyle"
import { styleRulesToNodeStyle } from "../charts/shared/styleRules"
import type { ChartConfig } from "./serverChartConfigShared"
import { resolveForceEdgeStyle } from "./serverChartConfigNetworkStyles"
import { resolveTheme } from "./themeResolver"

export const forceDirectedGraph: ChartConfig = {
  frameType: "network",
  layout: { margin: (_props, resolved) => resolveAxisFreeMarginDefaults(resolved, networkFrameDefaultMargin("force")) },
  buildProps: (data, colorBy, colorScheme, common, rest) => {
    const edgeStyle = resolveForceEdgeStyle(rest)
    const themeCategorical = resolveTheme(
      common.theme as Parameters<typeof resolveTheme>[0]
    ).colors.categorical
    const categoryIndexMap = new Map<string, number>()
    // Assign palette colors by first appearance, like the HOC and the SSR
    // legend; without a scale getColor hashes categories into another palette.
    const nodeRows = (Array.isArray(rest.nodes) ? rest.nodes : []) as Datum[]
    const colorKey = typeof colorBy === "string" ? colorBy : "__ssrForceColorBy"
    const colorScale = colorBy
      ? createColorScale(
          typeof colorBy === "function"
            ? nodeRows.map((d) => ({ ...d, __ssrForceColorBy: (colorBy as (node: Datum) => unknown)(d) }))
            : nodeRows,
          colorKey,
          (colorScheme ?? common.colorScheme ?? themeCategorical) as
            string | string[] | Record<string, string>
        )
      : undefined
    const baseNodeStyle =
      rest.nodeStyle ??
      ((d: Datum) => {
        const raw = (d?.data as Datum) || d
        return {
          // ForceDirectedGraph is monocolor until colorBy is
          // requested; the network layout's palette fallback would otherwise
          // assign a different color to each node on SSR.
          fill: colorBy
            ? getColor(
                raw,
                colorBy as string | ((node: Datum) => string),
                colorScale
              )
            : resolveDefaultFill(
                undefined,
                themeCategorical,
                colorScheme,
                undefined,
                categoryIndexMap
              ),
          ...(typeof rest.nodeSize === "number" && { r: rest.nodeSize })
        }
      })
    const ruleNodeStyle = styleRulesToNodeStyle(
      rest.styleRules,
      colorBy as string | ((d: Datum) => unknown) | undefined,
      typeof rest.nodeSize === "number" ? undefined : rest.nodeSize
    )
    const ruledNodeStyle = ruleNodeStyle
      ? (d: Datum, index?: number) => ({
          ...baseNodeStyle(d),
          ...ruleNodeStyle(d, index)
        })
      : baseNodeStyle
    // Node-only props win over the generic primitives, matching the HOC's
    // documented `nodeStroke ?? stroke` precedence.
    const configuredNodeStyle = mergeShapeStyle(ruledNodeStyle, {
      stroke: (rest.nodeStroke ?? rest.stroke) as string | undefined,
      strokeWidth: (rest.nodeStrokeWidth ?? rest.strokeWidth) as
        number | undefined,
      opacity: rest.opacity as number | undefined
    })
    return {
      chartType: "force",
      nodes: rest.nodes,
      edges: rest.edges,
      // Accept the canonical `nodeIdAccessor` (and the legacy `nodeIDAccessor`
      // alias), matching the HOC and the other network SSR configs.
      nodeIDAccessor: rest.nodeIdAccessor || rest.nodeIDAccessor,
      sourceAccessor: rest.sourceAccessor,
      targetAccessor: rest.targetAccessor,
      colorBy,
      colorScheme,
      iterations: rest.iterations,
      edgePortGap: rest.edgePortGap,
      forceStrength: rest.forceStrength,
      nodeLabel: rest.nodeLabel,
      nodeSize: rest.nodeSize ?? 8,
      nodeSizeRange: rest.nodeSizeRange,
      nodeStyle: configuredNodeStyle,
      edgeStyle,
      // `...common` last, mirroring the HOC's trailing `{...frameProps}`: an
      // explicit frameProps nodeStyle/edgeStyle is the documented escape hatch
      // and outranks the primitive overlay on both paths.
      ...common,
      showLabels: common.showLabels ?? rest.showLabels ?? false,
      showLegend: (common.showLegend ?? Boolean(colorBy)) && Boolean(colorBy)
    }
  }
}
