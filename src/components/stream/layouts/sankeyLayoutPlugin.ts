import {
  layoutSankey,
  sankeyLeft,
  sankeyRight,
  sankeyCenter,
  sankeyJustify
} from "../../../vendor/sankey-plus/index.js"

import { schemeCategory10 } from "../../charts/shared/colorPalettes"
import { returnEnds } from "../networkBezier"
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
  index?: number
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
    const nodeMap = new Map(nodes.map(node => [node.id, node]))
    const activeIds = new Set<string>()
    const activeEdges: RealtimeEdge[] = []
    const sankeyEdges = []
    for (const edge of edges) {
      const source = resolveNodeRefId(edge.source)
      const target = resolveNodeRefId(edge.target)
      if (!Number.isFinite(edge.value) || edge.value <= 0 ||
          !nodeMap.has(source) || !nodeMap.has(target)) continue
      activeIds.add(source)
      activeIds.add(target)
      activeEdges.push(edge)
      sankeyEdges.push({ ...edge, source, target })
    }
    if (sankeyEdges.length === 0) return
    // The engine mutates nodes and edges, so retain authored rows on clones.
    const sankeyNodes = nodes.filter((node) => activeIds.has(node.id)).map((node) => ({ ...node }))

    const [targetW, targetH] = direction === "down" ? [size[1], size[0]] : size
    layoutSankey({ nodes: sankeyNodes, links: sankeyEdges }, {
      x1: targetW, y1: targetH, dx: nodeWidth, pyRatio: nodePaddingRatio,
      align: sankeyOrientHash[orient] || sankeyJustify, id: node => node.id, iterations
    })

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

          if (se.circular && se.circularPathData) {
            const path = se.circularPathData
            for (const key of ["sourceX", "targetX", "rightFullExtent", "leftFullExtent", "rightInnerExtent", "leftInnerExtent"] as const)
              path[key] = path[key] * scale + offsetX
            for (const key of ["sourceY", "targetY", "verticalFullExtent", "verticalRightInnerExtent", "verticalLeftInnerExtent"] as const)
              path[key] = path[key] * scale + offsetY
            for (const key of ["rightSmallArcRadius", "rightLargeArcRadius", "leftSmallArcRadius", "leftLargeArcRadius",
              "sourceWidth", "rightNodeBuffer", "leftNodeBuffer", "arcRadius"] as const)
              path[key] *= scale
          }
        }
      }
    }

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

    // The engine records the input index before sorting ports. It also
    // disambiguates parallel edges that have no authored identity.
    for (const se of sankeyEdges as SankeyComputedEdge[]) {
      const original = activeEdges[se.index!]
      original.y0 = se.y0
      original.y1 = se.y1
      original.sankeyWidth = se.width ?? 0
      original.circular = !!se.circular
      original.circularPathData = se.circularPathData
      original._circularWidth = se._circularWidth
      original._circularStub = false
      Object.assign(original, { path: se.path, circularLinkType: se.circularLinkType })
      original.direction = direction
      original.source = nodeMap.get(resolveNodeRefId(se.source))!
      original.target = nodeMap.get(resolveNodeRefId(se.target))!
    }

    const limit = Number.isFinite(config.maxFullLinks) ? Math.max(0, Math.floor(config.maxFullLinks!)) : 4
    const returns = edges.filter(e => e.circular && e.circularPathData && e.value > 0)
      .sort((a, b) => b.value - a.value)
    for (const edge of returns.slice(limit)) edge._circularStub = true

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
    const sceneNodes: NetworkRectNode[] = []
    const sceneEdges: NetworkBezierEdge[] = []
    const labels: NetworkLabel[] = []
    // Maps node ID → actual rendered fill color, so edges can inherit via edgeColorBy
    const resolvedNodeFills = new Map<string, string>()

    // Build rect nodes
    // For vertical (direction="down"), d3-sankey computed layout with swapped extent
    // so x = depth (vertical) and y = breadth (horizontal). Swap back for rendering.
    for (const [index, node] of nodes.entries()) {
      const w = node.x1 - node.x0
      const h = node.y1 - node.y0
      if (node.value <= 0 || w <= 0 || h <= 0) continue

      const baseFill = palette[index % palette.length] || "#4d430c"
      const userStyle = nodeStyleFn ? nodeStyleFn(wrapWithDataHint(node, "nodeStyle")) : {}
      const style: Style = {
        ...userStyle,
        fill: userStyle.fill || baseFill,
        stroke: userStyle.stroke,
      }

      // Track the resolved fill per node so edges can inherit the actual rendered color
      resolvedNodeFills.set(node.id, (typeof style.fill === "string" ? style.fill : null) || baseFill)

      // Keep computed totals without exposing geometry or replacing authored values.
      const accessibleDatum = { ...node.data, value: node.data?.value ?? node.value }

      const down = direction === "down"
      sceneNodes.push({
        type: "rect",
        x: down ? node.y0 : node.x0, y: down ? node.x0 : node.y0,
        w: down ? h : w, h: down ? w : h,
        style, accessibleDatum, datum: node, id: node.id, label: node.id
      })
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
      } else {
        fill = resolvedNodeFills.get(edgeColorBy === "target" ? targetNode.id : sourceNode.id) || fill
      }

      const userStyle = edgeStyleFn ? edgeStyleFn(wrapWithDataHint(edge, "edgeStyle")) : {}

      let pathD: string | null
      let gradient: NetworkBezierEdge["_gradient"]
      if (edge._circularStub && edge.circularPathData) {
        const { left, right, sourceX, targetX, sourceY, targetY } = returnEnds(edge.circularPathData)
        const half = edge.sankeyWidth / 2
        const down = direction === "down"
        const point = (x: number, y: number) => down ? [y, x] : [x, y]
        const end = (x: number, y: number, tip: number) =>
          `M${point(x, y - half)}L${point(tip, y - half)}L${point(tip, y + half)}L${point(x, y + half)}Z`
        const [x0, y0] = point(left, 0)
        const [x1, y1] = point(right, 0)
        pathD = end(sourceX, sourceY, right) + end(targetX, targetY, left)
        gradient = { from: 0, to: 0, x0, y0, x1, y1,
          solid: [(targetX - left) / (right - left), (sourceX - left) / (right - left)] }
      } else {
        pathD = edge.circular && edge.circularPathData ? circularAreaLink(edge) : areaLink(edge)
      }
      if (!pathD) continue

      const style: Style = {
        ...userStyle,
        fill: userStyle.fill || fill,
        fillOpacity: userStyle.fillOpacity ?? edgeOpacity,
        stroke: gradient ? "none" : userStyle.stroke || "none",
      }

      sceneEdges.push({
        type: "bezier",
        pathD,
        bezierCache: edge.bezier,
        _gradient: gradient,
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
