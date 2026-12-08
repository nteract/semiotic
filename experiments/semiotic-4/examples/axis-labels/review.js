import { presentReview, referenceLink } from "../review-canvas.mjs"
import { initAxisSolver } from "./solver.mjs"
import { axisTickCandidates, prepareAxisLabels } from "../../packages/axis-labels/author.mjs"

import { layoutAxisLabels } from "../../packages/axis-labels/layout.mjs"
import { svgLabelBounds } from "../../packages/axis-labels/measure.mjs"

const $ = (id) => document.getElementById(id)
const svg = $("chart")
referenceLink(document.querySelector("header") ?? $("controls"))
const NS = "http://www.w3.org/2000/svg"
function element(tag, attrs, parent, text) {
  const node = document.createElementNS(NS, tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  if (text !== undefined) node.textContent = text
  parent.appendChild(node)
  return node
}

const number = new Intl.NumberFormat("en-US")
const calendar = (options) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options })
const fullDate = calendar({ weekday: "short", month: "short", day: "numeric" })
const shortDate = calendar({ month: "numeric", day: "numeric" })
const monthDate = calendar({ month: "short", day: "numeric", year: "numeric" })
const samples = {
  rail: {
    title: "Station boardings", description: "Illustrative passenger counts along a commuter line. The junctions are landmarks.",
    unit: "boardings", names: ["East Terminal", "Elm", "North Market Junction", "Pine", "Museum", "West Junction", "Bay", "Hill", "South Terminal"],
    short: ["East", "Elm", "Market Jct", "Pine", "Museum", "West Jct", "Bay", "Hill", "South"],
    counts: [125, 68, 171, 84, 119, 153, 58, 93, 146], landmarks: [2, 5], side: "bottom"
  },
  revenue: {
    title: "Revenue thresholds", description: "Illustrative account counts at unevenly spaced revenue thresholds. The three contract thresholds are landmarks.",
    unit: "accounts", names: [0, 12500, 25000, 55000, 75000, 80000, 85000, 90000, 120000],
    counts: [86, 64, 78, 51, 105, 87, 48, 39, 32], landmarks: [2, 4, 8], side: "top"
  },
  date: {
    title: "Daily water readings", description: "Illustrative daily reservoir readings across a month boundary. The first of the month and Sundays are landmarks.",
    unit: "megalitres", names: Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, 10, 26 + i))),
    counts: [7, 9, 12, 11, 8, 10, 14, 18, 15, 9, 12, 10], landmarks: [3, 5, 10], side: "bottom"
  },
  threshold: {
    title: "One long threshold label", description: "Ten short labels flank a longer threshold at 40. Compare the live widths and priorities with the published 400-pixel example below.",
    unit: "readings", names: Array.from({ length: 11 }, (_, i) => i * 10),
    counts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], landmarks: [4], side: "bottom"
  },
  dense: {
    title: "Elevation survey", description: "Illustrative survey counts at 25 elevations. Each 1,000-foot contour is a landmark.",
    unit: "samples", names: Array.from({ length: 25 }, (_, i) => i * 250),
    counts: [4, 7, 9, 7, 10, 13, 11, 8, 13, 17, 12, 9, 15, 19, 12, 10, 7, 9, 13, 10, 8, 6, 8, 4, 3],
    landmarks: [0, 4, 8, 12, 16, 20, 24], side: "left"
  }
}

function formatter(id, mode) {
  const sample = samples[id]
  if (id === "threshold") return value => value === 40 && mode !== "short" ? "A long threshold label" : String(value)
  if (id === "rail") return (value) => mode === "short" ? sample.short[sample.names.indexOf(value)] : String(value)
  if (id === "revenue") return (value) => mode === "short" && value !== 0 ? "$" + (value / 1000) + "k" : "$" + number.format(value)
  if (id === "dense") return (value) => number.format(value) + (mode === "short" ? " ft" : " feet")
  if (mode === "context") return (value, i, all) => {
    const tick = new Date(value)
    const previous = i > 0 && all ? new Date(all[i - 1]) : undefined
    return !previous || tick.getUTCMonth() !== previous.getUTCMonth() || tick.getUTCFullYear() !== previous.getUTCFullYear()
      ? monthDate.format(tick) : String(tick.getUTCDate())
  }
  return (value) => (mode === "short" ? shortDate : fullDate).format(value)
}

function dataKey(value) { return value instanceof Date ? +value : value }
function scaleFor(sample, span, horizontal) {
  const keys = sample.names.map(dataKey)
  const categorical = typeof keys[0] === "string"
  const scale = (value) => {
    const fraction = categorical ? keys.indexOf(dataKey(value)) / (keys.length - 1)
      : (Number(value) - keys[0]) / (keys.at(-1) - keys[0])
    return span * (horizontal ? fraction : 1 - fraction)
  }
  scale.domain = () => [sample.names[0], sample.names.at(-1)]
  scale.ticks = () => sample.names
  return scale
}

function horizontal(side) { return side === "top" || side === "bottom" }

function tickText(label, side, parent) {
  const h = horizontal(side)
  const sign = side === "left" || side === "top" ? -1 : 1
  const x = h ? 0 : sign * 8
  const y = h ? sign * (label.angle ? 12 : 18) : 0
  return element("text", {
    x, y, "text-anchor": label.anchor, "dominant-baseline": label.baseline,
    transform: "translate(" + (h ? label.pixel : 0) + " " + (h ? 0 : label.pixel) + ") rotate(" + label.angle + ")",
    "font-family": "Arial, sans-serif", "font-size": label.landmark ? 13 : 12,
    "font-weight": label.landmark ? 700 : 400, fill: label.landmark ? "#134d43" : "#253c36",
    "data-index": label.index, "data-landmark": String(label.landmark)
  }, parent, label.text)
}

function preparedAt(span, id, axis, probe, margins) {
  const sample = samples[id]
  const h = horizontal(axis.orient)
  const scale = scaleFor(sample, span, h)
  const ticks = axisTickCandidates({ scale, axis, horizontal: h, size: span })
  const measure = label => {
    const node = tickText(label, axis.orient, probe)
    const box = svgLabelBounds(node, probe)
    node.remove()
    const x = h ? label.pixel : 0
    const y = h ? 0 : label.pixel
    if (margins) {
      margins.left = Math.max(margins.left, x - box.left + 4)
      margins.right = Math.max(margins.right, box.right - x + 4)
      margins.top = Math.max(margins.top, y - box.top + 4)
      margins.bottom = Math.max(margins.bottom, box.bottom - y + 4)
    }
    return h ? { start: box.left, end: box.right } : { start: box.top, end: box.bottom }
  }
  const options = { ticks, axis, measure, gap: +$("gap").value, landmarkBonus: +$("bonus").value, rotationPenalty: +$("angle-cost").value }
  const full = prepareAxisLabels({ ...options, axis: { ...axis, autoRotate: false } }).plans[0]
  let layout
  try { layout = layoutAxisLabels({ ...options, solve: solver, formatContext: $("context").value }) }
  catch (error) {
    if (error.code !== "requiredLabelsCannotFit") throw error
    layout = { request: error.request, scope: error.scope, error: error.code, result: null, labels: [] }
  }
  return { layout, full, scale }
}

function hideTip() {
  $("tip").hidden = true
  svg.querySelector("[aria-describedby]")?.removeAttribute("aria-describedby")
}
function attachTip(dot, text) {
  const show = (point) => {
    hideTip()
    const tip = $("tip")
    tip.textContent = text
    tip.hidden = false
    dot.setAttribute("aria-describedby", "tip")
    const box = point?.x !== undefined ? { right: point.x, top: point.y } : dot.getBoundingClientRect()
    tip.style.left = tip.style.top = "0px"
    const size = tip.getBoundingClientRect()
    const zoom = size.width / parseFloat(getComputedStyle(tip).width)
    const x = Math.max(3, Math.min(innerWidth - size.width - 3, box.right + 5))
    const y = Math.max(3, Math.min(innerHeight - size.height - 3, box.top - size.height - 3))
    tip.style.left = (x - size.left) / zoom + "px"
    tip.style.top = (y - size.top) / zoom + "px"
  }
  dot.showReading = show
  dot.addEventListener("mouseenter", () => show())
  dot.addEventListener("mouseleave", hideTip)
  dot.addEventListener("focus", () => show())
  dot.addEventListener("blur", hideTip)
  dot.addEventListener("keydown", e => { if (e.key === "Escape") hideTip() })
}

function plot(sample, axis, scale, span, depth, drawing) {
  const h = horizontal(axis.orient)
  const sign = axis.orient === "left" || axis.orient === "top" ? 1 : -1
  const max = Math.max(...sample.counts)
  const points = sample.names.map((name, i) => {
    const pixel = scale(name)
    const value = sign * depth * sample.counts[i] / max
    return h ? { x: pixel, y: value } : { x: value, y: pixel }
  })
  for (const fraction of [0, .5, 1]) {
    const cross = depth * sign * fraction
    element("line", h ? { x1: 0, x2: span, y1: cross, y2: cross, stroke: fraction ? "#e1e8e2" : "#92a49b" }
      : { x1: cross, x2: cross, y1: 0, y2: span, stroke: fraction ? "#e1e8e2" : "#92a49b" }, drawing)
  }
  element("polyline", { points: points.map(({ x, y }) => x + "," + y).join(" "), fill: "none", stroke: "#448879", "stroke-width": 2 }, drawing)
  points.forEach(({ x, y }, i) => {
    const name = formatter($("example").value, "full")(sample.names[i])
    const text = name + " · " + number.format(sample.counts[i]) + " " + sample.unit
    const dot = element("circle", { cx: x, cy: y, r: 4.2, fill: "#1b695b", tabindex: "0", role: "img",
      "data-mark": i, "aria-label": text }, drawing)
    attachTip(dot, text)
    const p = scale(sample.names[i])
    element("line", h ? { x1: p, x2: p, y1: 0, y2: -sign * 5, stroke: "#758d82" }
      : { x1: 0, x2: -sign * 5, y1: p, y2: p, stroke: "#758d82" }, drawing)
  })
}

let chosen = true
let solver
let frame
let version = 0
function render() {
  if (!solver) return
  hideTip()
  const id = $("example").value
  const sample = samples[id]
  const side = $("orientation").value
  const h = horizontal(side)
  const mode = $("format").value
  const format = formatter(id, mode)
  const landmarkValues = new Set(sample.landmarks.map(i => dataKey(sample.names[i])))
  const axis = { orient: side, tickValues: sample.names, tickFormat: format, tickAnchor: $("anchor").value,
    landmarkTicks: value => landmarkValues.has(dataKey(value)), autoRotate: h && $("rotate").checked,
    includeMin: $("minimum").checked, includeMax: $("maximum").checked }
  const width = Math.floor(Math.min(+$("width").value, $("chart-box").clientWidth - 2))
  const outerHeight = h ? 186 : Math.max(208, Math.min(352, width * .62))
  $("chart-title").textContent = sample.title
  $("chart-description").textContent = sample.description
  $("width-value").textContent = width + " px"
  $("gap-value").textContent = $("gap").value + " px"
  $("bonus-value").textContent = $("bonus").value
  $("cost-value").textContent = $("angle-cost").value
  $("rotate").disabled = !h
  $("angle-cost").disabled = !axis.autoRotate
  svg.replaceChildren()
  element("title", { id: "svg-title" }, svg, sample.title)
  element("desc", { id: "svg-description" }, svg, sample.description + " Hover a point or use the chart's keyboard navigation to read its value.")
  const probe = element("g", { visibility: "hidden", "aria-hidden": "true" }, svg)
  const margins = { left: 12, right: 12, top: 12, bottom: 12 }
  preparedAt(h ? width : outerHeight, id, axis, probe, margins)
  const span = Math.max(1, h ? width - margins.left - margins.right : outerHeight - margins.top - margins.bottom)
  const { layout, scale, full } = preparedAt(span, id, axis, probe)
  probe.remove()
  const height = h ? outerHeight + margins.top + margins.bottom : outerHeight
  const depth = h ? outerHeight : Math.max(1, width - margins.left - margins.right)
  const originX = side === "right" ? width - margins.right : margins.left
  const originY = side === "bottom" ? height - margins.bottom : margins.top
  svg.setAttribute("viewBox", "0 0 " + width + " " + height)
  svg.setAttribute("width", width)
  svg.setAttribute("height", height)
  const drawing = element("g", { transform: "translate(" + originX + " " + originY + ")", "data-drawing": "" }, svg)
  plot(sample, axis, scale, span, depth, drawing)
  const labels = element("g", { "data-labels": "" }, drawing)
  const { result, error: failure } = layout
  const visible = chosen ? layout.labels : full.labels
  for (const label of visible) tickText(label, side, labels)
  $("shown").textContent = visible.length + " / " + sample.names.length
  $("landmarks").textContent = visible.filter(label => label.landmark).length + " / " + sample.landmarks.length
  $("angle").textContent = visible.length ? (chosen ? layout.angle : full.angle) + "°" : "—"
  const scope = layout.scope === "regular-subsets" ? "tested tick sequences" : "permitted label choices"
  $("status").textContent = chosen
    ? result ? "Best score " + result.score + " across the " + scope + "."
      : failure?.includes("requiredLabelsCannotFit") ? (layout.scope === "regular-subsets"
        ? "The required labels did not fit any tested sequence. Widen the chart, reduce the gap or release an endpoint."
        : "The required labels cannot fit. Widen the chart, reduce the gap or release an endpoint.") : failure
    : "All requested labels, before collision filtering."
  $("chosen").setAttribute("aria-pressed", chosen)
  $("authored").setAttribute("aria-pressed", !chosen)
  $("evidence").textContent = JSON.stringify({ scope: layout.scope, orientation: side, unit: "1/64 SVG pixel",
    request: layout.request, result, error: failure,
    visibleLabels: visible.map(({ value, text, index }, j) => ({
      value, text, candidateIndex: index, ...(chosen && result ? { intervalIndex: result.selected[j] } : {})
    })) }, null, 2)
  presentReview(svg, { selector: "[data-mark]", tooltip: $("tip"),
    inspect: (mark, point) => mark ? mark.showReading(point) : hideTip() })
  svg.dataset.version = ++version
}

function schedule() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    try { render() } catch (err) { $("status").textContent = err.message; throw err }
  })
}
function updateFormats() {
  const horizontalDate = $("example").value === "date" && horizontal($("orientation").value)
  const option = $("format").querySelector("option[value=context]")
  if (horizontalDate && !option) $("format").add(new Option("Show month when it changes", "context"))
  if (!horizontalDate && option) {
    if ($("format").value === "context") $("format").value = "full"
    option.remove()
  }
}
function selectExample() {
  $("orientation").value = samples[$("example").value].side
  updateFormats()
}
const initial = new URLSearchParams(location.search).get("case")
if (Object.hasOwn(samples, initial)) $("example").value = initial
selectExample()
const offline = location.protocol === "file:" || typeof __SEMIOTIC_AXIS_WASM__ === "string"
const comparison = $("comparison")
comparison.href = new URL(offline ? "./axis-labels-v3-comparison.html" : "../../target/axis-labels-v3-comparison.html", location.href)
if (offline) comparison.hidden = false
else fetch(comparison.href, { method: "HEAD" }).then(r => { comparison.hidden = !r.ok }).catch(() => {})
$("controls").addEventListener("input", e => {
  if (e.target === $("example")) selectExample()
  if (e.target === $("orientation")) updateFormats()
  if (e.target === $("format") && $("format").value === "context") $("context").value = "auto"
  schedule()
})
$("controls").addEventListener("submit", e => e.preventDefault())
$("authored").addEventListener("click", () => { chosen = false; schedule() })
$("chosen").addEventListener("click", () => { chosen = true; schedule() })
document.addEventListener("scroll", hideTip, true)
let availableWidth
new ResizeObserver(([entry]) => {
  if (entry.contentRect.width !== availableWidth) {
    availableWidth = entry.contentRect.width
    schedule()
  }
}).observe($("chart-box"))
document.fonts.addEventListener("loadingdone", schedule)
Promise.all([initAxisSolver(), document.fonts.ready]).then(([solve]) => { solver = solve; schedule() })
  .catch(err => { $("status").textContent = err.message })
