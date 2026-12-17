import { spreadEdgePorts, type EdgePort } from "../../recipes/edgeRouter"
import { wrapWithDataHint } from "../devDataAccessWarning"
import { resolveNodeRefId } from "../accessorUtils"
import type { NetworkCircleNode, NetworkLabel, NetworkPipelineConfig, NetworkSceneEdge, RealtimeEdge, RealtimeNode } from "../networkTypes"
import type { Style } from "../types"

type LinkNode = NetworkCircleNode & { id: string; datum: RealtimeNode }

export function indexLinkNodes<T extends { id: string }>(nodes: T[]) {
  return new Map(nodes.map(node => [node.id, node]))
}

export function buildLinkNodes(
  nodes: RealtimeNode[],
  config: NetworkPipelineConfig,
  radius: (node: RealtimeNode) => number,
  defaults: (node: RealtimeNode, index: number) => Style,
) {
  const circles: LinkNode[] = []
  for (const [index, node] of nodes.entries()) {
    if (node.x == null || node.y == null) continue
    const r = radius(wrapWithDataHint(node, "nodeSize"))
    const fallback = defaults(node, index)
    const user = config.nodeStyle?.(wrapWithDataHint(node, "nodeStyle"))
    circles.push({
      type: "circle", cx: node.x, cy: node.y, r,
      id: node.id, label: node.id, accessibleDatum: node.data, datum: node,
      depth: node.depth,
      style: {
        ...user,
        fill: user?.fill || fallback.fill,
        stroke: user?.stroke || config.themeSemantic?.surface || "#fff",
        strokeWidth: user?.strokeWidth ?? fallback.strokeWidth,
        opacity: user?.opacity ?? fallback.opacity,
      },
    })
  }
  return circles
}

export function buildLinkLabels(circles: LinkNode[], placement: "above" | "below", getText: (node: RealtimeNode) => unknown) {
  const labels: NetworkLabel[] = []
  const above = placement === "above"
  for (const { cx, cy, r, datum } of circles) {
    if (!above && r <= 4) continue
    const text = getText(datum)
    if (above && !text) continue
    labels.push({
      x: cx, y: above ? cy - r - 4 : cy + r + 12,
      text: String(text), anchorPoint: [cx, cy], anchor: "middle",
      ...(above ? { baseline: "auto", fontSize: 11 } : { fill: "currentColor", fontSize: 10 }),
    })
  }
  return labels
}

function clearance(position: number, extent: number) {
  return position < extent / 2 ? extent - position : -position
}

type Lane = { a?: LinkNode; b?: LinkNode; index: number; start?: EdgePort; end?: EdgePort }

function routePorts(lanes: Lane[], gap: number, width: number) {
  type End = { lane: Lane; side: "start" | "end"; angle: number; order: number }
  const incident = new Map<LinkNode, End[]>()
  for (const lane of lanes) {
    const { a, b, index } = lane
    if (!a || !b) continue
    // Look outward at both ends, reversing the order at the far end so
    // parallel links keep their lanes even when an edge changes direction.
    for (const side of ["start", "end"] as const) {
      const node = side === "start" ? a : b
      const other = side === "start" ? b : a
      const angle = node === other
        ? (node.cx < width / 2 ? 0 : Math.PI)
        : Math.atan2(other.cy - node.cy, other.cx - node.cx)
      const ends = incident.get(node) ?? []
      ends.push({ lane, side, angle, order: node.id > other.id ? -index : index })
      incident.set(node, ends)
    }
  }
  for (const [node, ends] of incident) {
    ends.sort((a, b) => a.order - b.order)
    const ports = spreadEdgePorts(node, ends.map(end => end.angle), gap)
    ends.forEach(({ lane, side }, i) => { lane[side] = ports[i] })
  }
}

function portPath(start: EdgePort, end: EdgePort, loopRadius?: number) {
  const reach = loopRadius == null ? Math.hypot(end.x - start.x, end.y - start.y) / 3
    : Math.max(32, loopRadius * 2)
  const handle = ({ x, y, angle }: EdgePort) =>
    `${x + Math.cos(angle) * reach},${y + Math.sin(angle) * reach}`
  return `M${start.x},${start.y} C${handle(start)} ${handle(end)} ${end.x},${end.y}`
}

/** Preserve input paint order and give links between the same endpoints separate lanes. */
export function buildNetworkLinks(
  circles: LinkNode[],
  edges: RealtimeEdge[],
  [width, height]: [number, number],
  { edgeStyle, edgePortGap }: Pick<NetworkPipelineConfig, "edgeStyle" | "edgePortGap">,
  stroke: string,
  strokeWidth = 1,
  opacity = 0.6,
): NetworkSceneEdge[] {
  const nodes = indexLinkNodes(circles)
  const pairs = new Map<string, number>()
  const lanes: (Lane & { edge: RealtimeEdge; key: string })[] = edges.map(edge => {
    const source = resolveNodeRefId(edge.source)
    const target = resolveNodeRefId(edge.target)
    const key = JSON.stringify([source, target].sort())
    const index = pairs.get(key) ?? 0
    pairs.set(key, index + 1)
    return { edge, a: nodes.get(source), b: nodes.get(target), key, index }
  })

  if (edgePortGap && edgePortGap > 0) routePorts(lanes, edgePortGap, width)
  const links: NetworkSceneEdge[] = []
  for (const { edge, a, b, key, index, start, end } of lanes) {
    if (!a || !b) continue
    const userStyle = edgeStyle?.(wrapWithDataHint(edge, "edgeStyle"))
    const style: Style = {
      stroke: userStyle?.stroke || stroke,
      strokeWidth: userStyle?.strokeWidth ?? strokeWidth,
      opacity: userStyle?.opacity ?? opacity,
      cursor: userStyle?.cursor,
    }
    const meta = { datum: edge, accessibleDatum: edge.data, style }
    if (start && end) {
      links.push({ ...meta, type: "curved", pathD: portPath(start, end, a === b ? a.r : undefined) })
      continue
    }
    const dx = b.cx - a.cx
    const dy = b.cy - a.cy
    const distance = Math.hypot(dx, dy)
    if (distance === 0) {
      const reach = Math.max(12, a.r, b.r) + 8 + index * 12
      const vertical = clearance(a.cy, height)
      const horizontal = clearance(a.cx, width)
      const sideways = Math.abs(horizontal) > Math.abs(vertical)
      const extension = 2 * reach * Math.sign(sideways ? horizontal : vertical)
      const controls = sideways
        ? `${extension},${-reach} ${extension},${reach}`
        : `${-reach},${extension} ${reach},${extension}`
      links.push({ ...meta, type: "curved", pathD: `M${a.cx},${a.cy} c${controls} 0,0` })
      continue
    }
    const bend = (index - (pairs.get(key)! - 1) / 2) * 28
    if (bend === 0) {
      links.push({ ...meta, type: "line", x1: a.cx, y1: a.cy, x2: b.cx, y2: b.cy })
      continue
    }
    // Orient the normal consistently for A→B and B→A.
    const scale = bend * (a.id < b.id ? 1 : -1) / distance
    const cx = a.cx + dx / 2 - dy * scale
    const cy = a.cy + dy / 2 + dx * scale
    links.push({ ...meta, type: "curved", pathD: `M${a.cx},${a.cy} Q${cx},${cy} ${b.cx},${b.cy}` })
  }
  return links
}
