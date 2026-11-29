import {
  sankeyCircular,
  sankeyLeft,
  sankeyRight,
  sankeyCenter,
  sankeyJustify
} from "../../../vendor/sankey-plus/index.js"

import { schemeCategory10 } from "../../charts/shared/colorPalettes"
import { areaLink, circularAreaLink } from "../../geometry/sankeyLinks"
import { wrapWithDataHint } from "../devDataAccessWarning"
import { resolveLabelFn, resolveNodeRefId } from "../accessorUtils"
import type {
  NetworkLayoutPlugin,
  NetworkPipelineConfig,
  NetworkSceneNode,
  NetworkSceneEdge,
  NetworkRectNode,
  NetworkBezierEdge,
  NetworkLabel,
  RealtimeNode,
  RealtimeEdge
} from "../networkTypes"
import type { Style } from "../types"
import type { Datum } from "../../charts/shared/datumTypes"
import type { CircularPathData } from "../networkTypes"

const sankeyOrientHash = {
  left: sankeyLeft,
  right: sankeyRight,
  center: sankeyCenter,
  justify: sankeyJustify,
} as const

type SankeyNodeRef = { id: string }

interface SankeyComputedEdge {
  source: SankeyNodeRef | string
  target: SankeyNodeRef | string
  y0: number
  y1: number
  width?: number
  circular?: boolean
  circularPathData?: CircularPathData
  _circularWidth?: number
  _circularStub?: boolean
  _edgeKey?: string
  path?: string
  circularLinkType?: string
}

/**
 * Sankey layout plugin — uses the vendored sankey-plus layout with bounded,
 * weighted feedback ordering for cyclic flows.
 *
 * Produces rect scene nodes for Sankey node bars and bezier band scene edges
 * for the flow links. Supports both horizontal and vertical orientation.
 */
export const sankeyLayoutPlugin: NetworkLayoutPlugin = {
  supportsStreaming: true,
  hierarchical: false,

  computeLayout(
    nodes: RealtimeNode[],
    edges: RealtimeEdge[],
    config: NetworkPipelineConfig,
    size: [number, number]
  ): void {
    const direction = config.orientation === "vertical" ? "down" : "right"
    const orient = config.nodeAlign || "justify"
    const nodeWidth = config.nodeWidth ?? 15
    const nodePaddingRatio = config.nodePaddingRatio ?? 0.05
    const iterations = config.iterations ?? 300

    // Resolve values once during ingestion. Nonpositive flows have no band;
    // excluding them also prevents zero-only cycles from perturbing layout.
    for (const edge of edges) {
      edge.sankeyWidth = 0
      edge.circular = false
      delete edge.circularPathData
      delete edge._circularWidth
      delete edge._circularStub
    }
    for (const node of nodes) {
      node.value = 0
      node.width = node.height = 0
      node.x0 = node.x1 = node.y0 = node.y1 = 0
      node.sourceLinks = []
      node.targetLinks = []
    }
    const nodeIds = new Set(nodes.map((node) => node.id))
    const activeIds = new Set<string>()
    const sankeyEdges = edges.filter((edge) => {
      const source = resolveNodeRefId(edge.source)
      const target = resolveNodeRefId(edge.target)
      if (!Number.isFinite(edge.value) || edge.value <= 0 ||
          !nodeIds.has(source) || !nodeIds.has(target)) return false
      activeIds.add(source)
      activeIds.add(target)
      return true
    }).map((edge) => ({
      ...edge,
      source: resolveNodeRefId(edge.source),
      target: resolveNodeRefId(edge.target)
    }))
    if (sankeyEdges.length === 0) return
    // The engine mutates nodes and edges, so retain authored rows on clones.
    const sankeyNodes = nodes.filter((node) => activeIds.has(node.id)).map((node) => ({ ...node }))

    let frameExtent: [[number, number], [number, number]]
    if (direction === "down") {
      frameExtent = [[0, 0], [size[1], size[0]]]
    } else {
      frameExtent = [[0, 0], [size[0], size[1]]]
    }

    const sankey = sankeyCircular()
      .extent(frameExtent)
      .links(sankeyEdges)
      .nodes(sankeyNodes)
      .nodeAlign(sankeyOrientHash[orient] || sankeyJustify)
      .nodeId((d: Datum) => d.id)
      .nodeWidth(nodeWidth)
      .iterations(iterations)

    if (sankey.nodePaddingRatio) {
      sankey.nodePaddingRatio(nodePaddingRatio)
    }

    // Execute layout
    sankey()

    // ── Scale-to-fit ──────────────────────────────────────────────────
    // The layout may produce nodes and circular paths that extend beyond
    // the requested extent. Compute the actual bounding box of everything
    // and scale/translate to fit within [0, width] x [0, height].
    {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity

      // Node bounds
      for (const sn of sankeyNodes) {
        if (sn.x0 < minX) minX = sn.x0
        if (sn.x1 > maxX) maxX = sn.x1
        if (sn.y0 < minY) minY = sn.y0
        if (sn.y1 > maxY) maxY = sn.y1
      }

      // Circular path bounds
      for (const se of sankeyEdges as SankeyComputedEdge[]) {
        if (!se.circular || !se.circularPathData) continue
        const cpd = se.circularPathData
        const cw = ((se._circularWidth ?? se.width ?? 0) / 2)
        if (cpd.leftFullExtent - cw < minX) minX = cpd.leftFullExtent - cw
        if (cpd.rightFullExtent + cw > maxX) maxX = cpd.rightFullExtent + cw
        if (cpd.verticalFullExtent - cw < minY) minY = cpd.verticalFullExtent - cw
        if (cpd.verticalFullExtent + cw > maxY) maxY = cpd.verticalFullExtent + cw
      }

      const bboxW = maxX - minX
      const bboxH = maxY - minY
      const targetW = frameExtent[1][0]
      const targetH = frameExtent[1][1]

      if (bboxW > 0 && bboxH > 0 && (minX < 0 || minY < 0 || maxX > targetW || maxY > targetH)) {
        const scaleX = targetW / bboxW
        const scaleY = targetH / bboxH
        const scale = Math.min(scaleX, scaleY)
        const offsetX = -minX * scale + (targetW - bboxW * scale) / 2
        const offsetY = -minY * scale + (targetH - bboxH * scale) / 2

        // Scale nodes
        for (const sn of sankeyNodes) {
          sn.x0 = sn.x0 * scale + offsetX
          sn.x1 = sn.x1 * scale + offsetX
          sn.y0 = sn.y0 * scale + offsetY
          sn.y1 = sn.y1 * scale + offsetY
        }

        // Scale edge positions
        for (const se of sankeyEdges as SankeyComputedEdge[]) {
          se.y0 = se.y0 * scale + offsetY
          se.y1 = se.y1 * scale + offsetY
          se.width = (se.width ?? 0) * scale
          if (se._circularWidth) {
            se._circularWidth *= scale
          }

          // Scale circular path data
          if (se.circular && se.circularPathData) {
            const cpd = se.circularPathData
            cpd.sourceX = cpd.sourceX * scale + offsetX
            cpd.targetX = cpd.targetX * scale + offsetX
            cpd.sourceY = cpd.sourceY * scale + offsetY
            cpd.targetY = cpd.targetY * scale + offsetY
            cpd.rightFullExtent = cpd.rightFullExtent * scale + offsetX
            cpd.leftFullExtent = cpd.leftFullExtent * scale + offsetX
            cpd.verticalFullExtent = cpd.verticalFullExtent * scale + offsetY
            cpd.rightInnerExtent = cpd.rightInnerExtent * scale + offsetX
            cpd.leftInnerExtent = cpd.leftInnerExtent * scale + offsetX
            cpd.verticalRightInnerExtent = cpd.verticalRightInnerExtent * scale + offsetY
            cpd.verticalLeftInnerExtent = cpd.verticalLeftInnerExtent * scale + offsetY
            cpd.rightSmallArcRadius *= scale
            cpd.rightLargeArcRadius *= scale
            cpd.leftSmallArcRadius *= scale
            cpd.leftLargeArcRadius *= scale
            cpd.sourceWidth *= scale
            cpd.rightNodeBuffer *= scale
            cpd.leftNodeBuffer *= scale
            cpd.arcRadius *= scale
          }
        }
      }
    }

    // Build node lookup map
    const nodeMap = new Map<string, RealtimeNode>()
    for (const n of nodes) nodeMap.set(n.id, n)

    // Write computed positions back to original nodes
    for (const sn of sankeyNodes) {
      const original = nodeMap.get(sn.id)
      if (original) {
        original.x0 = sn.x0
        original.x1 = sn.x1
        original.y0 = sn.y0
        original.y1 = sn.y1
        original.value = sn.value
        original.depth = sn.depth
        original.sourceLinks = sn.sourceLinks
        original.targetLinks = sn.targetLinks
        // Derived
        original.width = sn.x1 - sn.x0
        original.height = sn.y1 - sn.y0
        original.x = sn.x0 + (sn.x1 - sn.x0) / 2
        original.y = sn.y0 + (sn.y1 - sn.y0) / 2
      }
    }

    // Build edge lookup map — use _edgeKey for parallel edge support,
    // fall back to source\0target for streaming edges without _edgeKey
    const edgeMap = new Map<string, RealtimeEdge>()
    for (const e of edges) {
      if (e._edgeKey) {
        edgeMap.set(e._edgeKey, e)
      } else {
        const eSrc = resolveNodeRefId(e.source)
        const eTgt = resolveNodeRefId(e.target)
        edgeMap.set(`${eSrc}\0${eTgt}`, e)
      }
    }

    // Write computed positions back to original edges
    for (const se of sankeyEdges as SankeyComputedEdge[]) {
      const sourceId = resolveNodeRefId(se.source)
      const targetId = resolveNodeRefId(se.target)

      const original = se._edgeKey
        ? edgeMap.get(se._edgeKey)
        : edgeMap.get(`${sourceId}\0${targetId}`)

      if (original) {
        original.y0 = se.y0
        original.y1 = se.y1
        original.sankeyWidth = se.width ?? 0
        original.circular = !!se.circular
        original.circularPathData = se.circularPathData
        original._circularWidth = se._circularWidth
        original._circularStub = se._circularStub
        ;(original as RealtimeEdge & { path?: string; circularLinkType?: string }).path = se.path
        ;(original as RealtimeEdge & { path?: string; circularLinkType?: string }).circularLinkType = se.circularLinkType
        original.direction = direction

        // Resolve source/target to node references
        const srcNode = nodeMap.get(sourceId)
        const tgtNode = nodeMap.get(targetId)
        if (srcNode) original.source = srcNode
        if (tgtNode) original.target = tgtNode
      }
    }

  },

  buildScene(
    nodes: RealtimeNode[],
    edges: RealtimeEdge[],
    config: NetworkPipelineConfig,
    size: [number, number]
  ): {
    sceneNodes: NetworkSceneNode[]
    sceneEdges: NetworkSceneEdge[]
    labels: NetworkLabel[]
  } {
    const direction = config.orientation === "vertical" ? "down" : "right"
    const nodeStyleFn = config.nodeStyle
    const edgeStyleFn = config.edgeStyle
    const edgeOpacity = config.edgeOpacity ?? 0.5
    const edgeColorBy = config.edgeColorBy || "source"

    // Auto-color palette for when no nodeStyle is provided.
    // Priority: explicit array colorScheme > theme categorical (non-empty) > schemeCategory10.
    // Guard length: an empty categorical array would yield undefined fills
    // from the modulo lookup below.
    const palette = Array.isArray(config.colorScheme)
      ? config.colorScheme
      : (config.themeCategorical && config.themeCategorical.length > 0
          ? config.themeCategorical
          : (schemeCategory10 as readonly string[]))
    const nodeColorMap = new Map<string, string>()
    nodes.forEach((n, i) => {
      nodeColorMap.set(n.id, palette[i % palette.length])
    })

    const sceneNodes: NetworkRectNode[] = []
    const sceneEdges: NetworkBezierEdge[] = []
    const labels: NetworkLabel[] = []
    // Maps node ID → actual rendered fill color, so edges can inherit via edgeColorBy
    const resolvedNodeFills = new Map<string, string>()

    // Build rect nodes
    // For vertical (direction="down"), d3-sankey computed layout with swapped extent
    // so x = depth (vertical) and y = breadth (horizontal). Swap back for rendering.
    for (const node of nodes) {
      const w = node.x1 - node.x0
      const h = node.y1 - node.y0
      if (node.value <= 0 || w <= 0 || h <= 0) continue

      const userStyle = nodeStyleFn ? nodeStyleFn(wrapWithDataHint(node, "nodeStyle")) : {}
      const style: Style = {
        fill: userStyle.fill || nodeColorMap.get(node.id) || "#4d430c",
        stroke: userStyle.stroke,
        strokeWidth: userStyle.strokeWidth,
        fillPattern: userStyle.fillPattern,
        dataState: userStyle.dataState,
        strokeDasharray: userStyle.strokeDasharray,
        opacity: userStyle.opacity,
        cursor: userStyle.cursor
      }

      // Track the resolved fill per node so edges can inherit the actual rendered color
      resolvedNodeFills.set(node.id, (typeof style.fill === "string" ? style.fill : null) || nodeColorMap.get(node.id) || "#4d430c")

      // Keep computed totals without exposing geometry or replacing authored values.
      const accessibleDatum = { ...node.data, value: node.data?.value ?? node.value }

      if (direction === "down") {
        sceneNodes.push({
          type: "rect",
          x: node.y0,
          y: node.x0,
          w: h,
          h: w,
          style,
          accessibleDatum,
          datum: node,
          id: node.id,
          label: node.id
        })
      } else {
        sceneNodes.push({
          type: "rect",
          x: node.x0,
          y: node.y0,
          w,
          h,
          style,
          accessibleDatum,
          datum: node,
          id: node.id,
          label: node.id
        })
      }
    }

    // Build bezier edge bands
    // Sort by width descending so narrow bands render on top
    const sortedEdges = [...edges].sort(
      (a, b) => (b.sankeyWidth || 0) - (a.sankeyWidth || 0)
    )

    for (const edge of sortedEdges) {
      if (!(edge.value > 0) || !edge.sankeyWidth || edge.sankeyWidth <= 0) continue

      const sourceNode = typeof edge.source === "object" ? edge.source : null
      const targetNode = typeof edge.target === "object" ? edge.target : null
      if (!sourceNode || !targetNode) continue

      // Resolve edge fill.
      // For source/target coloring, use the ACTUAL rendered node fill (resolvedNodeFills)
      // so edges inherit colors even when frameProps.nodeStyle overrides the HOC's nodeStyle.
      // Fallback order matches other Network edge defaults (tree / force /
      // connector): theme border (chart chrome) first, then secondary, then
      // hardcoded #999.
      let fill = config.themeSemantic?.border || config.themeSemantic?.secondary || "#999"
      if (typeof edgeColorBy === "function") {
        fill = edgeColorBy(edge) || fill
      } else if (edgeColorBy === "target") {
        fill = resolvedNodeFills.get(targetNode.id) || nodeColorMap.get(targetNode.id) || fill
      } else {
        // "source" (default) or any other value
        fill = resolvedNodeFills.get(sourceNode.id) || nodeColorMap.get(sourceNode.id) || fill
      }

      const userStyle = edgeStyleFn ? edgeStyleFn(wrapWithDataHint(edge, "edgeStyle")) : {}

      // Normal or full circular edge
      let pathD: string
      if (edge.circular && edge.circularPathData) {
        pathD = circularAreaLink(edge) as string
      } else {
        pathD = areaLink(edge) as string
      }
      if (!pathD) continue

      const style: Style = {
        fill: userStyle.fill || fill,
        fillOpacity: userStyle.fillOpacity ?? edgeOpacity,
        stroke: userStyle.stroke || "none",
        strokeWidth: userStyle.strokeWidth,
        strokeOpacity: userStyle.strokeOpacity,
        fillPattern: userStyle.fillPattern,
        dataState: userStyle.dataState,
        strokeDasharray: userStyle.strokeDasharray,
        opacity: userStyle.opacity,
        cursor: userStyle.cursor,
      }

      sceneEdges.push({
        type: "bezier",
        pathD,
        bezierCache: edge.bezier,
        style,
        accessibleDatum: edge.data,
        datum: edge
      })
    }

    // Build labels
    if (config.showLabels !== false) {
      const labelFn = resolveLabelFn(config.nodeLabel)

      for (const node of nodes) {
        const w = node.x1 - node.x0
        const h = node.y1 - node.y0
        if (node.value <= 0 || w <= 0 || h <= 0) continue

        const text = labelFn ? labelFn(node) : node.id
        if (!text) continue

        let x: number
        let y: number
        let anchor: "start" | "end"

        if (direction === "down") {
          // Vertical: x = depth (0→height), y = breadth (0→width) in raw sankey coords.
          // Swap for rendering: horizontal = breadth (y), vertical = depth (x).
          x = node.y0 + (node.y1 - node.y0) / 2
          y = node.x0 + w / 2 < size[1] / 2 ? node.x1 + 14 : node.x0 - 14
          anchor = "start"
        } else {
          // Face labels into the plot rather than requiring empty side gutters.
          const midX = size[0] / 2
          if (node.x0 + w / 2 < midX) {
            x = node.x1 + 6
            anchor = "start"
          } else {
            x = node.x0 - 6
            anchor = "end"
          }
          y = node.y0 + h / 2
        }

        labels.push({
          x,
          y,
          text: String(text),
          anchor: direction === "down" ? "middle" : anchor,
          baseline: "middle",
          fontSize: 11
        })
      }
    }

    return { sceneNodes, sceneEdges, labels }
  }
}
