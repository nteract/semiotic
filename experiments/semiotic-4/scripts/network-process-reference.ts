// Use the same layout, mass simulation and path generators as the ProcessSankey chart.
import {
  buildProcessSankeyScenes,
  type BuildScenesInput
} from "../../../src/components/charts/network/processSankey/buildScenes"
import {
  countCrossings,
  totalEdgeLength
} from "../../../src/components/charts/network/processSankey/ordering"

type Graph = Pick<BuildScenesInput, "nodes" | "edges">

export function processView(graph: Graph, prescribed?: string[]) {
  const startTime = Math.min(...graph.edges.map((edge) => edge.startTime)) - 1
  const endTime = Math.max(...graph.edges.map((edge) => edge.endTime)) + 1
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const width = 580
  const height = 300
  const nodes = (prescribed ?? graph.nodes.map((node) => node.id)).map((id) => {
    const node = byId.get(id)!
    // In fixed-order mode, rank owns geometry. Feature groups remain available
    // to the viewer without letting the v3 group-bond pass reorder the lanes.
    return {
      id,
      label: node.label,
      group: prescribed ? undefined : node.group,
      xExtent: [startTime, endTime] as [number, number]
    }
  })
  const output = buildProcessSankeyScenes({
    nodes,
    edges: graph.edges,
    domain: [startTime, endTime],
    plotW: width,
    plotH: height,
    layoutOpts: {
      packing: "off",
      laneOrder: prescribed ? "insertion" : "crossing-min"
    },
    curves: "smooth",
    ribbonLane: "both",
    edgeOpacity: 0.55,
    colorOf: () => "#547783"
  })
  if (!output.layout || output.issues.length)
    throw Error("Invalid process reference: " + JSON.stringify(output.issues))
  const slots = output.layout.slotByNode
  const order = nodes.map((node) => node.id).sort((a, b) => slots[a] - slots[b])
  if (new Set(Object.values(slots)).size !== nodes.length)
    throw Error("Expected distinct process lanes")
  if (prescribed && order.some((id, i) => id !== prescribed[i]))
    throw Error("Rendered lanes differ from the prescribed order")
  const { bands, ribbons } = output.layoutConfig
  if (bands.length !== nodes.length || ribbons.length !== graph.edges.length)
    throw Error("Missing process mark")
  return {
    order: [order],
    crossings: countCrossings(slots, graph.edges),
    span: totalEdgeLength(slots, graph.edges),
    geometry: {
      width,
      height,
      measured: {
        pixelLength: output.layout.layoutQuality.pixelLength,
        transitOcclusion: output.layout.layoutQuality.transitOcclusion,
        verticalUtilization: output.layout.layoutQuality.verticalUtilization
      },
      timeAxis: { x0: 0, x1: width, startTime, endTime },
      nodes: bands.map((b) => ({
        id: b.id,
        d: b.pathD,
        labelX: b.labelX,
        labelY: b.labelY
      })),
      edges: ribbons.map((e) => ({ id: e.id, d: e.pathD }))
    }
  }
}

export {
  sankeyCircular,
  sankeyLeft
} from "../../../src/vendor/sankey-plus/index.js"
