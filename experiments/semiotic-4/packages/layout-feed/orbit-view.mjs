import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { createTooltip } from "./dist/tooltip.js"
import { cursorIndex, navigationIntent } from "./dist/keyboard.js"
import { keyedTable } from "./dist/keyed-table.js"

const width = 600
const height = 400
const nodeFill = "#267582"
const edgeStroke = "#829da1"
const cursorStroke = "#16323d"
const linePath = /^M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) L(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/

function nodesOf(report) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  return nodes.filter(node => node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
    .map(node => ({ id: node.id, label: node.label ?? node.id, value: node.value, parent: node.parent ?? null,
      x: node.x, y: node.y, r: node.r }))
}

function edgesOf(report) {
  const edges = selectedNetworkScene(report)?.edges
  if (!Array.isArray(edges)) return []
  const lines = []
  for (const edge of edges) {
    const match = typeof edge.path === "string" ? linePath.exec(edge.path) : null
    if (!match || edge.shape !== "line") continue
    lines.push({ id: edge.id, source: edge.source, target: edge.target,
      x1: Number(match[1]), y1: Number(match[2]), x2: Number(match[3]), y2: Number(match[4]) })
  }
  return lines
}

function ringsOf(report) {
  const guides = selectedNetworkScene(report)?.guides
  if (!Array.isArray(guides)) return []
  return guides.filter(guide => guide.kind === "ring" && Number.isFinite(guide.x) && Number.isFinite(guide.y) && Number.isFinite(guide.r))
    .map(guide => ({ parent: guide.parent ?? null, x: guide.x, y: guide.y, r: guide.r }))
}

export async function mountOrbit(container, request = {}, options = {}) {
  const { nodes, data, title = "Orbit", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown orbit option " + Object.keys(unknown)[0])
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const owner = await createNetworkChart({ kind: "orbit",
    ...(nodes !== undefined && { nodes }), ...(data !== undefined && { data }) }, { source: options.source })
  const root = doc.createElement("div")
  root.dataset.orbit = ""
  const plot = doc.createElement("div")
  plot.tabIndex = 0
  plot.setAttribute("role", "group")
  plot.setAttribute("aria-label", title)
  if (description) plot.setAttribute("aria-description", description)
  plot.style.cssText = "position:relative;width:fit-content;max-width:100%"
  const canvas = doc.createElement("canvas")
  canvas.setAttribute("aria-hidden", "true")
  canvas.style.cssText = "display:block;width:" + width + "px;max-width:100%;height:auto"
  const tooltip = createTooltip(plot, {
    idPrefix: "semiotic-orbit-tip-",
    plain: "padding:4px 8px;background:white;color:#16323d;border:1px solid #829da1",
    onDismiss() { cursor = -1; paint() }
  })
  plot.append(canvas, tooltip.element)
  const summary = doc.createElement("p")
  const table = keyedTable(doc, { rowAttribute: "data-source-id" })
  root.append(plot, summary, table.element)
  container.append(root)
  const listeners = new win.AbortController()
  const on = (target, event, handler) => target.addEventListener(event, handler, { signal: listeners.signal })
  let revision = 0
  let nodesDrawn = []
  let edges = []
  let rings = []
  let cursor = -1
  let pointer = false
  function semantics(offset, limit) {
    const rows = nodesDrawn.map(node => ({ id: node.id, cells: [node.label, node.value],
      shape: { kind: "point", x: node.x, y: node.y, radius: node.r } }))
    return readingPage({ component: "orbit", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision }, rows, offset, limit)
  }
  function hit(x, y) {
    for (let i = nodesDrawn.length - 1; i >= 0; i--) {
      const node = nodesDrawn[i]
      const dx = x - node.x
      const dy = y - node.y
      if (dx * dx + dy * dy <= node.r * node.r) return i
    }
    return -1
  }
  function clientBox(node) {
    const box = canvas.getBoundingClientRect()
    const sx = box.width / width
    const sy = box.height / height
    const left = box.left + (node.x - node.r) * sx
    const top = box.top + (node.y - node.r) * sy
    return { left, top, width: node.r * 2 * sx, bottom: top + node.r * 2 * sy }
  }
  function show(index) {
    cursor = index
    const node = nodesDrawn[index]
    if (!node) { tooltip.hide(); return }
    tooltip.show(node.label + " · " + node.value, clientBox(node))
  }
  function paint() {
    const ratio = win.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const context = canvas.getContext("2d")
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    context.strokeStyle = edgeStroke
    context.lineWidth = 2
    for (const ring of rings) {
      context.beginPath()
      context.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2)
      context.stroke()
    }
    for (const edge of edges) {
      context.beginPath()
      context.moveTo(edge.x1, edge.y1)
      context.lineTo(edge.x2, edge.y2)
      context.stroke()
    }
    for (const [index, node] of nodesDrawn.entries()) {
      context.beginPath()
      context.arc(node.x, node.y, node.r, 0, Math.PI * 2)
      context.fillStyle = nodeFill
      context.fill()
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        context.stroke()
        context.strokeStyle = edgeStroke
        context.lineWidth = 2
      }
    }
  }
  function present(report) {
    nodesDrawn = nodesOf(report)
    edges = edgesOf(report)
    rings = ringsOf(report)
    if (cursor >= nodesDrawn.length) cursor = nodesDrawn.length - 1
    const text = nodesDrawn.length + (nodesDrawn.length === 1 ? " node" : " nodes")
    if (summary.textContent !== text) summary.textContent = text
    table.prepare({ caption: title + " data", columns: ["Node", "Value"], total: nodesDrawn.length,
      rows: (offset, limit) => nodesDrawn.slice(offset, offset + limit).map(node => ({ id: node.id, cells: [node.label, String(node.value)] })) })()
    paint()
    if (cursor >= 0 && tooltip.element.hidden === false) show(cursor)
  }
  function plotPoint(event) {
    const box = canvas.getBoundingClientRect()
    return { x: (event.clientX - box.left) / box.width * width, y: (event.clientY - box.top) / box.height * height }
  }
  on(canvas, "pointermove", event => {
    pointer = true
    const point = plotPoint(event)
    const index = hit(point.x, point.y)
    if (index < 0) { cursor = -1; tooltip.hide(); paint(); return }
    show(index)
    paint()
  })
  on(canvas, "pointerleave", () => {
    if (!pointer) return
    pointer = false
    cursor = -1
    tooltip.hide()
    paint()
  })
  on(plot, "keydown", event => {
    const intent = navigationIntent(event)
    if (!intent) return
    event.preventDefault()
    pointer = false
    if (intent.kind === "dismiss") { cursor = -1; tooltip.hide(); paint(); return }
    const step = intent.kind === "axis"
      ? { kind: intent.key === "ArrowRight" || intent.key === "ArrowDown" ? "next" : "previous" }
      : intent
    const index = cursorIndex(step, cursor, nodesDrawn.length)
    if (index === null) return
    show(index)
    paint()
  })
  try {
    present(owner.snapshot())
    return {
      semanticScene: semantics,
      push(input) {
        const report = owner.push(input)
        if (!(Array.isArray(input) && !input.length)) revision++
        present(report)
        return report
      },
      snapshot: owner.snapshot,
      dispose() {
        listeners.abort()
        tooltip.dispose()
        root.remove()
        owner.dispose()
      }
    }
  } catch (error) {
    listeners.abort()
    tooltip.dispose()
    root.remove()
    owner.dispose()
    throw error
  }
}
