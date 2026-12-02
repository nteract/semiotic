import { chart, families, graphModel, nameOf, priorities } from "./chart.js"

const $ = (id) => document.getElementById(id)
const controls = Object.fromEntries(
  ["network", "priority", "baseline", "side", "gap"].map((id) => [id, $(id)])
)
const count = (value) => Number(value).toLocaleString("en-US")
const panel = (key) => document.querySelector("#" + key + " .plot")
let cases, currentCase, variant, model, selection
let showing = null
const tooltip = $("mark-tip")

function element(tag, text) {
  const item = document.createElement(tag)
  if (text !== undefined) item.textContent = String(text)
  return item
}
function options(select, choices, preferred) {
  select.replaceChildren(...choices.map(([value, label]) => new Option(label, String(value))))
  if (choices.some(([value]) => String(value) === String(preferred))) select.value = String(preferred)
}
const unique = (list) => [...new Set(list)]
const same = (a, b) => a && b && a.type === b.type && a.id === b.id
const identity = (mark) => ({ type: mark.dataset.type, id: mark.dataset.id })
const circleSide = (entry) => entry.request.overflowSide ?? "top"
const circleGap = (entry) => entry.request.overflowGap ?? 12
const keyOf = (entry) => entry.id
const candidates = () => [...document.querySelectorAll(".network-mark")]
const boundReceipts = new WeakSet()

// Match the receipt to the exact request and Rust report replayed by the gallery builder.
async function bindReceipt(entry) {
  const proof = entry.proof
  if (proof?.status !== "lean-verified" || !globalThis.crypto?.subtle) return
  const digest = async (value) => {
    const bytes = new TextEncoder().encode(JSON.stringify(value) + "\n")
    const hash = await crypto.subtle.digest("SHA-256", bytes)
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")
  }
  const [requestHash, resultHash] = await Promise.all([digest(entry.request), digest(entry.result)])
  if (requestHash === proof.requestSha256 && resultHash === proof.resultSha256) boundReceipts.add(entry)
}

function positionTip(x, y) {
  const rect = tooltip.getBoundingClientRect()
  const padding = 7
  const left = Math.max(padding, Math.min(innerWidth - rect.width - padding, x + 11))
  const top = y - rect.height - 8 >= padding ? y - rect.height - 8 : y + 13
  tooltip.style.left = left + "px"
  tooltip.style.top = Math.max(padding, Math.min(innerHeight - rect.height - padding, top)) + "px"
}
function hideTip() {
  showing?.mark.removeAttribute("aria-describedby")
  showing = null
  tooltip.hidden = true
}
function showTip(mark, pointer) {
  if (showing?.mark !== mark) hideTip()
  showing = { mark, pointer }
  mark.setAttribute("aria-describedby", tooltip.id)
  tooltip.textContent = model.describe(mark.dataset.type, mark.dataset.id)
  tooltip.hidden = false
  if (pointer) positionTip(pointer.x, pointer.y)
  else {
    const box = mark.getBoundingClientRect()
    positionTip(box.x + box.width / 2, box.y + box.height / 2)
  }
}
function applySelection(selected) {
  selection = selected
  for (const mark of candidates()) {
    const active = Boolean(same(selection, identity(mark)))
    mark.setAttribute("aria-pressed", String(active))
    mark.dataset.dim = String(Boolean(selection && !active))
  }
  $("selection").textContent = selection
    ? "Selected · " + model.describe(selection.type, selection.id).replaceAll("\n", " · ")
    : ""
}
function activate(mark) {
  const item = identity(mark)
  applySelection(same(selection, item) ? null : item)
}
function closestMark(event) {
  return event.target instanceof Element ? event.target.closest(".network-mark") : null
}
for (const side of ["before", "after"]) {
  const plot = panel(side)
  plot.addEventListener("pointermove", (event) => {
    const mark = closestMark(event)
    if (mark) showTip(mark, { x: event.clientX, y: event.clientY })
    else hideTip()
  })
  plot.addEventListener("pointerleave", hideTip)
  plot.addEventListener("focusin", (event) => {
    const mark = closestMark(event)
    if (mark) showTip(mark)
  })
  plot.addEventListener("focusout", hideTip)
  plot.addEventListener("click", (event) => {
    const mark = closestMark(event)
    if (!mark) return
    mark.focus({ preventScroll: true })
    showTip(mark, { x: event.clientX, y: event.clientY })
    activate(mark)
  })
  plot.addEventListener("keydown", (event) => {
    const mark = closestMark(event)
    if (!mark || event.altKey || event.ctrlKey || event.metaKey) return
    const chain = [...plot.querySelectorAll(".network-mark")]
    const index = chain.indexOf(mark)
    if (event.key === "Enter" || event.key === " ") activate(mark)
    else if (event.key === "Escape") {
      applySelection(null)
      hideTip()
    } else if (event.key === "Home") chain[0].focus()
    else if (event.key === "End") chain.at(-1).focus()
    else if (event.key === "ArrowRight" || event.key === "ArrowDown")
      chain[(index + 1) % chain.length].focus()
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      chain[(index + chain.length - 1) % chain.length].focus()
    else return
    event.preventDefault()
  })
}
function refreshTip() {
  if (!showing) return
  if (!showing.pointer) {
    showTip(showing.mark)
    return
  }
  const { x, y } = showing.pointer
  const target = document.elementFromPoint(x, y)?.closest(".network-mark")
  if (target) showTip(target, { x, y })
  else hideTip()
}
window.addEventListener("resize", refreshTip)
window.addEventListener("scroll", refreshTip, true)

function dataTable(table, caption, headers, rows) {
  const head = element("thead"),
    body = element("tbody"),
    heading = element("tr")
  for (const title of headers) {
    const th = element("th", title)
    th.scope = "col"
    heading.append(th)
  }
  head.append(heading)
  for (const values of rows) {
    const row = element("tr")
    for (const value of values) row.append(element("td", value))
    body.append(row)
  }
  table.replaceChildren(element("caption", caption), head, body)
}

function updateFacts(request, before, after, baselineName) {
  $("score-before").textContent = baselineName
  $("score-after").textContent = $("after-title").textContent
  const body = $("scores").tBodies[0]
  body.replaceChildren()
  const labels = {
    crossings: request.kind === "process" ? "Modeled crossing pairs" : "Crossing pairs",
    grouping: "Group penalty",
    obstructions: "Path obstructions",
    span: "Weighted lane distance"
  }
  const ranked = request.priority === "groups" ? ["grouping", "crossings"] : ["crossings", "grouping"]
  if (request.kind === "dag") {
    if (request.priority === "clearance") ranked.unshift("obstructions")
    else ranked.push("obstructions")
  }
  ranked.push("span")
  for (const field of ranked) {
    const row = element("tr"),
      heading = element("th", labels[field])
    heading.scope = "row"
    row.dataset.metric = field
    row.append(heading, element("td", count(before.score[field])), element("td", count(after.score[field])))
    body.append(row)
  }
  const measurements = [before.geometry?.measured, after.geometry?.measured]
  $("observed").hidden = measurements.some((m) => !m)
  if (!$("observed").hidden) {
    const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 })
    const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 })
    const fields = [
      ["pixelLength", "Weighted pixel length", decimal],
      ["transitOcclusion", "Transit occlusion", decimal],
      ["verticalUtilization", "Vertical utilization", percent]
    ]
    dataTable(
      $("geometry-scores"),
      "Rendered geometry measurements",
      ["Measure", baselineName, $("after-title").textContent],
      fields.map(([key, label, format]) => [label, ...measurements.map((m) => format.format(m[key]))])
    )
  }
  const { proof, result } = variant
  const exhaustive = result.status === "exhaustive"
  const verified =
    boundReceipts.has(variant) &&
    proof.kind === request.kind &&
    proof.priority === request.priority &&
    proof.scope === (exhaustive ? "global-optimum" : "baseline-dominance") &&
    JSON.stringify(proof.order) === JSON.stringify(after.order) &&
    Object.keys(after.score).every((key) => proof.score?.[key] === after.score[key]) &&
    proof.theorems?.includes("LayoutCertificate.checked")
  const searched = count(variant.result.evaluated)
  const stages = {
    "authored-score": "Input score verified",
    "one-swap-optimum": "Best within one adjacent swap",
    "baseline-dominance": "Input-order bound verified"
  }
  $("before-status").textContent = verified ? (stages[proof.stages?.[controls.baseline.value]] ?? "") : ""
  $("after-status").textContent = verified
    ? exhaustive
      ? "Global minimum verified"
      : "Input-order bound verified"
    : ""
  $("assurance").dataset.verified = verified ? "true" : "false"
  $("assurance").textContent = verified
    ? exhaustive
      ? `Lean verified this order is optimal for the selected rule, across ${count(proof.feasibleOrders)} feasible orders.`
      : `Lean verified this order scores at least as well as the input order under the selected rule. Rust evaluated ${searched} orders in its bounded search. Global optimality is open.`
    : variant.result.status === "exhaustive"
      ? `Rust evaluated all ${searched} feasible orders. No matching Lean certificate was verified for this view.`
      : `Rust searched within a budget. The best order found has no global optimality certificate.`
  if (request.kind === "process")
    $("assurance").append(
      " The crossing score counts independent transfers whose time windows overlap and whose endpoint lane order reverses. Ribbons sharing an endpoint can still intersect."
    )
  const rules = $("proof").querySelector("div")
  const scopes = {
    process:
      "Each candidate permutes the process lanes. A crossing pair consists of transfers with four distinct endpoints, overlapping time intervals and reversed endpoint lane order.",
    circular:
      "Each candidate permutes nodes within their assigned layers. A crossing pair consists of forward edges with four distinct endpoints and reversed endpoint order between the same two layers. Return paths contribute to distance only.",
    dag: "Each candidate permutes nodes within their assigned layers. A crossing pair consists of two independent, straight centerlines that pass strictly through each other between layers. A path obstruction is an unrelated node centered on a dependency, or a pair of dependencies sharing a length of line. Shared endpoints alone count zero. Dashes make coincident dependencies individually inspectable."
  }
  const scope = scopes[request.kind]
  const groupRule =
    request.kind === "process"
      ? "The group penalty counts intervening lanes between pairs of nodes in the same group."
      : "The group penalty counts intervening ranks for same-group pairs in one layer and rank differences for same-group pairs in adjacent layers."
  const spanRule =
    request.kind === "circular"
      ? "Weighted distance includes the climb or descent to the selected overflow side in rank units. Clearance adjusts the space around return paths while preserving their flow widths."
      : "Weighted distance sums the row difference between each edge’s endpoints multiplied by its weight."
  rules.replaceChildren(
    element("p", scope),
    element(
      "p",
      `The score minimizes ${ranked.map((key) => labels[key].toLowerCase()).join(", then ")}. A later measure breaks ties in the earlier measures. ${groupRule} ${spanRule}`
    ),
    element(
      "p",
      "The guarantee covers the ordering score. Ribbon thickness, curved intersections, text placement and how a reader perceives the diagram remain matters for visual review."
    )
  )
  if (verified) {
    const stage = proof.stages?.[controls.baseline.value]
    if (stage === "authored-score")
      rules.append(element("p", "Lean also checked the input order and its reported scores."))
    if (stage === "one-swap-optimum")
      rules.append(
        element(
          "p",
          "The adjacent-swap comparison is optimal among the input order and all orders one adjacent swap away from it. Lean checked this narrower search separately."
        )
      )
    if (stage === "baseline-dominance")
      rules.append(
        element(
          "p",
          "Lean also checked that the adjacent-swap comparison scores at least as well as the input order."
        )
      )
    const theorem = element("p", "Checked theorem · ")
    theorem.append(element("code", "LayoutCertificate.checked"))
    rules.append(theorem)
  }
}

function draw() {
  hideTip()
  const { request, result } = variant
  const frame = { ...request, ...result.graph }
  model = graphModel(frame)
  const view = controls.baseline.value
  const before =
    view === "reference" ? variant.reference : { ...result[view], geometry: variant.geometry?.[view] }
  const after = { ...result.optimized, geometry: variant.geometry?.optimized }
  const baselineName = controls.baseline.selectedOptions[0].textContent
  $("before-title").textContent = baselineName
  $("after-title").textContent = result.status === "exhaustive" ? "Optimized order" : "Best order found"
  panel("before").replaceChildren(chart(frame, before, model, baselineName))
  panel("after").replaceChildren(chart(frame, after, model, $("after-title").textContent))
  $("description").textContent = currentCase.description ?? ""
  $("dag-key").hidden =
    request.kind !== "dag" ||
    !frame.edges.some((edge) => model.nodes.get(edge.target).layer - model.nodes.get(edge.source).layer > 1)
  $("legend").replaceChildren(
    ...[...model.colors].map(([name, color]) => {
      const item = element("li"),
        swatch = element("i")
      swatch.style.setProperty("--ink", color)
      item.append(swatch, document.createTextNode(name))
      return item
    })
  )
  updateFacts(request, before, after, baselineName)
  const indices = (order) => new Map(order.flatMap((layer) => layer.map((id, index) => [id, index + 1])))
  const first = indices(before.order),
    last = indices(after.order)
  dataTable(
    $("nodes"),
    "Node positions",
    ["Node", "Group", "Layer", baselineName, $("after-title").textContent],
    frame.nodes.map((n) => [
      nameOf(n),
      n.group ?? "—",
      request.kind === "process" ? "—" : n.layer,
      first.get(n.id),
      last.get(n.id)
    ])
  )
  const temporal = request.kind === "process"
  dataTable(
    $("edges"),
    request.kind === "dag" ? "Dependencies" : "Flows",
    ["Edge", "From", "To", "Value", ...(temporal ? ["Start", "End"] : [])],
    request.edges.map((e) => [
      e.id,
      nameOf(model.nodes.get(e.source)),
      nameOf(model.nodes.get(e.target)),
      e.value,
      ...(temporal ? [e.startTime, e.endTime] : [])
    ])
  )
  applySelection(selection)
}

function chooseVariant() {
  const all = currentCase.variants
  options(
    controls.priority,
    unique(all.map((v) => v.priority)).map((key) => [key, priorities[key]]),
    controls.priority.value
  )
  let filtered = all.filter((v) => v.priority === controls.priority.value)
  const circular = currentCase.kind === "circular"
  $("side-control").hidden = !circular
  $("gap-control").hidden = !circular
  if (circular) {
    const sides = unique(filtered.map(circleSide))
    options(
      controls.side,
      sides.map((side) => [side, side === "bottom" ? "Below nodes" : "Above nodes"]),
      controls.side.value
    )
    filtered = filtered.filter((v) => circleSide(v) === controls.side.value)
    const gaps = unique(filtered.map(circleGap)).sort((a, b) => a - b)
    options(
      controls.gap,
      gaps.map((gap) => [gap, gap + " units"]),
      controls.gap.value
    )
    filtered = filtered.filter((v) => circleGap(v) === Number(controls.gap.value))
  }
  variant = filtered[0]
  const stages = []
  if (variant.reference) stages.push(["reference", variant.reference.label ?? "Semiotic order"])
  stages.push(["authored", "Input order"])
  if (variant.result.local) stages.push(["local", "Adjacent-swap order"])
  options(controls.baseline, stages, controls.baseline.value)
  draw()
}
function chooseNetwork() {
  selection = null
  currentCase = cases.find((entry) => keyOf(entry) === controls.network.value)
  chooseVariant()
}
function chooseFamily(kind) {
  for (const button of $("families").children)
    button.setAttribute("aria-pressed", String(button.dataset.family === kind))
  const subset = cases.filter((entry) => entry.kind === kind)
  options(
    controls.network,
    subset.map((entry) => [keyOf(entry), entry.title]),
    controls.network.value
  )
  controls.baseline.replaceChildren()
  chooseNetwork()
}
controls.network.addEventListener("change", chooseNetwork)
for (const control of [controls.priority, controls.side, controls.gap])
  control.addEventListener("change", chooseVariant)
controls.baseline.addEventListener("change", draw)

async function loadGallery() {
  const embedded = $("embedded-gallery")
  if (embedded) return JSON.parse(embedded.textContent)
  const input = new URLSearchParams(location.search).get("gallery")
  const res = await fetch(new URL(input || "./verified.gallery.json", location.href))
  if (!res.ok) throw Error("The generated layout gallery could not be loaded (HTTP " + res.status + ").")
  return res.json()
}
try {
  const gallery = await loadGallery()
  cases = gallery.cases
  if (!Array.isArray(cases) || !cases.length) throw Error("The layout gallery is empty.")
  await Promise.all(cases.flatMap((entry) => entry.variants.map(bindReceipt)))
  $("families").replaceChildren(
    ...Object.entries(families)
      .filter(([kind]) => cases.some((entry) => entry.kind === kind))
      .map(([kind, title]) => {
        const button = element("button", title)
        button.type = "button"
        button.dataset.family = kind
        button.addEventListener("click", () => chooseFamily(kind))
        return button
      })
  )
  chooseFamily((cases.find((c) => c.kind === "process") ?? cases[0]).kind)
  $("review").hidden = false
  $("loading").hidden = true
} catch (error) {
  $("loading").textContent = error.message
}
