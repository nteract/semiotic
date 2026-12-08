import { presentReview, referenceLink, clearReview } from "../review-canvas.mjs"
import { createTimeChart } from "../../packages/layout-feed/time.mjs"
import { openHistoricalSwarm } from "./historical-swarm.mjs"

const readings = [6, 4, -7, 2, 5, -3, 8, -6]
const categories = ["North", "South"]
function sample(index) {
  return { id: "Reading " + (index + 1), time: index + Math.floor(index / 3), value: readings[index % readings.length],
    category: categories[index % categories.length] }
}
function element(tag, text) {
  const el = document.createElement(tag)
  if (text !== undefined) el.textContent = text
  return el
}
function svg(tag, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  return node
}
const embedded = document.querySelector("#time-plot-wasm")
const source = embedded && Uint8Array.from(atob(embedded.textContent.trim()), c => c.charCodeAt(0))
const options = source ? { source: await WebAssembly.compile(source) } : {}

async function chart(request) {
  const root = document.querySelector("#" + request.chart)
  const owner = request.chart === "waterfall" ? await createTimeChart(request, options) : await openHistoricalSwarm(request, options)
  const caption = element("p")
  const plot = element("div")
  plot.className = "plot"
  const view = svg("svg", { viewBox: "-8 -8 " + (request.plot.width+16) + " " + (request.plot.height+16), role: "group", "aria-label": root.querySelector("h2").textContent })
  const tooltip = element("div")
  tooltip.setAttribute("role", "tooltip")
  tooltip.id = request.chart + "-tooltip"
  tooltip.hidden = true
  plot.append(view, tooltip)
  const table = element("table")
  table.createCaption().textContent = "Retained readings"
  const header = table.createTHead().insertRow()
  for (const label of ["Reading", "Time", "Value", "Sensor"]) { const th = element("th",label); th.scope="col"; header.append(th) }
  const body = table.createTBody()
  root.append(caption, plot, table)
  function draw(scene) {
    tooltip.hidden = true
    const marks = []
    const names = new Map(scene.rows.map(r => [r.id, r]))
    for (const m of scene.marks) {
      const rect = m.type === "rect"
      const shape = rect ? svg("rect", { x:m.x, y:m.y, width:m.width, height:m.height, fill:m.fill })
        : svg("circle", { cx:m.x, cy:m.y, r:m.r, fill:m.fill, opacity:m.opacity })
      const row = names.get(m.id)
      const description = rect ? m.id + " · " + m.baseline + " to " + m.cumEnd + " (change " + m.delta + ")"
        : m.id + " · " + row.category + ", time " + row.time + ", value " + row.value
      shape.setAttribute("tabindex", "0")
      shape.setAttribute("data-id", m.id)
      shape.setAttribute("aria-label", description)
      function show(point) {
        tooltip.textContent = description
        tooltip.hidden = false
        const box = point ? { x:point.x, y:point.y, width:0 } : shape.getBoundingClientRect()
        const container = plot.getBoundingClientRect()
        tooltip.style.left = Math.max(0, Math.min(container.width-tooltip.offsetWidth, box.x-container.x+box.width/2)) + "px"
        tooltip.style.top = Math.max(0, box.y-container.y-tooltip.offsetHeight-4) + "px"
      }
      const hide = () => { tooltip.hidden = true }
      shape.showReading = show
      shape.onpointerenter = shape.onfocus = () => show()
      shape.onpointerleave = shape.onblur = hide
      shape.onkeydown = event => { if (event.key === "Escape") hide() }
      marks.push(shape)
    }
    view.replaceChildren(...marks)
    presentReview(view, { selector: "[data-id]", tooltip,
      inspect: (mark, point) => { if (mark) mark.showReading(point); else tooltip.hidden = true } })
    caption.textContent = scene.chart === "waterfall" ? "Starting balance " + scene.baseline + " · " + scene.marks.length + " bars"
      : scene.marks.length + " readings · blue North, orange South"
    body.replaceChildren(...scene.rows.map(r => {
      const tr = element("tr")
      for (const value of [r.id,r.time,r.value ?? "Missing",r.category ?? ""]) tr.insertCell().textContent = value
      return tr
    }))
    root.dataset.revision = String(scene.revision)
  }
  draw(owner.snapshot())
  return { push(batch) { draw(owner.push(batch)) }, dispose() { clearReview(plot); owner.dispose() } }
}
referenceLink(document.querySelector("header"))
let index = 5
const base = { capacity: 6, plot: { width: 380, height: 175 }, data: Array.from({ length:index }, (_,i) => sample(i)) }
const status = document.querySelector("#status")
try {
  const charts = await Promise.all([chart({ ...base, chart: "waterfall", initialValue: 20, gap: 3 }),
    chart({ ...base, chart: "swarm", radius: 5, colors: { North: "#236999", South: "#c45d26" } })])
  const push = document.querySelector("#push")
  const reject = document.querySelector("#reject")
  push.disabled = reject.disabled = false
  status.textContent = "Five initial readings."
  push.onclick = () => {
    const batch = [sample(index), sample(index+1), sample(index+2)]
    for (const c of charts) c.push(batch)
    index += batch.length
    status.textContent = "Pushed three readings."
  }
  reject.onclick = () => {
    const errors = []
    for (const c of charts) {
      try { c.push([sample(index),sample(index)]) } catch (error) { errors.push(error.message) }
    }
    status.textContent = "Duplicate batch rejected by " + errors.length + " charts. Previous readings retained."
  }
  window.addEventListener("pagehide", () => charts.forEach(c => c.dispose()), { once:true })
} catch (error) { status.textContent = error.message }
