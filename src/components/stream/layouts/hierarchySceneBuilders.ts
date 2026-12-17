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
  NetworkMarkIcon,
  NetworkRectIcon,
  NetworkCurvedEdge,
  NetworkLabel,
  RealtimeNode,
  RealtimeEdge
} from "../networkTypes"
import type { Style } from "../types"
import { DEPTH_PALETTE, contrastTextColor, resolveLabelFn, stripOf } from "./hierarchyUtils"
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
  const cx = size[0] / 2
  const cy = size[1] / 2
  const { nodeSize } = config
  const defaultNodeSize = typeof nodeSize === "number" ? nodeSize : 5

  // Build circle nodes
  for (const node of nodes) {
    let nx = node.x
    let ny = node.y

    if (isRadial) {
      nx += cx
      ny += cy
    }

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

    let sx = sourceNode.x
    let sy = sourceNode.y
    let tx = targetNode.x
    let ty = targetNode.y

    if (isRadial) {
      sx += cx
      sy += cy
      tx += cx
      ty += cy
    }

    const pathD = generateTreeEdgePath(sx, sy, tx, ty, orientation)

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

      let nx = node.x
      let ny = node.y

      if (isRadial) {
        nx += cx
        ny += cy
      }

      let x: number
      let y: number
      let anchor: "start" | "middle" | "end"

      if (isRadial) {
        const dx = nx - cx
        const dy = ny - cy
        const dist = Math.sqrt(dx * dx + dy * dy)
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
        const labelWidth = String(text).length * 11 * 0.6
        const labelGap = defaultNodeSize + 6
        const faceRight = isLeaf
          ? nx + labelGap + labelWidth <= size[0]
          : nx - labelGap - labelWidth < 0
        if (faceRight) {
          x = nx + defaultNodeSize + 6
          anchor = "start"
        } else {
          x = nx - defaultNodeSize - 6
          anchor = "end"
        }
        y = ny
      } else {
        x = nx
        const labelGap = defaultNodeSize + 14
        y = ny + labelGap + 6 <= size[1] ? ny + labelGap : ny - labelGap
        anchor = "middle"
      }

      // Vertical and radial trees can also place a long label near a side.
      // Re-anchor it into the plot without squeezing the layout for all nodes.
      const textWidth = String(text).length * 11 * 0.6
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

const ICON_MIN = 8
const ICON_MAX = 28
const ICON_LABEL_GAP = 2

/** Center a leaf's icon at up to half its shorter side; null when it would be under 8px. */
function placeRectIcon(
  icon: NetworkMarkIcon | null | undefined,
  node: RealtimeNode,
  fill: Style["fill"]
): NetworkRectIcon | null {
  if (!icon?.paths?.length || (icon.viewBox != null && (!Number.isFinite(icon.viewBox) || icon.viewBox <= 0))) return null
  const w = node.x1 - node.x0
  const h = node.y1 - node.y0
  const size = Math.min(ICON_MAX, Math.min(w, h) / 2)
  if (size < ICON_MIN) return null
  return {
    paths: icon.paths,
    viewBox: icon.viewBox ?? 24,
    color: icon.color ?? (typeof fill === "string" ? contrastTextColor(fill) : "#000"),
    fillRule: icon.fillRule,
    cx: node.x0 + w / 2,
    cy: node.y0 + h / 2,
    size
  }
}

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
  const icons = config.nodeIcon ? new Map<RealtimeNode, NetworkRectIcon>() : undefined

  for (const node of nodes) {
    const w = node.x1 - node.x0
    const h = node.y1 - node.y0
    if (w <= 0 || h <= 0) continue

    const userStyle = nodeStyleFn(wrapWithDataHint(node, "nodeStyle"))
    const style = hierarchyStyle(node, config, userStyle)
    style.fillOpacity = userStyle.fillOpacity
    style.strokeOpacity = userStyle.strokeOpacity

    const icon = config.nodeIcon && isHierarchyLeaf(node)
      ? placeRectIcon(config.nodeIcon(node.data ?? node), node, style.fill)
      : null
    if (icon) icons?.set(node, icon)

    sceneNodes.push({
      ...(icon && { icon }),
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
        const fontSize = Math.min(11, Math.max(8, Math.min(w, h) / 6))
        const icon = icons?.get(node)
        // A leaf with an icon keeps its label only where both fit, label under icon.
        if (icon && (h < icon.size + fontSize + ICON_LABEL_GAP * 3 || String(text).length * fontSize * 0.56 > w)) continue
        if (icon) icon.cy = node.y0 + (h - fontSize - ICON_LABEL_GAP) / 2
        labels.push({
          x: node.x0 + w / 2,
          y: icon ? icon.cy + icon.size / 2 + ICON_LABEL_GAP + fontSize / 2 : node.y0 + h / 2,
          text: String(text),
          anchor: "middle",
          baseline: "middle",
          fontSize,
          fill: textColor
        })
      } else {
        // A bottom strip (`paddingBottom`) carries the label instead of the top one.
        const strip = stripOf(config.paddingBottom, node.data ?? node, node.depth ?? 0)
        // A strip callback can opt entire levels out of parent labelling.
        if (!strip && (typeof config.paddingBottom === "function" ||
          (typeof config.paddingTop === "function" && !stripOf(config.paddingTop, node.data ?? node, node.depth ?? 0)))) continue
        labels.push({
          x: node.x0 + 4,
          y: strip > 0 ? node.y1 - strip + 12 : node.y0 + 12,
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
  orientation: string
): string {
  const midX = (sx + tx) / 2
  const midY = (sy + ty) / 2
  if (orientation === "horizontal") {
    return `M ${sx},${sy} C ${midX},${sy} ${midX},${ty} ${tx},${ty}`
  } else if (orientation === "radial") {
    return `M ${sx},${sy} Q ${midX},${sy} ${midX},${midY} T ${tx},${ty}`
  } else {
    return `M ${sx},${sy} C ${sx},${midY} ${tx},${midY} ${tx},${ty}`
  }
}
