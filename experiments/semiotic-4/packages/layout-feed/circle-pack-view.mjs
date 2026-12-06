import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { createTooltip } from "./dist/tooltip.js"
import { cursorIndex, navigationIntent } from "./dist/keyboard.js"
import { keyedTable } from "./dist/keyed-table.js"

const width = 600
const height = 400
const parentFill = "#c5d9d6"
const leafFill = "#267582"
const cursorStroke = "#16323d"

function disksOf(report) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  return nodes.filter(node => node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
    .map(node => ({ id: node.id, label: node.label ?? node.id, value: node.value, parent: node.parent ?? null,
      x: node.x, y: node.y, r: node.r }))
}

export async function mountCirclePack(container, request = {}, options = {}) {
  const { nodes, data, title = "Circle pack", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown circle pack option " + Object.keys(unknown)[0])
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const owner = await createNetworkChart({ kind: "circlepack",
    ...(nodes !== undefined && { nodes }), ...(data !== undefined && { data }) }, { source: options.source })
  const root = doc.createElement("div")
  root.dataset.circlePack = ""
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
    idPrefix: "semiotic-circle-tip-",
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
  let disks = []
  let cursor = -1
  let pointer = false
  const parents = () => new Set(disks.map(disk => disk.parent))
  function semantics(offset, limit) {
    const rows = disks.map(disk => ({ id: disk.id, cells: [disk.label, disk.value],
      shape: { kind: "point", x: disk.x, y: disk.y, radius: disk.r } }))
    return readingPage({ component: "circlepack", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision }, rows, offset, limit)
  }
  function hit(x, y) {
    for (let i = disks.length - 1; i >= 0; i--) {
      const disk = disks[i]
      const dx = x - disk.x
      const dy = y - disk.y
      if (dx * dx + dy * dy <= disk.r * disk.r) return i
    }
    return -1
  }
  function clientBox(disk) {
    const box = canvas.getBoundingClientRect()
    const sx = box.width / width
    const sy = box.height / height
    const left = box.left + (disk.x - disk.r) * sx
    const top = box.top + (disk.y - disk.r) * sy
    return { left, top, width: disk.r * 2 * sx, bottom: top + disk.r * 2 * sy }
  }
  function show(index) {
    cursor = index
    const disk = disks[index]
    if (!disk) { tooltip.hide(); return }
    tooltip.show(disk.label + " · " + disk.value, clientBox(disk))
  }
  function paint() {
    const ratio = win.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const context = canvas.getContext("2d")
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    const enclosing = parents()
    for (const [index, disk] of disks.entries()) {
      context.beginPath()
      context.arc(disk.x, disk.y, disk.r, 0, Math.PI * 2)
      context.fillStyle = enclosing.has(disk.id) ? parentFill : leafFill
      context.fill()
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        context.stroke()
      }
    }
  }
  function present(report) {
    disks = disksOf(report)
    if (cursor >= disks.length) cursor = disks.length - 1
    const text = disks.length + (disks.length === 1 ? " disk" : " disks")
    if (summary.textContent !== text) summary.textContent = text
    table.prepare({ caption: title + " data", columns: ["Node", "Value"], total: disks.length,
      rows: (offset, limit) => disks.slice(offset, offset + limit).map(disk => ({ id: disk.id, cells: [disk.label, String(disk.value)] })) })()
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
    const index = cursorIndex(step, cursor, disks.length)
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
