import { presentReview, referenceLink, reviewRenderer } from "../review-canvas.mjs"
import {
  mountScatter,
  loadScatterRuntime
} from "../../packages/browser/dist/index.js"
import {
  attachStaticChart,
  loadStaticRenderer
} from "../../packages/static-host/dist/index.js"
import {
  createNetworkChart,
  createPhysicsChart
} from "../../packages/layout-feed/index.mjs"
import { buildDrawing } from "../network-author/drawing.js"
import { createCountChart } from "../../packages/layout-feed/count.mjs"
import { binDrawing } from "./bin-drawing.js"
import { board } from "./board.js"
import { dataFor, config, capacity, recordLimit, metadata } from "./data.js"

const $ = (id) => document.getElementById(id)
const bytes = (value) =>
  new TextEncoder().encode(JSON.stringify(value)).byteLength
const modules = new Map()
const chartArea = $("plot")
referenceLink(document.querySelector("header"))
let family,
  chart,
  output,
  count,
  calls,
  lastPacket,
  lastArgument,
  staticRender,
  bins

async function source(family) {
  const key = ["line", "bar"].includes(family)
    ? "static"
    : ["histogram", "heatmap"].includes(family)
      ? "count"
      : family
  // A packaged copy contains the chart binaries, and the source page uses package URLs.
  const asset = $("wasm-" + key)
  if (!asset) return undefined
  if (!modules.has(key))
    modules.set(
      key,
      WebAssembly.compile(
        Uint8Array.from(atob(asset.textContent), (c) => c.charCodeAt(0))
      )
    )
  return modules.get(key)
}

function layoutDrawing(input) {
  let svg
  if (family === "network") {
    const chosen = output.candidates[output.ranking.selected]
    svg = buildDrawing(
      chosen.scene,
      input,
      chosen.routing,
      metadata[family][0]
    ).root
  } else {
    const { projection, report } = output
    svg = board(
      projection.request,
      report.optimized.positions,
      projection.context,
      { title: metadata[family][0] }
    )
    for (const mark of svg.querySelectorAll(".body-mark")) {
      mark.classList.add("mark")
      mark.dataset.info = mark.getAttribute("aria-label")
    }
  }
  for (const mark of svg.querySelectorAll(".mark")) {
    mark.setAttribute("tabindex", "0")
    mark.setAttribute("role", "img")
    mark.removeAttribute("aria-pressed")
  }
  return svg
}

let canvasView
function layoutTooltip() {
  const tip = $("layout-tip")
  let active, pointer
  function hide() {
    active?.removeAttribute("aria-describedby")
    active = null
    pointer = null
    tip.hidden = true
  }
  function read(mark, point) {
    hide()
    if (!mark) return
    active = mark
    pointer = point
    const rect = mark.getBoundingClientRect()
    const x = point?.x ?? (rect.left + rect.width / 2)
    const y = point?.y ?? (rect.top + rect.height / 2)
    tip.textContent = mark.dataset.info
    tip.hidden = false
    mark.setAttribute("aria-describedby", "layout-tip")
    tip.style.left =
      Math.max(2, Math.min(x + 8, innerWidth - tip.offsetWidth - 2)) + "px"
    tip.style.top =
      Math.max(2, Math.min(y + 8, innerHeight - tip.offsetHeight - 2)) + "px"
  }
  function show(event) {
    if (event.target.closest("[data-review-canvas]")) return
    read(event.target.closest(".mark"), event.type === "focusin" ? null : { x: event.clientX, y: event.clientY })
  }
  chartArea.addEventListener("focusin", show)
  chartArea.addEventListener("pointermove", show)
  function refresh() {
    if (!active) return
    if (canvasView) return canvasView.refresh()
    const mark = pointer
      ? document.elementFromPoint(pointer.x, pointer.y)?.closest(".mark")
      : document.activeElement
    if (mark?.matches(".mark") && chartArea.contains(mark)) read(mark, pointer)
    else hide()
  }
  chartArea.addEventListener("focusout", hide)
  chartArea.addEventListener("pointerleave", () => { if (!canvasView && pointer) hide() })
  window.addEventListener("resize", refresh)
  window.addEventListener("scroll", refresh, true)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide()
  })
  return { hide, read, tooltip: tip }
}

const { hide: hideLayoutTip, read: inspect, tooltip } = layoutTooltip()
const showDrawing = root => {
  chartArea.replaceChildren(root)
  canvasView = presentReview(root, { selector: ".mark", inspect, tooltip })
}
const isCount = () => ["histogram", "heatmap"].includes(family)
const isLayout = () => ["network", "physics"].includes(family)
const openLayout = (request, module) =>
  (family === "network" ? createNetworkChart : createPhysicsChart)(request, {
    source: module
  })
const labels = () => metadata[family]
function same(a, b) {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  )
}
async function compare(request, module) {
  if (isCount()) {
    const fresh = await createCountChart(request, { source: module })
    try {
      const { revision: initial, ...rebuilt } = fresh.snapshot()
      const { revision: current, ...live } = output
      return same(rebuilt, live)
    } finally {
      fresh.dispose()
    }
  }
  if (isLayout()) {
    const fresh = await openLayout(request, module)
    try {
      return same(output, fresh.snapshot())
    } finally {
      fresh.dispose()
    }
  }
  const { data, ...options } = request
  if (family !== "scatter")
    return same(output, staticRender({ ...options, rows: data }))
  const runtime = await loadScatterRuntime(module)
  const fresh = runtime.createOwner({
    ...options,
    commands: [{ op: "replace", expectedRevision: 0, rows: data }]
  })
  try {
    if (output.selected !== null)
      fresh.dispatch({ op: "select", id: output.selected, expectedRevision: 1 })
    const { sourceRevision, sceneRevision, ...staticScene } = fresh.scene()
    const {
      sourceRevision: source,
      sceneRevision: scene,
      ...liveScene
    } = output
    return same(liveScene, staticScene)
  } finally {
    fresh.dispose()
  }
}

async function refresh(module) {
  const fullData = dataFor(family, 0, count)
  // Scatter's complete data argument only needs the visible window.
  const data =
    family === "scatter" || isCount() ? fullData.slice(-capacity) : fullData
  const request = config(family, data)
  if (isCount()) {
    hideLayoutTip()
    if (bins) bins.update(lastPacket.changes)
    else bins = binDrawing(output, labels()[0])
    // The bin records survive updates in both views. The reference drawing
    // supplies the current count, geometry and labels to the Canvas painter.
    bins.prepare()
    showDrawing(bins.root)
  } else if (isLayout()) {
    hideLayoutTip()
    showDrawing(layoutDrawing(request))
  }
  const matches = await compare(request, module)
  const received =
    family === "scatter"
      ? output.rows.length
      : isCount()
        ? output.retained
        : count
  $("count").textContent = String(received)
  $("calls").textContent = String(calls)
  $("sent").textContent = bytes(lastArgument) + " B"
  $("full").textContent = bytes(data) + " B"
  $("status").textContent = matches
    ? "Matches a fresh static chart."
    : "The updated chart differs from the static chart."
  $("status").dataset.match = String(matches)
  $("reply").textContent =
    family === "scatter"
      ? "Scene revision " +
        output.sceneRevision +
        ". " +
        (lastPacket
          ? "Rust returned a " +
            bytes(lastPacket) +
            " B scene patch with " +
            lastPacket.rows.length +
            " literal rows" +
            (lastPacket.geometry ? " and new axis geometry." : ".")
          : "Rust returned the initial scene.")
      : isCount()
        ? (lastPacket
            ? "Count revision " +
              output.revision +
              ". Rust returned a " +
              bytes(lastPacket) +
              " B patch for " +
              lastPacket.changes.length +
              " changed bins."
            : "Rust returned the initial " +
              output.counts.length +
              " counts.") +
          " " +
          output.counted +
          " shipments counted, " +
          output.omitted +
          " omitted."
        : isLayout()
          ? "The layout engine returns a complete " +
            bytes(output) +
            " B report."
          : "The renderer returns a complete " +
            bytes(output) +
            " B SVG and scene frame."
  $("output").textContent = JSON.stringify(output, null, 2)
}
async function reset() {
  canvasView?.dispose()
  canvasView = undefined
  chart?.dispose()
  chartArea.replaceChildren()
  hideLayoutTip()
  family = $("family").value
  count = 4
  calls = 0
  lastPacket = null
  bins = null
  const data = dataFor(family, 0, count)
  const request = config(family, data)
  const module = await source(family)
  $("chart-title").textContent = labels()[0]
  $("explanation").textContent = labels()[1]
  lastArgument = data
  if (family === "scatter") {
    const runtime = await loadScatterRuntime(module)
    const measured = {
      createOwner(request) {
        const owner = runtime.createOwner(request)
        const original = owner.delta.bind(owner)
        owner.delta = (base) => {
          lastPacket = original(base)
          return lastPacket
        }
        return owner
      }
    }
    chart = mountScatter(chartArea, measured, request, { renderer: reviewRenderer })
    output = chart.snapshot()
  } else if (isCount()) {
    chart = await createCountChart(request, { source: module })
    output = chart.snapshot()
  } else if (isLayout()) {
    chart = await openLayout(request, module)
    output = chart.snapshot()
  } else {
    chart = attachStaticChart(chartArea, request, { source: module, renderer: reviewRenderer })
    await chart.ready
    staticRender = await loadStaticRenderer(module)
    output = await chart.push([])
  }
  await refresh(module)
}
async function push(size) {
  const end = Math.min(count + size, recordLimit)
  const data = dataFor(family, count, end)
  const arg = Array.isArray(data) && size === 1 ? data[0] : data
  const result = await chart.push(arg)
  if (family === "scatter") {
    if (result.error) throw Error(result.error)
    if (chart.presentationError) throw chart.presentationError
    output = chart.snapshot()
  } else if (isCount()) {
    lastPacket = result
    output = chart.snapshot()
  } else output = result
  lastArgument = arg
  count = end
  calls++
  await refresh(await source(family))
}

async function perform(action) {
  const controls = [...$("controls").elements]
  for (const el of controls) el.disabled = true
  $("status").removeAttribute("data-match")
  try {
    await action()
  } catch (error) {
    $("status").textContent = String(error)
    $("status").dataset.match = "false"
    console.error(error)
  } finally {
    for (const el of controls) el.disabled = false
    $("next").disabled = $("batch").disabled = count >= recordLimit
  }
}
$("family").onchange = $("reset").onclick = () => perform(reset)
$("next").onclick = () => perform(() => push(1))
$("batch").onclick = () => perform(() => push(4))
void perform(reset)
