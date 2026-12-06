import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { createTooltip } from "./dist/tooltip.js"
import { cursorIndex, navigationIntent } from "./dist/keyboard.js"
import { keyedTable } from "./dist/keyed-table.js"

const width = 600
const height = 400
const nodeFill = "#267582"
const ribbonFill = "#c5d9d6"
const cursorStroke = "#16323d"

function groupsOf(report) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  const groups = []
  for (const node of nodes) {
    const base = { id: node.id, label: node.label ?? node.id, value: node.value }
    if (node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
      groups.push({ ...base, shape: "circle", x: node.x, y: node.y, r: node.r, path: null })
    else if (node.shape === "arc" && typeof node.path === "string" && Number.isFinite(node.x) && Number.isFinite(node.y))
      groups.push({ ...base, shape: "arc", x: node.x, y: node.y, r: 7.5, path: node.path,
        startAngle: node.startAngle, endAngle: node.endAngle })
  }
  return groups
}

function ribbonsOf(report) {
  const edges = selectedNetworkScene(report)?.edges
  if (!Array.isArray(edges)) return []
  return edges.filter(edge => edge.shape === "ribbon" && typeof edge.path === "string")
    .map(edge => ({ id: edge.id, source: edge.source, target: edge.target, value: edge.value,
      direction: edge.direction, path: edge.path }))
}

function commits(input) {
  if (Array.isArray(input)) return input.length > 0
  if (!input || typeof input !== "object") return false
  if (!Object.keys(input).some(key => key === "nodes" || key === "edges")) return true
  return (input.nodes?.length || 0) + (input.edges?.length || 0) > 0
}

export async function mountChord(container, request = {}, options = {}) {
  const { nodes, edges, data, title = "Chord", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown chord option " + Object.keys(unknown)[0])
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const owner = await createNetworkChart({ kind: "chord",
    ...(nodes !== undefined && { nodes }), ...(edges !== undefined && { edges }),
    ...(data !== undefined && { data }) }, { source: options.source })
  const root = doc.createElement("div")
  root.dataset.chord = ""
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
    idPrefix: "semiotic-chord-tip-",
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
  let groups = []
  let ribbons = []
  let cursor = -1
  let pointer = false
  function semantics(offset, limit) {
    const rows = groups.map(group => ({ id: group.id, cells: [group.label, group.value],
      shape: { kind: "point", x: group.x, y: group.y, radius: group.r } }))
    return readingPage({ component: "chord", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision }, rows, offset, limit)
  }
  function hit(x, y) {
    const context = canvas.getContext("2d")
    const ratio = win.devicePixelRatio || 1
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    for (let i = groups.length - 1; i >= 0; i--) {
      const group = groups[i]
      if (group.shape === "circle") {
        const dx = x - group.x
        const dy = y - group.y
        if (dx * dx + dy * dy <= group.r * group.r) return i
      } else if (context.isPointInPath(new win.Path2D(group.path), x, y)) return i
    }
    return -1
  }
  function clientBox(group) {
    const box = canvas.getBoundingClientRect()
    const sx = box.width / width
    const sy = box.height / height
    const left = box.left + (group.x - group.r) * sx
    const top = box.top + (group.y - group.r) * sy
    return { left, top, width: group.r * 2 * sx, bottom: top + group.r * 2 * sy }
  }
  function show(index) {
    cursor = index
    const group = groups[index]
    if (!group) { tooltip.hide(); return }
    tooltip.show(group.label + " · " + group.value, clientBox(group))
  }
  function paint() {
    const ratio = win.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const context = canvas.getContext("2d")
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    context.fillStyle = ribbonFill
    for (const ribbon of ribbons) context.fill(new win.Path2D(ribbon.path))
    for (const [index, group] of groups.entries()) {
      context.beginPath()
      context.fillStyle = nodeFill
      if (group.shape === "circle") {
        context.arc(group.x, group.y, group.r, 0, Math.PI * 2)
        context.fill()
      } else context.fill(new win.Path2D(group.path))
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        if (group.shape === "circle") context.stroke()
        else context.stroke(new win.Path2D(group.path))
      }
    }
  }
  function present(report) {
    groups = groupsOf(report)
    ribbons = ribbonsOf(report)
    if (cursor >= groups.length) cursor = groups.length - 1
    const text = groups.length + (groups.length === 1 ? " node" : " nodes")
    if (summary.textContent !== text) summary.textContent = text
    table.prepare({ caption: title + " data", columns: ["Node", "Value"], total: groups.length,
      rows: (offset, limit) => groups.slice(offset, offset + limit).map(group => ({ id: group.id, cells: [group.label, String(group.value)] })) })()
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
    const index = cursorIndex(step, cursor, groups.length)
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
        if (commits(input)) revision++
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
