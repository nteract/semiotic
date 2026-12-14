import { networkFrameDefaultMargin } from "../stream/frameDefaultMargins"
import { resolveAxisFreeMarginDefaults } from "../charts/shared/chartMode"
import type { Datum } from "../charts/shared/datumTypes"
import type { ChartConfig } from "./serverChartConfigShared"
import { flowStyles } from "./serverChartConfigNetworkStyles"

/**
 * Frame props the ChordDiagram HOC forwards unchanged. Each key is set only
 * when the caller supplied it, so the frame's own defaults still apply.
 */
function chordFrameAccessors(rest: Datum): Datum {
  const nodeIDAccessor = rest.nodeIdAccessor ?? rest.nodeIDAccessor
  return {
    ...(nodeIDAccessor != null && { nodeIDAccessor }),
    ...(rest.sourceAccessor != null && { sourceAccessor: rest.sourceAccessor }),
    ...(rest.targetAccessor != null && { targetAccessor: rest.targetAccessor }),
    ...(rest.sortGroups != null && { sortGroups: rest.sortGroups }),
    ...(rest.nodeLabel != null && { nodeLabel: rest.nodeLabel }),
  }
}

export const chordDiagram: ChartConfig = {
  frameType: "network",
  layout: { margin: (_props, resolved) => resolveAxisFreeMarginDefaults(resolved, networkFrameDefaultMargin("chord")) },
  buildProps: (data, colorBy, colorScheme, common, rest) => {
    return {
      chartType: "chord",
      nodes: rest.nodes,
      edges: rest.edges,
      ...chordFrameAccessors(rest),
      valueAccessor: rest.valueAccessor,
      padAngle: rest.padAngle,
      groupWidth: rest.groupWidth,
      edgeOpacity: rest.edgeOpacity,
      showLabels: rest.showLabels,
      colorBy,
      edgeColorBy: rest.edgeColorBy,
      colorScheme,
      ...flowStyles("chord", colorBy, colorScheme, common, rest),
      // `...common` last, mirroring the HOC's trailing `{...frameProps}`.
      ...common,
      showLegend: (common.showLegend ?? Boolean(colorBy)) && Boolean(colorBy)
    }
  }
}
