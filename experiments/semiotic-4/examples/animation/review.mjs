import {
  loadScatterRuntime,
  mountScatter
} from "../../packages/browser/dist/index.js"
import {
  createNetworkChart,
  paintAnimationOverlay
} from "../../packages/layout-feed/index.mjs"
import {
  presentReview,
  referenceLink,
  clearReview,
  reviewRenderer
} from "../review-canvas.mjs"
import { buildDrawing } from "../network-author/drawing.js"
import {
  channels,
  initialSpec,
  vesselRows,
  vesselOptions,
  reading,
  harbor,
  consignment,
  maxUpdates
} from "./data.mjs"

const $ = (id) => document.getElementById(id)
const sourceFiles = {
  motion: "../../packages/host-core/dist/semiotic_motion.wasm",
  network: "../../packages/layout-feed/dist/network-author.wasm",
  scatter: "../../packages/browser/dist/semiotic_scatter_wasm.wasm"
}
const modules = new Map()
function moduleFor(key) {
  if (!modules.has(key)) {
    const embedded = $("wasm-" + key)
    const task = embedded
      ? WebAssembly.compile(
          Uint8Array.from(atob(embedded.textContent), (c) => c.charCodeAt(0))
        )
      : fetch(new URL(sourceFiles[key], import.meta.url))
          .then((response) => {
            if (!response.ok) throw Error("Could not load " + key + " engine")
            return response.arrayBuffer()
          })
          .then((bytes) => WebAssembly.compile(bytes))
    modules.set(
      key,
      task.catch((error) => {
        modules.delete(key)
        throw error
      })
    )
  }
  return modules.get(key)
}

let view = "vessels"
let config = structuredClone(initialSpec)
let rows = vesselRows()
let graph = harbor()
let sequence = 0
let displayed = 0
let current
let presentationPaused = false
let liveTimer = null
let generation = 0
let busy = false
let bursting = false
const inputs = new Map()
const status = $("status")
referenceLink(document.querySelector("header") ?? $("views"))
const tip = document.createElement("div")
tip.id = "tip"
tip.hidden = true
tip.setAttribute("role", "tooltip")
document.body.append(tip)
const changes = document.createElement("p")
changes.id = "change-status"
status.after(changes)

function hideTip() {
  document
    .querySelector('[aria-describedby="tip"]')
    ?.removeAttribute("aria-describedby")
  tip.hidden = true
}
function showTip(mark, x, y) {
  hideTip()
  if (!mark) return
  tip.textContent = mark.dataset.info
  tip.hidden = false
  mark.setAttribute("aria-describedby", tip.id)
  const box = mark.getBoundingClientRect()
  tip.style.left =
    Math.max(
      3,
      Math.min(
        innerWidth - tip.offsetWidth - 3,
        (x ?? box.x + box.width / 2) + 8
      )
    ) + "px"
  tip.style.top =
    Math.max(
      3,
      Math.min(
        innerHeight - tip.offsetHeight - 3,
        (y ?? box.y + box.height / 2) + 8
      )
    ) + "px"
}
$("plot").addEventListener("pointermove", (e) => {
  if (view === "routes" && !e.target.closest("[data-review-canvas]"))
    showTip(e.target.closest(".mark"), e.clientX, e.clientY)
})
$("plot").addEventListener("focusin", (e) => {
  if (view === "routes" && !e.target.closest("[data-review-canvas]"))
    showTip(e.target.closest(".mark"))
})
$("plot").addEventListener("focusout", hideTip)
$("plot").addEventListener("pointerleave", hideTip)
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hideTip()
})
window.addEventListener("resize", hideTip)
window.addEventListener("scroll", hideTip, { passive: true, capture: true })

function showObservationKey() {
  const key = $("observation-key")
  const states = config?.dataState
  const groups = { pending: [], projected: [] }
  if (current && states) {
    if (!presentationPaused || !current.keyRows)
      current.keyRows =
        view === "routes"
          ? graph.nodes.map((node) => [
              "node:" + node.id,
              node.label ?? node.id
            ])
          : rows.map((row) => [row.id, row.id])
    for (const [id, label] of current.keyRows) {
      if (Object.hasOwn(groups, states[id])) groups[states[id]].push(label)
    }
  }
  const parts = []
  if (groups.pending.length)
    parts.push("Awaiting confirmation · " + groups.pending.join(", "))
  if (groups.projected.length)
    parts.push("Forecast · " + groups.projected.join(", "))
  key.hidden = !parts.length
  key.textContent = parts.join(". ")
}

function writeStatus() {
  const message = presentationPaused
    ? "View paused at update " + displayed + ". Received " + sequence + "."
    : sequence === 0
      ? "Showing the initial dataset."
      : "Showing update " + displayed + " of " + maxUpdates + "."
  if (status.textContent !== message) status.textContent = message
  status.dataset.received = String(sequence)
  status.dataset.displayed = String(displayed)
  status.dataset.ready = String(!!current && !busy)
  showObservationKey()
  $("pause").setAttribute("aria-pressed", String(presentationPaused))
  $("pause").textContent = presentationPaused ? "Resume view" : "Pause view"
  $("live").setAttribute("aria-pressed", String(liveTimer !== null))
  $("live").textContent = liveTimer === null ? "Run feed" : "Stop feed"
  for (const id of ["step", "burst", "live"])
    $(id).disabled = busy || bursting || sequence >= maxUpdates
  $("pause").disabled = busy || !current?.chart.animation
  for (const id of ["reset", "apply", "preference"]) $(id).disabled = busy
  $("highlight-mode").disabled = busy || !config?.highlight
  for (const input of inputs.values()) input.disabled = busy
  for (const button of $("views").children) button.disabled = busy
}

function drawOverlay(active, sampled) {
  if (!sampled || !active.surface) return
  if (active.canvas) {
    active.sampled = sampled
    active.moving = new Map(sampled.marks.map((mark) => [mark.id, mark]))
    active.canvas.paint()
  } else {
    const modified = new Set()
    for (const mark of sampled.marks) {
      const binding = active.bindings.get(mark.id)
      if (!binding) continue
      binding.group.style.opacity = String(mark.opacity)
      if (binding.rect)
        for (const attr of ["x", "y", "width", "height"]) {
          const value = String(mark[attr])
          if (binding.rect.getAttribute(attr) !== value)
            binding.rect.setAttribute(attr, value)
        }
      modified.add(mark.id)
    }
    for (const id of active.modified) {
      if (modified.has(id)) continue
      const binding = active.bindings.get(id)
      binding.group.style.opacity = ""
      if (binding.rect)
        for (const attr of ["x", "y", "width", "height"])
          binding.rect.setAttribute(attr, binding.original[attr])
    }
    active.modified = modified
    paintAnimationOverlay(active.surface, sampled, config)
  }
  active.surface.style.opacity = String(sampled.opacity)
  const { added, updated, removed } = sampled.changes
  const summary =
    "Feed " +
    sampled.status +
    ". Added " +
    added +
    " · Updated " +
    updated +
    " · Removed " +
    removed +
    "."
  if (changes.textContent !== summary) changes.textContent = summary
  changes.dataset.sourceStatus = sampled.status
}

function drawNetwork(active) {
  const report = active.chart.snapshot()
  const choice = report.candidates[report.ranking.selected]
  const selected = active.canvas?.focusedMark ?? document.activeElement?.closest(".mark")
  const next = buildDrawing(
    choice.scene,
    graph,
    choice.routing,
    "Freight routes"
  ).root
  active.bindings = new Map()
  const ids = new Map()
  active.modified = new Set()
  for (const mark of next.querySelectorAll(".mark")) {
    mark.setAttribute("role", "img")
    mark.removeAttribute("aria-pressed")
    const id =
      mark.dataset.type === "node"
        ? "node:" + mark.dataset.id
        : "edge:" +
          JSON.stringify([mark.dataset.id, mark.dataset.part ?? "", ""])
    const rect = mark.querySelector("rect.node-shape")
    const original =
      rect &&
      Object.fromEntries(
        ["x", "y", "width", "height"].map((attr) => [
          attr,
          rect.getAttribute(attr)
        ])
      )
    ids.set(mark, id)
    active.bindings.set(id, { group: mark, rect, original })
    const state = config?.dataState?.[id]
    if (state === "pending" || state === "projected") {
      const meaning = state === "pending" ? "Awaiting confirmation" : "Forecast"
      mark.dataset.info += "\n" + meaning
      mark.setAttribute(
        "aria-label",
        mark.getAttribute("aria-label") + ". " + meaning
      )
    }
  }
  hideTip()
  active.surface = next
  active.container.replaceChildren(next)
  active.canvas = presentReview(next, {
    selector: ".mark",
    tooltip: tip,
    inspect: (mark, p) => showTip(mark, p?.x, p?.y),
    sample: (mark) => active.moving?.get(ids.get(mark)),
    overlay: (ctx) => {
      if (active.sampled) paintAnimationOverlay(ctx, active.sampled, config)
    }
  })
  if (selected) {
    const equivalent = (active.canvas?.marks ?? Array.from(next.querySelectorAll(".mark"))).find(
      (mark) =>
        mark.dataset.id === selected.dataset.id &&
        mark.dataset.type === selected.dataset.type
    )
    if (equivalent && active.canvas) active.canvas.focus(equivalent)
    else equivalent?.focus({ preventScroll: true })
  }
  drawOverlay(active, active.chart.animation?.current)
}

async function createView(kind, spec, element, token) {
  const motion = await moduleFor("motion")
  if (kind === "vessels") {
    const runtime = await loadScatterRuntime(await moduleFor("scatter"))
    return {
      container: element,
      chart: mountScatter(
        element,
        runtime,
        { ...vesselOptions, data: rows },
        {
          renderer: reviewRenderer,
          autoResize: true,
          animation: spec,
          animationSource: motion
        }
      )
    }
  }
  const active = { container: element }
  active.chart = await createNetworkChart(graph, {
    source: await moduleFor("network"),
    animation: spec,
    animationSource: motion,
    onAnimation(sampled) {
      if (token !== generation) return
      drawOverlay(active, sampled)
    }
  })
  return active
}

function setConfigForm() {
  $("config").value = JSON.stringify(config, null, 2)
  $("highlight-mode").value =
    config?.highlight?.when === "attention" ? "attention" : "update"
  for (const [key, input] of inputs)
    input.checked = Boolean(
      config === true ? key === "transition" : config?.[key]
    )
}
function stopFeed() {
  clearInterval(liveTimer)
  liveTimer = null
}
async function mount(kind, spec) {
  const previousGeneration = generation
  const token = ++generation
  stopFeed()
  busy = true
  bursting = false
  writeStatus()
  let next
  const element = document.createElement("div")
  try {
    next = await createView(kind, spec, element, token)
    await next.chart.animation?.ready
    if (token !== generation) {
      next.chart.dispose()
      return
    }
    if (current) {
      clearReview(current.container)
      current.chart.dispose()
    }
    current = next
    view = kind
    config = structuredClone(spec)
    presentationPaused = false
    displayed = sequence
    hideTip()
    changes.textContent = ""
    changes.hidden = view === "vessels"
    $("plot").replaceChildren(element)
    if (view === "routes") drawNetwork(next)
    current.chart.animation?.setReducedMotion(
      $("preference").value === "reduced" ? "reduce" : "system"
    )
    $("plot-title").textContent =
      view === "vessels" ? "Vessel positions" : "Freight routes"
    $("plot-title").classList.toggle("sr-only", view === "vessels")
    $("description").textContent =
      view === "vessels"
        ? "Distance from port and speed for six vessels. Every third report introduces a new vessel."
        : "Cargo moves from the quay and dry dock to the rail depot. Each update adds a consignment."
    for (const button of $("views").children)
      button.setAttribute("aria-pressed", String(button.dataset.view === view))
    setConfigForm()
  } catch (error) {
    next?.chart.dispose()
    if (!current) status.textContent = "Chart unavailable. " + error.message
    if (token === generation && current) {
      generation = previousGeneration
      busy = false
      writeStatus()
    }
    throw error
  } finally {
    if (generation === token) {
      busy = false
      if (current) writeStatus()
    }
  }
}

function update() {
  if (busy || !current || sequence >= maxUpdates) return
  const index = sequence + 1
  if (view === "vessels") {
    const { op, row } = reading(rows, index)
    const receipt =
      op === "append"
        ? current.chart.push(row)
        : current.chart.dispatch({
            op,
            row,
            expectedRevision: current.chart.committedRevision
          })
    if ("error" in receipt) throw Error(receipt.error)
    if (op === "append") rows = rows.concat(row).slice(-vesselOptions.capacity)
    else rows = rows.map((old) => (old.id === row.id ? row : old))
  } else {
    const edge = consignment(index)
    current.chart.push({ edges: [edge] })
    graph = { ...graph, edges: [...graph.edges, edge] }
    if (!presentationPaused) drawNetwork(current)
  }
  sequence = index
  if (!presentationPaused) displayed = sequence
  if (sequence === maxUpdates) stopFeed()
  writeStatus()
}

function resetData() {
  rows = vesselRows()
  graph = harbor()
  sequence = 0
  displayed = 0
}
function report(error) {
  $("config-status").textContent =
    error instanceof Error ? error.message : String(error)
  stopFeed()
  if (current) writeStatus()
}
function bind(id, fn) {
  $(id).addEventListener("click", () =>
    Promise.resolve().then(fn).catch(report)
  )
}
for (const [key, title, description] of channels) {
  const label = document.createElement("label")
  label.className = "channel"
  const input = document.createElement("input")
  input.type = "checkbox"
  input.id = "channel-" + key
  const name = document.createElement("span")
  name.textContent = title
  const hint = document.createElement("small")
  hint.textContent = description
  name.append(hint)
  label.append(input, name)
  $("channels").append(label)
  inputs.set(key, input)
  input.addEventListener("change", async () => {
    const next = typeof config === "object" && config ? { ...config } : {}
    if (config === true) next.transition = true
    if (key === "dataState" && !input.checked) delete next[key]
    else
      next[key] = input.checked
        ? key === "texture"
          ? { when: "pending" }
          : initialSpec[key] || true
        : false
    try {
      await mount(view, next)
      $("config-status").textContent =
        "Applied to the current data. Animation history restarted."
    } catch (error) {
      setConfigForm()
      report(error)
    }
  })
}
$("highlight-mode").addEventListener("change", async () => {
  const attention = $("highlight-mode").value === "attention"
  const next = {
    ...config,
    highlight: attention
      ? { when: "attention", warningAbove: 7, criticalAbove: 12 }
      : true
  }
  try {
    await mount(view, next)
    $("config-status").textContent = attention
      ? "Attention thresholds applied. Warning at 7, critical at 12."
      : "Highlighting data updates."
  } catch (error) {
    setConfigForm()
    report(error)
  }
})
for (const btn of $("views").children)
  btn.addEventListener("click", async () => {
    if (view === btn.dataset.view) return
    resetData()
    try {
      await mount(btn.dataset.view, config)
      $("config-status").textContent = ""
    } catch (error) {
      report(error)
    }
  })
bind("step", update)
bind("burst", async () => {
  if (bursting || busy) return
  const token = generation
  stopFeed()
  bursting = true
  writeStatus()
  try {
    for (
      let n = 0;
      n < 4 && token === generation && sequence < maxUpdates;
      n++
    ) {
      update()
      if (n < 3) await new Promise((done) => setTimeout(done, 40))
    }
  } finally {
    if (token === generation) {
      bursting = false
      writeStatus()
    }
  }
})
bind("live", () => {
  if (liveTimer !== null) stopFeed()
  else
    liveTimer = setInterval(() => {
      try {
        update()
      } catch (error) {
        report(error)
      }
    }, 1200)
  writeStatus()
})
bind("pause", () => {
  if (!current?.chart.animation) return
  presentationPaused = !presentationPaused
  current.chart.animation.setPaused(presentationPaused)
  if (!presentationPaused) {
    displayed = sequence
    if (view === "routes") drawNetwork(current)
  }
  writeStatus()
})
bind("reset", async () => {
  resetData()
  await mount(view, config)
  $("config-status").textContent = ""
})
bind("apply", async () => {
  const spec = JSON.parse($("config").value)
  if (
    typeof spec !== "boolean" &&
    (!spec || typeof spec !== "object" || Array.isArray(spec))
  )
    throw Error("Supply an animation object or a boolean.")
  await mount(view, spec)
  $("config-status").textContent =
    "Applied to the current data. Animation history restarted."
})
$("preference").addEventListener("change", () =>
  current?.chart.animation?.setReducedMotion(
    $("preference").value === "reduced" ? "reduce" : "system"
  )
)
window.addEventListener(
  "pagehide",
  () => {
    stopFeed()
    if (current) {
      clearReview(current.container)
      current.chart.dispose()
    }
  },
  { once: true }
)
mount(view, config).catch(report)
