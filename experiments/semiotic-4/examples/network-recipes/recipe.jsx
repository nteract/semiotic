// Only this migration example knows the V3 layout vocabulary. The published
// chart-feeds entry has no V3, React, D3 or recipe dependencies.
import { arc } from "d3-shape"
import { color } from "d3-color"
import { normalizeNetworkData } from "../../../../src/components/stream/networkDataNormalization"
import { createNode } from "../../../../src/components/stream/networkPipelineHelpers"
import { runNetworkCustomLayout } from "../../../../src/components/stream/networkCustomLayoutRunner"
import { resolveThemeSemanticColors } from "../../../../src/components/store/themeCore"
import { resolveNetworkPerspective } from "../../../../src/components/stream/networkPerspective"
import { projectNetworkScene } from "../../../../src/components/stream/networkPerspectiveScene"
import { provideNetworkPerspectiveExtras } from "../../../../src/components/stream/networkPerspectiveLoader"
import { networkPerspectiveExtras } from "../../../../src/components/stream/networkPerspectiveExtras"
import { networkSceneEdgeToSVG, networkSceneNodeToSVG } from "../../../../src/components/stream/SceneToSVGNetwork"
import { glyphHitGeometry } from "../../../../src/components/stream/glyphDef"
import { symbolRadius } from "../../../../src/components/stream/symbolPath"

provideNetworkPerspectiveExtras(networkPerspectiveExtras)

export function solve(props, theme, plot) {
  const { width, height } = plot
  const size = [width, height]
  const raw = normalizeNetworkData(props.nodes ?? [], props.edges ?? [], props)
  const nodes = Array.from(raw.nodes, ([id, data]) => ({
    ...createNode(id), data, x: data.x ?? 0, y: data.y ?? 0,
  }))
  const edges = raw.edges.map(e => ({ ...e, y0: 0, y1: 0, sankeyWidth: 0 }))
  const semantic = resolveThemeSemanticColors(theme)
  const attempt = runNetworkCustomLayout({
    size, nodes, edges, customLayout: props.customNetworkLayout, previousResult: null, revision: 0,
    config: { ...props, themeSemantic: semantic, themeCategorical: theme.colors.categorical,
      themeSequential: theme.colors.sequential, themeSelectionOpacity: theme.colors.selectionOpacity },
  })
  if (attempt.kind === "failure") throw Error(attempt.diagnostic.message)
  const result = attempt.result
  const perspective = resolveNetworkPerspective(props.perspective)
  const parts = { sceneNodes: result.sceneNodes ?? [], sceneEdges: result.sceneEdges ?? [],
    labels: result.labels ?? [], htmlMarks: result.htmlMarks }
  const scene = perspective ? projectNetworkScene({ ...parts, size, theme: semantic, chartType: "force",
    perspective, bounds: result.perspectiveBounds }) : parts
  const nodeIds = new Set(raw.nodes.keys())
  const edgeIds = new Set()
  const byDatum = new Map()
  const data = {
    nodes: Array.from(nodeIds, id => ({ id })),
    edges: edges.map((e, i) => {
      let id = String(e.data.id ?? JSON.stringify(e._edgeKey))
      if (edgeIds.has(id)) id = JSON.stringify([id, i])
      edgeIds.add(id)
      byDatum.set(e.data, id)
      return { id, source: e.source, target: e.target, value: e.value }
    }),
  }
  return { result, scene, data, nodeIds, edgeIds, byDatum, plot }
}

function ink(value, opacity = 1) {
  if (!value || value === "none" || !opacity) return "none"
  // Leave CSS variables, gradients and patterns to SVG. Unresolved paint
  // differs from transparent ink and can change with the host theme.
  const parsed = typeof value === "string" && color(value)
  if (!parsed) return undefined
  if (!parsed.opacity) return "none"
  parsed.opacity *= opacity
  return parsed.formatHex8()
}

function geometry(item) {
  if (item.pathD) return { shape: "outline", d: item.pathD }
  switch (item.type) {
    case "line": return { shape: "path", points: [[item.x1, item.y1], [item.x2, item.y2]] }
    case "rect": return { shape: "rect", x: item.x, y: item.y, width: item.w, height: item.h }
    case "circle": return { shape: "point", x: item.cx, y: item.cy, radius: item.r }
    case "symbol": return { shape: "point", x: item.cx, y: item.cy, radius: symbolRadius(item.size) }
    case "glyph": {
      const { centerDx, centerDy, radius } = glyphHitGeometry(item.glyph, item.size)
      return { shape: "point", x: item.cx + centerDx, y: item.cy + centerDy, radius }
    }
    case "arc": {
      const d = arc().innerRadius(item.innerR).outerRadius(item.outerR)
        .startAngle(item.startAngle + Math.PI / 2).endAngle(item.endAngle + Math.PI / 2)()
      return { shape: "outline", d, x: item.cx, y: item.cy }
    }
    default: throw TypeError("Missing geometry for " + item.type)
  }
}

export function drawRecipe(layout, selection) {
  const { result, scene, data, nodeIds, edgeIds, byDatum, plot } = layout
  const marks = [], art = [], under = [], records = new Map()
  const ids = new Map()
  function add(item, index, edge) {
    const { datum, type } = item
    const restyle = edge ? result.restyleEdge : result.restyle
    const style = { ...item.style, ...restyle?.(item, selection) }
    const raw = datum?.createdByFrame ? datum.data : datum
    const key = String(item.id ?? raw?.id ?? index)
    const base = (edge ? "link:" : "node:") + key
    const count = ids.get(base) ?? 0
    ids.set(base, count + 1)
    const id = count ? JSON.stringify([base, count]) : base
    const line = type === "line" || type === "curved" && (!style.fill || style.fill === "none")
    const opacity = style.opacity ?? 1
    const fill = line ? "none" : ink(style.fill, opacity * (style.fillOpacity ?? 1))
    const stroke = style.strokeWidth === 0 ? "none" : ink(style.stroke ?? (line ? "#999" : undefined),
      opacity * (style.strokeOpacity ?? 1))
    const visible = fill !== "none" || stroke !== "none"
    const width = style.strokeWidth || 1
    const complex = type === "glyph" || type === "symbol" || item.faces?.length || item._gradient ||
      item._perspectivePart || fill === undefined || stroke === undefined
    const jsx = () => edge ? networkSceneEdgeToSVG({ ...item, style }, index) :
      networkSceneNodeToSVG({ ...item, style }, index)
    // V3 keeps table-only edges in the accessible scene and paints them
    // behind the nodes. They have no reading in the interactive plot.
    const tableOnly = edge && (result.edgeHitTesting === false || item.interactive === false)
    if (datum == null || tableOnly) {
      if (visible || complex) (edge ? under : art).push(jsx())
      return
    }
    const shape = geometry(item)
    const dash = style.strokeDasharray?.split(/[ ,]+/).map(Number).filter(n => n > 0)
    // Coincident endpoints occur in a force solve. Keep their reading and
    // a point target without inventing a visible segment.
    const coincident = type === "line" && item.x1 === item.x2 && item.y1 === item.y2
    const drawing = !coincident && visible && !complex ? { ...shape, fill, stroke, strokeWidth: width, dash } : []
    if (complex) (edge ? under : art).push(jsx())
    let hitArea = coincident ? { shape: "point", x: item.x1, y: item.y1, radius: Math.max(3, width / 2) } :
      line ? { ...shape, fill: "none", stroke: "edge", strokeWidth: Math.max(12, width) } :
      shape.shape === "point" ? { ...shape, radius: Math.max(12, shape.radius + 5) } : shape
    const path = item._hitPath
    if (path) {
      const [x, y, sx, sy] = path.transform
      if (sx !== 1 || sy !== 1) throw RangeError("Bake scaled paths into plot coordinates")
      hitArea = { shape: "outline", d: path.pathD, x, y, fill: path.fill ? "series" : "none",
        ...(path.strokeWidth && { stroke: "edge", strokeWidth: path.strokeWidth }) }
    }
    const source = edge ? byDatum.get(raw) ?? byDatum.get(raw?.data) ?? (edgeIds.has(key) ? key : undefined) :
      [key, String(raw?.id)].find(n => nodeIds.has(n))
    const owner = source === undefined ? {} : edge ? { edge: source } : { node: source }
    const label = item.label ?? raw?.label ?? raw?.name ?? raw?.title
    const members = Array.isArray(raw?.edgeIds) ? raw.edgeIds : undefined
    const parent = item.navParentId == null ? undefined : "node:" + item.navParentId
    marks.push({ id, ...owner, members, parent, zIndex: edge ? -1 : parent ? 1 : 0, label: typeof label === "string" && label.trim() ? label : undefined,
      mark: { drawing, hitArea } })
    records.set(id, { datum, edge, item })
  }
  scene.sceneNodes.forEach((n, i) => add(n, i, false))
  if (scene.sceneNodes.some(n => n.navParentId != null)) {
    const item = m => records.get(m.id).item
    marks.sort((a, b) => item(a).x - item(b).x || item(a).y - item(b).y)
  }
  scene.sceneEdges.forEach((e, i) => add(e, i, true))
  return { data, plot, records, marks, art, under }
}
