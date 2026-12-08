import { presentReview, referenceLink } from "../review-canvas.mjs"
import { aims } from "./aims.mjs"
import { buildDrawing } from "./drawing.js"
import { initSolver } from "./solver.mjs"

const $ = (id) => document.getElementById(id)
const el = (tag, value) => {
  const node = document.createElement(tag)
  if (value != null) node.textContent = value
  return node
}
const kinds = {
  circular: "Circular Sankey",
  process: "Process Sankey",
  sankey: "Sankey",
  dag: "Layered DAG",
  force: "Force-directed graph",
  chord: "Chord diagram",
  orbit: "Orbit diagram",
  tree: "Tree",
  cluster: "Cluster tree",
  treemap: "Treemap",
  circlepack: "Circle pack",
  partition: "Partition",
  arc: "Arc diagram",
  radial: "Circular node layout",
  dependencyMatrix: "Dependency matrix",
  matrix: "Connection matrix"
}
const names = {
  avoidCrossings: "Reduce link crossings",
  keepGroupsTogether: "Keep groups together",
  shortenLinks: "Keep links short",
  leaveRoom: "Leave clear space",
  keepOrder: "Keep the starting order",
  balanceShapes: "Balance shapes"
}
const explanations = {
  avoidCrossings:
    "Make individual connections easier to follow through the drawing.",
  keepGroupsTogether: "Put members of the same named group near one another.",
  shortenLinks: "Bring connected items closer together.",
  leaveRoom: "Give marks and paths enough room to stand apart.",
  keepOrder: "Favor the sequence you supplied in your data.",
  balanceShapes: "Favor compact compartments that are easier to compare."
}
const controls = ["side", "max-full", "min-value", "gap"]
const formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 })
const url = new URL(location.href)
let solve,
  examples = [],
  current,
  weights = {},
  measured = {},
  originalRouting = {},
  routing = {},
  result,
  selected = null,
  hot = null,
  zoom = 1,
  scheduled = 0,
  // Reader needs this chart has a setting for, in the order shown, and the
  // ones ticked. `manual` records that a weight was then set by hand.
  offered = [],
  included = new Set(),
  manual = false
let marks = [],
  chosen,
  drawn,
  lockPointer = false

function options(select, choices, value) {
  select.replaceChildren(
    ...choices.map(([id, name]) => {
      const o = el("option", name)
      o.value = id
      return o
    })
  )
  if (choices.some(([id]) => id === value)) select.value = value
}

function hideTip() {
  $("tip").hidden = true
  hot = null
  highlight()
}
function match(mark, ref) {
  return ref && mark.dataset.id === ref.id && mark.dataset.type === ref.type
}
function ref(mark) {
  return { id: mark.dataset.id, type: mark.dataset.type }
}
function highlight() {
  const active = hot ?? selected
  for (const mark of marks) {
    mark.dataset.active = String(Boolean(match(mark, active)))
    mark.dataset.dimmed = String(Boolean(active && !match(mark, active)))
    mark.setAttribute("aria-pressed", String(Boolean(match(mark, selected))))
  }
}
function tooltip(mark, x, y) {
  hot = ref(mark)
  highlight()
  const tip = $("tip")
  tip.textContent = mark.dataset.info
  tip.hidden = false
  if (x == null) {
    const b = mark.getBoundingClientRect()
    x = b.left + b.width / 2
    y = b.top + b.height / 2
  }
  tip.style.left =
    Math.max(5, Math.min(innerWidth - tip.offsetWidth - 5, x + 10)) + "px"
  tip.style.top =
    Math.max(
      5,
      y + tip.offsetHeight + 12 < innerHeight
        ? y + 10
        : y - tip.offsetHeight - 8
    ) + "px"
}
function selectMark(mark) {
  selected = match(mark, selected) ? null : ref(mark)
  selection()
}
function selection() {
  highlight()
  const mark = marks.find((m) => match(m, selected))
  $("selection").textContent = mark
    ? "Selected · " +
      mark.dataset.info
        .split("\n")
        .filter((x) => !["Outgoing end", "Incoming end"].includes(x))
        .join(" · ")
    : "Select a node or link to inspect it."
  for (const row of $("routes").tBodies[0].rows)
    row.dataset.selected = String(
      selected?.type === "edge" && row.dataset.id === selected.id
    )
}
let canvasView
const plot = $("plot")
referenceLink(document.querySelector("header") ?? plot.parentElement)
plot.addEventListener("pointermove", (event) => {
  if (event.target.closest("[data-review-canvas]")) return
  const mark = event.target.closest(".mark")
  if (mark && !lockPointer) tooltip(mark, event.clientX, event.clientY)
  else hideTip()
  lockPointer = false
})
plot.addEventListener("pointerleave", hideTip)
plot.addEventListener("focusin", (e) => {
  const m = e.target.closest(".mark")
  if (m) tooltip(m)
})
plot.addEventListener("focusout", hideTip)
plot.addEventListener("click", (e) => {
  const m = e.target.closest(".mark")
  if (m) selectMark(m)
})
plot.addEventListener("keydown", (e) => {
  const m = e.target.closest(".mark")
  if (!m) return
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault()
    selectMark(m)
    tooltip(m)
    return
  }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault()
    const partner =
      m.dataset.part && marks.find((n) => n !== m && match(n, ref(m)))
    const next =
      partner ??
      marks[
        (marks.indexOf(m) + (e.key === "ArrowRight" ? 1 : -1) + marks.length) %
          marks.length
      ]
    next?.focus()
  }
})
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    hideTip()
    selected = null
    selection()
    canvasView?.paint()
    lockPointer = true
  }
})
$("viewport").addEventListener("scroll", hideTip)
window.addEventListener("resize", hideTip)
function setZoom(n) {
  zoom = Math.max(1, Math.min(2.5, n))
  plot.style.width = 100 * zoom + "%"
  $("zoom-level").textContent = Math.round(100 * zoom) + "%"
  $("zoom-out").disabled = zoom === 1
  $("zoom-in").disabled = zoom === 2.5
  if (zoom === 1) $("viewport").scrollTo(0, 0)
  hideTip()
}
$("zoom-out").onclick = () => setZoom(zoom - 0.5)
$("zoom-in").onclick = () => setZoom(zoom + 0.5)

$("mobile-controls").onclick = () => {
  const control = $("mobile-controls")
  control.setAttribute(
    "aria-expanded",
    String(control.getAttribute("aria-expanded") !== "true")
  )
}
function desired() {
  const goals = Object.fromEntries(
    Object.entries(weights).map(([key, value]) => [
      key,
      $("mode").value === "binary" ? value > 0 : value
    ])
  )
  const req = { ...current.input, goals }
  const priorities = offered.filter((aim) => included.has(aim))
  if (priorities.length) {
    req.intent = { priorities }
    // The order chooses the weights unless one was then set by hand.
    if (!manual) delete req.goals
  }
  if (req.kind === "circular") {
    req.routing = { ...routing }
    if (
      req.routing.side !== "both" ||
      !Object.keys(req.routing.sides ?? {}).length
    )
      delete req.routing.sides
  }
  return req
}
function fail(error) {
  $("error").textContent = String(error.message ?? error)
  $("error").hidden = false
}
function redraw() {
  scheduled = 0
  try {
    const input = desired()
    result = solve(input)
    if (input.intent && !input.goals) showWeights(result.ranking.weights)
    render(input)
    $("error").hidden = true
  } catch (error) {
    fail(error)
  }
}
function schedule() {
  if (!scheduled) scheduled = requestAnimationFrame(redraw)
}
function goalControls() {
  const binary = $("mode").value === "binary"
  $("weight-help").textContent = binary
    ? "Each enabled goal carries equal importance."
    : "Each measure is scaled across the compared drawings. A weight of 50 has half the influence of 100. Zero turns the goal off."
  const list = []
  for (const [key, meaning] of Object.entries(measured)) {
    const label = el("label")
    label.className = "goal"
    const name = el("span")
    name.className = "name"
    name.append(el("span", names[key] ?? key))
    const output = el("output", weights[key] ?? 0)
    const control = el("input")
    control.id = "goal-" + key
    control.dataset.goal = key
    control.type = binary ? "checkbox" : "range"
    control.setAttribute("aria-label", names[key] ?? key)
    const hint = el("small", explanations[key] ?? meaning)
    hint.id = control.id + "-help"
    control.setAttribute("aria-describedby", hint.id)
    if (binary) {
      control.checked = weights[key] > 0
      name.append(control)
      label.append(name, hint)
    } else {
      control.min = 0
      control.max = 100
      control.step = 1
      control.value = weights[key] ?? 0
      output.htmlFor = control.id
      name.append(output)
      label.append(name, control, hint)
    }
    control.addEventListener("input", () => {
      weights[key] = binary
        ? control.checked
          ? 100
          : 0
        : control.valueAsNumber
      output.textContent = weights[key]
      // A weight set by hand stands over the order of reader needs.
      manual = included.size > 0
      priorityState()
      schedule()
    })
    list.push(label)
  }
  $("goals").replaceChildren(...list)
}
$("mode").onchange = () => {
  goalControls()
  redraw()
}
/** Show the weights the engine chose from the order of reader needs. */
function showWeights(chosen) {
  for (const key of Object.keys(weights)) {
    weights[key] = chosen[key] ?? 0
    const control = $("goal-" + key)
    if (!control) continue
    if (control.type === "checkbox") control.checked = weights[key] > 0
    else {
      control.value = weights[key]
      control.closest("label").querySelector("output").textContent = weights[key]
    }
  }
}
function priorityState() {
  $("priority-state").textContent = !included.size
    ? "Nothing ticked. The weights below are yours to set."
    : manual
      ? "A weight was set by hand, so the weights below stand. Change the list to let the order choose again."
      : "The order chooses the weights below."
}
/**
 * Offer the reader needs this chart has a setting for. The engine says which:
 * a request naming every need comes back with a setting beside the ones it
 * can trade.
 */
function priorityControls() {
  included = new Set()
  manual = false
  offered = []
  try {
    const every = { ...current.input, intent: { priorities: Object.keys(aims) } }
    delete every.goals
    offered = solve(every)
      .intent.aims.filter((entry) => entry.levers)
      .map((entry) => entry.aim)
  } catch {
    // A chart that reads no intent offers no reader needs.
  }
  $("reader-priorities").hidden = offered.length === 0
  priorityList()
  priorityState()
}
function priorityList() {
  const items = offered.map((aim, place) => {
    const [name, question] = aims[aim]
    const item = el("li")
    item.dataset.aim = aim
    const label = el("label")
    const box = el("input")
    box.type = "checkbox"
    box.checked = included.has(aim)
    box.id = "need-" + aim
    const hint = el("small", question)
    hint.id = box.id + "-help"
    box.setAttribute("aria-describedby", hint.id)
    box.addEventListener("change", () => {
      // Ticked needs stay together at the top, in the order they were
      // ticked, so the list reads as the order that is sent.
      offered.splice(place, 1)
      if (box.checked) {
        offered.splice(included.size, 0, aim)
        included.add(aim)
      } else {
        included.delete(aim)
        offered.splice(included.size, 0, aim)
      }
      manual = false
      priorityList()
      priorityState()
      $("need-" + aim).focus()
      schedule()
    })
    label.append(box, el("span", name), hint)
    const move = (text, to) => {
      const button = el("button", text)
      button.type = "button"
      button.setAttribute(
        "aria-label",
        "Move " + name + (to < place ? " earlier" : " later")
      )
      // Only the ticked needs have an order to change.
      button.disabled = !included.has(aim) || to < 0 || to >= included.size
      button.addEventListener("click", () => {
        offered.splice(to, 0, ...offered.splice(place, 1))
        manual = false
        priorityList()
        priorityState()
        $("need-" + aim)
          .closest("li")
          .querySelectorAll("button")
          [to < place ? 0 : 1].focus()
        schedule()
      })
      return button
    }
    item.append(label, move("↑", place - 1), move("↓", place + 1))
    return item
  })
  $("priorities").replaceChildren(...items)
}
const outcomes = {
  set: "Chose the settings",
  overridden: "Your weights stand",
  yielded: "Follows an earlier need",
  manual: "Yours to set",
  fixed: "Always shown",
  absent: "Not shown"
}
/** What the engine did with each reader need, beside the drawing it chose. */
function intentReport() {
  const receipt = result.intent
  $("intent-report").hidden = !receipt
  if (!receipt) return
  $("intent-note").textContent =
    "Each row is one reader need, in your order. Costs are those of the drawing shown under “Your priorities”; lower is better."
  const rows = receipt.aims.map((entry) => {
    const row = el("tr")
    row.dataset.aim = entry.aim
    row.dataset.status = entry.status
    const th = el("th", aims[entry.aim]?.[0] ?? entry.aim)
    th.scope = "row"
    const status = el("td", outcomes[entry.status] ?? entry.status)
    if (entry.reason) {
      const why = el("small", entry.reason)
      why.className = "measure-definition"
      status.append(why)
    }
    const settings = el(
      "td",
      (entry.levers ?? [])
        .map(({ setting, value }) => {
          const goal = setting.replace(/^goals\./, "")
          return (names[goal] ?? setting) + " " + value
        })
        .join("; ")
    )
    const costs = el(
      "td",
      (entry.measures ?? [])
        .map(
          ({ value, best, worst }) =>
            formatter.format(value) +
            (best === undefined
              ? ""
              : " (best " +
                formatter.format(best) +
                (worst === undefined ? "" : ", worst " + formatter.format(worst)) +
                ")")
        )
        .join("; ")
    )
    if (entry.outcome) costs.dataset.outcome = entry.outcome
    row.append(th, status, settings, costs)
    return row
  })
  $("aims").tBodies[0].replaceChildren(...rows)
}
function routeControls() {
  const active = current.input.kind === "circular"
  $("return-controls").hidden = !active
  $("return-status").hidden = !active
  if (!active) return
  $("side").value = routing.side
  $("max-full").value = routing.maxFullLinks
  $("min-value").value = routing.minValue
  $("gap").value = routing.gap
}
for (const [index, id] of controls.entries()) {
  const input = $(id),
    key = ["side", "maxFullLinks", "minValue", "gap"][index]
  input.addEventListener("change", () => {
    if (input.type === "number" && (!input.value || !input.checkValidity())) {
      input.reportValidity()
      input.value = routing[key]
      return
    }
    routing[key] = id === "side" ? input.value : input.valueAsNumber
    redraw()
  })
}
function returnTable(route) {
  const body = $("routes").tBodies[0]
  body.replaceChildren()
  if (!route) return
  $("counts").textContent =
    route.counts.full +
    " full · " +
    route.counts.faded +
    " paired fades · " +
    route.tracks.top.length +
    " tracks above · " +
    route.tracks.bottom.length +
    " below."
  const bounds = []
  for (const [side, w] of Object.entries(route.witnesses ?? {})) {
    if (!w.ids.length) continue
    const location = side === "top" ? "above" : "below"
    bounds.push(
      "Column " +
        (w.column + 1) +
        " needs " +
        w.ids.length +
        " " +
        (w.ids.length === 1 ? "track" : "tracks") +
        " " +
        location +
        " for " +
        w.ids.join(", ") +
        "."
    )
  }
  $("witness").textContent = bounds.join(" ")
  for (const r of route.returns) {
    const row = el("tr")
    row.dataset.id = r.id
    const th = el("th")
    th.scope = "row"
    const button = el("button", r.id + " · " + r.source + " → " + r.target)
    button.type = "button"
    button.onclick = () => {
      const m = marks.find(
        (m) => m.dataset.type === "edge" && m.dataset.id === r.id
      )
      if (m) {
        selectMark(m)
        if (canvasView) canvasView.focus(m)
        else m.focus()
      }
    }
    th.append(button)
    row.append(
      th,
      el("td", formatter.format(r.value)),
      el(
        "td",
        (r.mode === "full" ? "Full" : "Paired fade") +
          " · " +
          (r.side === "top" ? "above" : "below") +
          (r.fadeReason === "belowMinimumValue"
            ? " · below minimum value"
            : r.fadeReason === "fullLinkLimit"
              ? " · over full-link limit"
              : "")
      )
    )
    const cell = el("td"),
      select = el("select")
    select.setAttribute("aria-label", "Side preference for " + r.id)
    options(
      select,
      [
        ["auto", "Automatic"],
        ["top", "Above"],
        ["bottom", "Below"]
      ],
      routing.sides?.[r.id] ?? "auto"
    )
    select.disabled = routing.side !== "both"
    select.onchange = () => {
      routing.sides ??= {}
      if (select.value === "auto") delete routing.sides[r.id]
      else routing.sides[r.id] = select.value
      redraw()
      Array.from(body.rows)
        .find((row) => row.dataset.id === r.id)
        ?.querySelector("select")
        ?.focus()
    }
    cell.append(select)
    row.append(cell)
    body.append(row)
  }
}
function render(input) {
  chosen = result.candidates[result.ranking.selected]
  const first = result.candidates[0]
  drawn = $("view").value === "authored" ? first : chosen
  const { root, groups } = buildDrawing(
    drawn.scene,
    input,
    drawn.routing,
    current.title
  )
  plot.replaceChildren(root)
  marks = [...root.querySelectorAll(".mark")]
  canvasView = presentReview(root, {
    selector: ".mark", tooltip: $("tip"),
    inspect: (mark, p) => mark ? tooltip(mark, p.x, p.y) : hideTip(),
    activate: selectMark,
    selected: mark => !(hot ?? selected) || match(mark, hot ?? selected),
    nextMark: mark => mark?.dataset.part && marks.find(other => other !== mark && match(other, ref(mark))) || undefined
  })
  if (selected && !marks.some((m) => match(m, selected))) selected = null
  hot = null
  $("tip").hidden = true
  const legend = $("legend")
  legend.replaceChildren()
  for (const [group, color] of groups) {
    const li = el("li"),
      dot = el("span")
    dot.className = "swatch"
    dot.style.backgroundColor = color
    li.append(dot, group)
    legend.append(li)
  }
  const rows = []
  for (const [key, meaning] of Object.entries(result.measures)) {
    const start = first.metrics[key],
      end = chosen.metrics[key]
    const row = el("tr")
    row.dataset.goal = key
    row.dataset.change =
      end < start ? "better" : end > start ? "worse" : "equal"
    const th = el("th", names[key] ?? key)
    th.scope = "row"
    const definition = el("small", meaning)
    definition.className = "measure-definition"
    th.append(definition)
    row.append(
      th,
      el("td", formatter.format(start)),
      el("td", formatter.format(end))
    )
    rows.push(row)
  }
  $("measures").tBodies[0].replaceChildren(...rows)
  const range = result.ranking
  const compared = result.comparison?.count ?? result.candidates.length
  $("scope").textContent =
    (result.scope === "supplied-measurements"
      ? "Rust ranks the drawings and measures supplied by the atlas adapter. "
      : "") +
    (result.comparison?.exhaustive ? "Every legal order checked. " : "") +
    formatter.format(compared) +
    " layouts compared. Each goal uses a common 0–100 importance scale. Lower costs below are better."
  $("json").textContent = JSON.stringify(
    input.kind === "circular"
      ? { intent: input.intent, goals: input.goals, routing: input.routing }
      : { intent: input.intent, goals: input.goals },
    null,
    2
  )
  intentReport()
  returnTable(drawn.routing)
  selection()
  $("app").dataset.example = current.id
  $("app").dataset.selected = String(range.selected)
}
$("view").onchange = () => render(desired())
function chooseExample() {
  current = examples.find((e) => e.id === $("example").value)
  const defaults = solve(current.input)
  measured = defaults.measures
  weights = Object.fromEntries(
    Object.keys(measured).map((key) => [
      key,
      defaults.ranking.weights[key] ?? 0
    ])
  )
  const source = current.input.routing ?? {}
  const nodeLayers = new Map(
    (current.input.nodes ?? []).map((n) => [n.id, n.layer])
  )
  const nreturns = (current.input.edges ?? []).filter(
    (e) => nodeLayers.get(e.source) >= nodeLayers.get(e.target)
  ).length
  originalRouting = {
    ...source,
    side: source.side ?? "both",
    maxFullLinks: source.maxFullLinks ?? nreturns,
    minValue: source.minValue ?? 0,
    gap: source.gap ?? 12,
    sides: { ...source.sides }
  }
  routing = { ...originalRouting, sides: { ...originalRouting.sides } }
  selected = null
  hot = null
  setZoom(1)
  $("view").value = "selected"
  $("title").textContent = current.title
  $("description").textContent = current.description
  goalControls()
  priorityControls()
  routeControls()
  redraw()
  url.searchParams.set("example", current.id)
  try {
    history.replaceState(null, "", url)
  } catch {
    /* file viewers can block history updates */
  }
}
function chooseChart(initial) {
  const cases = examples.filter((c) => c.input.kind === $("chart").value)
  options(
    $("example"),
    cases.map((c) => [c.id, c.title]),
    initial
  )
  $("example").disabled = cases.length === 1
  chooseExample()
}
$("chart").onchange = () => chooseChart()
$("example").onchange = chooseExample
$("reset").onclick = () => {
  if (scheduled) cancelAnimationFrame(scheduled)
  scheduled = 0
  chooseExample()
}
async function start() {
  const embedded = $("embedded-wasm")
  const wasm = embedded
    ? Uint8Array.from(atob(embedded.textContent.trim()), (c) => c.charCodeAt(0))
    : undefined
  const engine = initSolver(wasm)
  const data = $("embedded-examples")
  const read = async (name) => {
    const response = await fetch(
      new URL("../../fixtures/network-author/" + name + ".json", location.href)
    )
    if (!response.ok) throw Error("Cannot load the " + name + " examples")
    return response.json()
  }
  const dataReady = data
    ? JSON.parse(data.textContent)
    : await Promise.all([
        read("flows"),
        read("families"),
        read("dependency-matrix")
      ]).then((tables) => tables.flat())
  solve = await engine
  examples = dataReady
  const initial =
    examples.find((e) => e.id === url.searchParams.get("example")) ??
    examples.find((e) => e.input.kind === "circular") ??
    examples[0]
  const available = Object.keys(kinds).filter((kind) =>
    examples.some((c) => c.input.kind === kind)
  )
  options(
    $("chart"),
    available.map((k) => [k, kinds[k]]),
    initial.input.kind
  )
  chooseChart(initial.id)
  $("loading").hidden = true
  $("app").hidden = false
}
start().catch((error) => {
  $("loading").hidden = true
  fail(error)
})
