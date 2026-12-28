/**
 * Scene builders for hierarchy layouts (tree, treemap, circlepack).
 *
 * Converts RealtimeNode/Edge arrays (positioned by d3-hierarchy) into
 * NetworkSceneNode/Edge arrays for canvas rendering.
 *
 * Three builder functions, one per visual form:
 *   buildTreeScene    — circle nodes + curved edges (tree/cluster)
 *   buildRectScene    — rect nodes, no edges (treemap/partition)
 *   buildCircleScene  — circle nodes, no edges (circlepack)
 *
 * Dependencies: hierarchyUtils (palette, contrast, label resolution)
 * Consumed by: hierarchyLayoutPlugin.ts (buildScene dispatcher)
 */
import type {
  NetworkPipelineConfig,
  NetworkSceneNode,
  NetworkSceneEdge,
  NetworkCircleNode,
  NetworkRectNode,
  NetworkCurvedEdge,
  NetworkLabel,
  RealtimeNode,
  RealtimeEdge
} from "../networkTypes"
import type { Style } from "../types"
import { DEPTH_PALETTE, contrastTextColor, resolveLabelFn } from "./hierarchyUtils"
import { wrapWithDataHint } from "../devDataAccessWarning"

/**
 * Resolve depth palette. Priority: explicit array colorScheme > theme
 * categorical > built-in DEPTH_PALETTE.
 */
function resolveDepthPalette(config: NetworkPipelineConfig): readonly string[] {
  if (Array.isArray(config.colorScheme)) return config.colorScheme
  if (config.themeCategorical && config.themeCategorical.length > 0) return config.themeCategorical
  return DEPTH_PALETTE
}

/**
 * Resolve default fill. Priority: first color of explicit array colorScheme >
 * theme primary > first color of theme categorical > hardcoded fallback.
 */
function resolveDefaultFill(config: NetworkPipelineConfig): string {
  if (Array.isArray(config.colorScheme) && config.colorScheme.length > 0) return config.colorScheme[0]
  if (config.themeSemantic?.primary) return config.themeSemantic.primary
  if (config.themeCategorical && config.themeCategorical.length > 0) return config.themeCategorical[0]
  return "#4d430c"
}

/** Resolve the same fill for marks and their contrasting labels. */
function hierarchyFill(node: RealtimeNode, config: NetworkPipelineConfig, fill: Style["fill"]) {
  if (config.colorByDepth && node.depth !== undefined) {
    const palette = resolveDepthPalette(config)
    return palette[node.depth % palette.length]
  }
  return fill || resolveDefaultFill(config)
}

function hierarchyStyle(node: RealtimeNode, config: NetworkPipelineConfig, userStyle: Style): Style {
  return {
    ...userStyle,
    fill: hierarchyFill(node, config, userStyle.fill),
    stroke: userStyle.stroke || config.themeSemantic?.surface || "#fff",
    strokeWidth: userStyle.strokeWidth ?? 1,
  }
}

function isHierarchyLeaf(node: RealtimeNode): boolean {
  return !(node.__hierarchyNode as { children?: unknown[] } | undefined)?.children?.length
}

// ── Tree/Cluster scene ────────────────────────────────────────────────

export function buildTreeScene(
  nodes: RealtimeNode[],
  edges: RealtimeEdge[],
  config: NetworkPipelineConfig,
  size: [number, number],
  nodeStyleFn: (d: RealtimeNode) => Style,
  edgeStyleFn: (d: RealtimeEdge) => Style
): {
  sceneNodes: NetworkSceneNode[]
  sceneEdges: NetworkSceneEdge[]
  labels: NetworkLabel[]
} {
  const sceneNodes: NetworkCircleNode[] = []
  const sceneEdges: NetworkCurvedEdge[] = []
  const labels: NetworkLabel[] = []

  const orientation = config.treeOrientation || "vertical"
  const isRadial = orientation === "radial"
  const cx = isRadial ? size[0] / 2 : 0
  const cy = isRadial ? size[1] / 2 : 0
  const { nodeSize } = config
  const defaultNodeSize = typeof nodeSize === "number" ? nodeSize : 5

  // Build circle nodes
  for (const node of nodes) {
    const nx = node.x + cx
    const ny = node.y + cy

    const userStyle = nodeStyleFn(wrapWithDataHint(node, "nodeStyle"))
    const style = hierarchyStyle(node, config, userStyle)

    sceneNodes.push({
      type: "circle",
      cx: nx,
      cy: ny,
      r: defaultNodeSize,
      style,
      // Parent totals may exist only on the layout node.
      accessibleDatum: { ...node.data, value: node.data?.value ?? node.value },
      datum: node,
      id: node.id,
      label: node.id,
      depth: node.depth
    })
  }

  // Build curved edges between parent-child pairs
  const edgeOpacity = config.edgeOpacity ?? 0.5
  for (const edge of edges) {
    const sourceNode = typeof edge.source === "object" ? edge.source : null
    const targetNode = typeof edge.target === "object" ? edge.target : null
    if (!sourceNode || !targetNode) continue

    const sx = sourceNode.x + cx
    const sy = sourceNode.y + cy
    const tx = targetNode.x + cx
    const ty = targetNode.y + cy

    const pathD = config.edgeType === "line"
      ? `M ${sx},${sy} L ${tx},${ty}`
      : generateTreeEdgePath(sx, sy, tx, ty, orientation, cx, cy)

    const userStyle = edgeStyleFn(wrapWithDataHint(edge, "edgeStyle"))
    const style: Style = {
      fill: "none",
      // Edge stroke: user > theme border (chart chrome) > theme secondary > #999.
      stroke: userStyle.stroke || config.themeSemantic?.border || config.themeSemantic?.secondary || "#999",
      strokeWidth: userStyle.strokeWidth ?? 1.5,
      opacity: userStyle.opacity ?? edgeOpacity,
      cursor: userStyle.cursor
    }

    sceneEdges.push({
      type: "curved",
      pathD,
      style,
      datum: edge
    })
  }

  // Build labels
  if (config.showLabels !== false) {
    const labelFn = resolveLabelFn(config.nodeLabel)

    for (const node of nodes) {
      const text = labelFn ? labelFn(node) : node.id
      if (!text) continue

      const nx = node.x + cx
      const ny = node.y + cy
      const textWidth = String(text).length * 11 * 0.6

      let x: number
      let y: number
      let anchor: "start" | "middle" | "end"

      if (isRadial) {
        const { x: dx, y: dy } = node
        const dist = Math.hypot(dx, dy)
        if (dist > 0) {
          x = nx + (dx / dist) * 10
          y = ny + (dy / dist) * 10
          anchor = dx >= 0 ? "start" : "end"
        } else {
          x = nx
          y = ny - 12
          anchor = "middle"
        }
      } else if (orientation === "horizontal") {
        const isLeaf = isHierarchyLeaf(node)
        // Keep boundary labels inside the plot instead of reserving a fixed
        // 80px gutter on both sides, including when labels are disabled.
        const labelGap = defaultNodeSize + 6
        const faceRight = isLeaf
          ? nx + labelGap + textWidth <= size[0]
          : nx - labelGap - textWidth < 0
        x = nx + (faceRight ? labelGap : -labelGap)
        anchor = faceRight ? "start" : "end"
        y = ny
      } else {
        x = nx
        const labelGap = defaultNodeSize + 14
        y = ny + labelGap + 6 <= size[1] ? ny + labelGap : ny - labelGap
        anchor = "middle"
      }

      // Vertical and radial trees can also place a long label near a side.
      // Re-anchor it into the plot without squeezing the layout for all nodes.
      const left = x - (anchor === "end" ? textWidth : anchor === "middle" ? textWidth / 2 : 0)
      if (left < 0) anchor = "start"
      else if (left + textWidth > size[0]) anchor = "end"

      labels.push({
        x,
        y,
        text: String(text),
        anchor,
        baseline: "middle",
        fontSize: 11,
        anchorPoint: [nx, ny]
      })
    }
  }

  return { sceneNodes, sceneEdges, labels }
}

// ── Treemap/Partition scene ───────────────────────────────────────────

export function buildRectScene(
  nodes: RealtimeNode[],
  config: NetworkPipelineConfig,
  nodeStyleFn: (d: RealtimeNode) => Style
): {
  sceneNodes: NetworkSceneNode[]
  sceneEdges: NetworkSceneEdge[]
  labels: NetworkLabel[]
} {
  const sceneNodes: NetworkRectNode[] = []
  const labels: NetworkLabel[] = []

  for (const node of nodes) {
    const w = node.x1 - node.x0
    const h = node.y1 - node.y0
    if (w <= 0 || h <= 0) continue

    const userStyle = nodeStyleFn(wrapWithDataHint(node, "nodeStyle"))
    const style = hierarchyStyle(node, config, userStyle)
    style.fillOpacity = userStyle.fillOpacity
    style.strokeOpacity = userStyle.strokeOpacity

    sceneNodes.push({
      type: "rect",
      x: node.x0,
      y: node.y0,
      w,
      h,
      style,
      accessibleDatum: { ...node.data, value: node.data?.value ?? node.value },
      datum: node,
      id: node.id,
      label: node.id,
      depth: node.depth
    })
  }

  // Build labels
  if (config.showLabels !== false) {
    const labelFn = resolveLabelFn(config.nodeLabel)
    const labelMode = config.labelMode || "leaf"
    const isPartition = config.chartType === "partition"

    for (const node of nodes) {
      const w = node.x1 - node.x0
      const h = node.y1 - node.y0
      if (w <= 0 || h <= 0) continue

      const isLeaf = isHierarchyLeaf(node)

      if (!isPartition) {
        if (labelMode === "leaf" && !isLeaf) continue
        if (labelMode === "parent" && isLeaf) continue
      }

      const text = labelFn ? labelFn(node) : node.id
      if (!text) continue

      const minWidth = isLeaf ? 30 : 40
      const minHeight = isLeaf ? 16 : 14
      if (w < minWidth || h < minHeight) continue

      const userStyle = nodeStyleFn(wrapWithDataHint(node, "nodeStyle"))
      const fill = hierarchyFill(node, config, userStyle.fill)
      // contrastTextColor works on hex/rgb strings; fall back to the theme
      // text color on CanvasPattern fills where no luminance can be computed.
      const textColor = typeof fill === "string"
        ? contrastTextColor(fill)
        : (config.themeSemantic?.text ?? "#000")

      if (isLeaf) {
        labels.push({
          x: node.x0 + w / 2,
          y: node.y0 + h / 2,
          text: String(text),
          anchor: "middle",
          baseline: "middle",
          fontSize: Math.min(11, Math.max(8, Math.min(w, h) / 6)),
          fill: textColor
        })
      } else {
        labels.push({
          x: node.x0 + 4,
          y: node.y0 + 12,
          text: String(text),
          anchor: "start",
          baseline: "auto",
          fontSize: 11,
          fontWeight: 600,
          fill: textColor
        })
      }
    }
  }

  return { sceneNodes, sceneEdges: [], labels }
}

// ── CirclePack scene ──────────────────────────────────────────────────

export function buildCircleScene(
  nodes: RealtimeNode[],
  config: NetworkPipelineConfig,
  nodeStyleFn: (d: RealtimeNode) => Style
): {
  sceneNodes: NetworkSceneNode[]
  sceneEdges: NetworkSceneEdge[]
  labels: NetworkLabel[]
} {
  const sceneNodes: NetworkCircleNode[] = []
  const labels: NetworkLabel[] = []
  const circleOpacity = 0.7

  for (const node of nodes) {
    const r = node.__radius ?? 5
    if (r <= 0) continue

    const userStyle = nodeStyleFn(wrapWithDataHint(node, "nodeStyle"))
    const style = hierarchyStyle(node, config, userStyle)
    style.opacity ??= circleOpacity

    sceneNodes.push({
      type: "circle",
      cx: node.x,
      cy: node.y,
      r,
      style,
      accessibleDatum: { ...node.data, value: node.data?.value ?? node.value },
      datum: node,
      id: node.id,
      label: node.id,
      depth: node.depth
    })
  }

  // Build labels
  if (config.showLabels !== false) {
    const labelFn = resolveLabelFn(config.nodeLabel)

    for (const node of nodes) {
      const r = node.__radius ?? 5

      const text = labelFn ? labelFn(node) : node.id
      if (!text) continue

      if (r < 15) continue

      const isLeaf = isHierarchyLeaf(node)

      const userStyle = nodeStyleFn(wrapWithDataHint(node, "nodeStyle"))
      const fill = hierarchyFill(node, config, userStyle.fill)

      if (isLeaf) {
        // contrastTextColor works on hex/rgb strings; fall back to the theme
        // text color on CanvasPattern fills where no luminance can be computed.
        const textColor = typeof fill === "string"
          ? contrastTextColor(fill)
          : (config.themeSemantic?.text ?? "#000")
        labels.push({
          x: node.x,
          y: node.y,
          text: String(text),
          anchor: "middle",
          baseline: "middle",
          fontSize: Math.min(11, Math.max(8, r / 3)),
          fill: textColor
        })
      } else {
        labels.push({
          x: node.x,
          y: node.y - r + 14,
          text: String(text),
          anchor: "middle",
          baseline: "hanging",
          fontSize: Math.min(11, Math.max(8, r / 3)),
          // Label + halo: theme text/surface for dark-mode legibility; hardcoded pair as fallback.
          fill: config.themeSemantic?.text || "#000",
          stroke: config.themeSemantic?.surface || "#fff",
          strokeWidth: 3,
          paintOrder: "stroke"
        })
      }
    }
  }

  return { sceneNodes, sceneEdges: [], labels }
}

// ── Edge path generation ──────────────────────────────────────────────

/**
 * Generate a cubic bezier path string for a tree/cluster edge.
 * Uses different curve strategies based on tree orientation.
 */
export function generateTreeEdgePath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  orientation: string,
  cx = 0,
  cy = 0
): string {
  const midX = (sx + tx) / 2
  const midY = (sy + ty) / 2
  if (orientation === "horizontal") {
    return `M ${sx},${sy} C ${midX},${sy} ${midX},${ty} ${tx},${ty}`
  } else if (orientation === "radial") {
    // Each control lies on the intermediate ring, along its node's radius.
    const rs = Math.hypot(sx - cx, sy - cy)
    const rt = Math.hypot(tx - cx, ty - cy)
    const radius = (rs + rt) / 2
    const control = (x: number, y: number, r: number) => r
      ? [cx + (x - cx) * radius / r, cy + (y - cy) * radius / r]
      : [cx, cy + radius]
    return `M ${sx},${sy} C ${control(sx, sy, rs)} ${control(tx, ty, rt)} ${tx},${ty}`
  } else {
    return `M ${sx},${sy} C ${sx},${midY} ${tx},${midY} ${tx},${ty}`
  }
}
