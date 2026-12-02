import { board, bodyColor, nameOf, scores } from "./board.js"

const $ = (id) => document.getElementById(id)
const el = (tag, text) => {
  const node = document.createElement(tag)
  if (text != null) node.textContent = String(text)
  return node
}
const count = (n) => (typeof n === "string" ? BigInt(n) : n)?.toLocaleString("en-US") ?? "unknown"
const priorityNames = {
  separation: "Separate bodies",
  fidelity: "Preserve targets"
}
const fields = {
  overlaps: "Overlapping disk pairs",
  penetration: "Squared overlap penalty",
  displacement: "Squared target distance"
}
const stageNames = {
  authored: "End of motion",
  local: "Single-body adjustment",
  optimized: "Optimized placement"
}
const verified = new WeakSet()
const sourceVerified = new WeakSet()
const sampleVerified = new WeakSet()
const lowerBoundVerified = new WeakSet()
const referenceImages = new WeakMap()
let tooltipAnchor = null
let cases,
  current,
  variant,
  context,
  selected = null,
  focusedId = null,
  view = "placement",
  tick = 0,
  timer,
  hovering = null,
  displayed = {}
const inputs = ["chart", "example", "priority", "comparison"].map($)
const tooltip = $("tip")

function options(select, values, selectedValue) {
  select.replaceChildren(...values.map(([value, label]) => new Option(label, value)))
  if (values.some(([value]) => value === selectedValue)) select.value = selectedValue
}

function equalPositions(a, b) {
  return a?.length === b?.length && b.every((v, i) => v.x === a[i].x && v.y === a[i].y)
}

async function digest(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value) + "\n")
  const buffer = await crypto.subtle.digest("SHA-256", bytes)
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

async function bind(c, v) {
  const p = v.proof
  if (
    !globalThis.crypto?.subtle ||
    p?.format !== "semiotic-physics-lean/1" ||
    p.status !== "lean-verified" ||
    c.chart !== v.request.chart ||
    p.chart !== v.request.chart ||
    p.priority !== v.request.priority ||
    !equalPositions(p.positions, v.result.optimized.positions) ||
    !Object.keys(fields).every((key) => p.score?.[key] === v.result.optimized.score[key]) ||
    p.scope !== (v.result.status === "exhaustive" ? "global-optimum" : "baseline-dominance") ||
    p.stages?.authored !== "authored-score" ||
    p.stages?.local !== (v.result.status === "exhaustive" ? "one-body-optimum" : "baseline-dominance") ||
    p.stages?.optimized !== p.scope ||
    ![
      "checkedTrace",
      "checkedSafety",
      "checkedAuthored",
      "checkedProgress",
      "checkedLocal",
      "checked",
      "checkedPlacementBounds"
    ].every((name) => p.theorems?.includes("PhysicsCertificate." + name)) ||
    p.primaryMinimum !== p.theorems.includes("PhysicsCertificate.checkedPrimaryMinimum") ||
    p.traceFrames !== v.result.trace.length
  )
    return
  const [a, b] = await Promise.all([digest(v.request), digest(v.result)])
  if (a !== p.requestSha256 || b !== p.resultSha256) return
  verified.add(v)
  const lower = v.lowerBoundProof
  if (
    lower?.format === "semiotic-physics-separable/1" &&
    lower.status === "lean-verified" &&
    lower.scope === "global-optimum" &&
    lower.method === "independent-nearest" &&
    lower.requestSha256 === a &&
    lower.resultSha256 === b &&
    lower.feasibleLayouts === p.feasibleLayouts &&
    lower.theorems?.includes("PhysicsCertificate.checkedSeparableOptimum") &&
    lower.priorities?.includes(v.request.priority) &&
    equalPositions(lower.positions, v.result.optimized.positions) &&
    Object.keys(fields).every((k) => lower.score?.[k] === p.score[k])
  )
    lowerBoundVerified.add(v)
  const source = v.sourceProof
  if (
    c.source &&
    source?.format === "semiotic-physics-source-lean/1" &&
    source.status === "lean-verified" &&
    source.chart === v.request.chart &&
    source.requestSha256 === a &&
    source.theorems?.includes("ChartCertificate.checkedRows") &&
    source.claims?.length
  ) {
    // Rust serializes the projection's three map keys in alphabetical order.
    const [sourceHash, projectionHash] = await Promise.all([
      digest({ ...c.source, priority: v.request.priority }),
      digest({ context: v.context, request: v.request, semantics: v.semantics })
    ])
    if (source.sourceSha256 === sourceHash && source.projectionSha256 === projectionHash)
      sourceVerified.add(v)
  }
  const sample = v.sampleProof
  if (
    sourceVerified.has(v) &&
    c.sampleParameters &&
    c.sample?.source &&
    sample?.format === "semiotic-physics-galton/1" &&
    sample.status === "lean-verified" &&
    sample.scope === "seeded-turn-replay" &&
    ["count", "seed", "pegRows", "threshold"].every((key) => sample[key] === c.sample[key]) &&
    ["checkedThreshold", "checkedTurns", "checkedValues", "checkedBounds"].every((name) =>
      sample.theorems?.includes("GaltonCertificate." + name)
    )
  ) {
    const [params, result, source] = await Promise.all([
      digest(c.sampleParameters),
      digest(c.sample),
      digest({ ...c.sample.source, priority: v.request.priority })
    ])
    if (
      sample.requestSha256 === params &&
      sample.resultSha256 === result &&
      source === v.sourceProof.sourceSha256
    )
      sampleVerified.add(v)
  }
}

function halt() {
  clearInterval(timer)
  timer = null
  $("play").textContent = tick === Number($("tick").max) ? "Replay" : "Play"
  $("play").setAttribute("aria-pressed", "false")
  $("selection").setAttribute("aria-live", "polite")
}
function setTick(value) {
  tick = value
  $("tick").value = String(value)
  $("time").textContent = value + " / " + (variant.result.trace.length - 1)
  if (value === variant.result.trace.length - 1 || !timer) halt()
  draw()
}
$("tick").addEventListener("input", () => {
  halt()
  setTick(Number($("tick").value))
})
$("play").addEventListener("click", () => {
  if (timer) {
    halt()
    return
  }
  if (tick === variant.result.trace.length - 1) setTick(0)
  if (variant.result.trace.length < 2) return
  $("play").textContent = "Pause"
  $("play").setAttribute("aria-pressed", "true")
  $("selection").setAttribute("aria-live", "off")
  timer = setInterval(() => setTick(tick + 1), 180)
})
document.addEventListener("visibilitychange", () => {
  if (document.hidden) halt()
})
window.addEventListener("pagehide", halt)

function turnsText(ball) {
  return ball.turns.map((right) => (right ? "R" : "L")).join(" ")
}
function sampleReading() {
  const { sample } = current
  $("sample-reading").hidden = !sample
  if (!sample) return
  $("sample-summary").textContent = "Peg paths · seed " + sample.seed + " · " + sample.pegRows + " rows"
  $("sample-method").textContent =
    "Each decision sends a ball left or right. The right-branch probability is " +
    sample.branchProbability * 100 +
    "%. The number of right turns determines the final bin."
  $("sample-rows").replaceChildren(
    ...sample.balls.map((ball) => {
      const row = el("tr"),
        label = el("th", ball.id),
        path = el("td")
      label.scope = "row"
      row.dataset.id = ball.id
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
      svg.setAttribute("aria-hidden", "true")
      const n = ball.turns.length
      svg.setAttribute("viewBox", [-n - 1, -1, n * 2 + 2, n + 2].join(" "))
      const line = document.createElementNS(svg.namespaceURI, "polyline")
      let x = 0
      const points = ["0,0"]
      for (const [i, right] of ball.turns.entries()) {
        x += right ? 1 : -1
        points.push(x + "," + (i + 1))
      }
      line.setAttribute("points", points.join(" "))
      svg.append(line)
      path.append(svg, turnsText(ball))
      row.append(label, path, el("td", ball.pathRights), el("td", ball.side), el("td", ball.bin + 1))
      return row
    })
  )
}
function reading(id) {
  const record = (variant.semantics ?? current.semantics)?.find((row) => row.id === id)
  if (!record) return ""
  return Object.entries(record)
    .filter(([key]) => key !== "id")
    .map(([key, value]) => {
      if (key === "bin" && current.chart === "GaltonBoardChart") return "Bin " + (value + 1)
      const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
      const printed =
        value === null ? "unmeasured" : Array.isArray(value) ? value.join(", ") || "none" : String(value)
      return words[0].toUpperCase() + words.slice(1) + " " + printed
    })
    .join(" · ")
}
function bodyText(id, pos) {
  const index = variant.request.bodies.findIndex((b) => b.id === id),
    body = variant.request.bodies[index],
    p = pos[index]
  const coincident = pos.filter((q) => q.x === p.x && q.y === p.y).length
  const ball = current.sample?.balls.find((b) => b.id === id)
  return [
    nameOf(context, body) +
      (nameOf(context, body) === id || nameOf(context, body).startsWith(id + " · ") ? "" : " · " + id),
    ...(reading(id) ? [reading(id)] : []),
    ...(ball ? ["Peg turns " + turnsText(ball)] : []),
    ...(coincident > 1 ? [coincident + " bodies share this center"] : []),
    "Center (" + p.x + ", " + p.y + ") · Radius " + body.radius,
    "Target (" + body.target.x + ", " + body.target.y + ")" + (body.fixed ? " · Fixed" : ""),
    ...(p.vx !== undefined ? ["Velocity (" + p.vx + ", " + p.vy + ")"] : [])
  ].join("\n")
}
function hideTip() {
  hovering?.removeAttribute("aria-describedby")
  hovering = null
  tooltipAnchor = null
  tooltip.hidden = true
}
function showTip(mark, side, point) {
  hideTip()
  hovering = mark
  tooltipAnchor = { side, point }
  mark.setAttribute("aria-describedby", "tip")
  tooltip.textContent = bodyText(mark.dataset.id, displayed[side])
  tooltip.hidden = false
  const box = mark.querySelector(".dot").getBoundingClientRect()
  const x = point?.x ?? box.left + box.width / 2,
    y = point?.y ?? box.top + box.height / 2
  const r = tooltip.getBoundingClientRect()
  tooltip.style.left = Math.max(6, Math.min(innerWidth - r.width - 6, x + 9)) + "px"
  tooltip.style.top =
    Math.max(6, Math.min(innerHeight - r.height - 6, y > r.height + 12 ? y - r.height - 9 : y + 12)) +
    "px"
}
function refocus(side, id) {
  const marks = Array.from($(side).querySelectorAll(".body-mark"))
  const mark = marks.find((node) => node.dataset.id === id)
  if (mark) {
    marks.forEach((node) => node.setAttribute("tabindex", node === mark ? "0" : "-1"))
    mark.focus({ preventScroll: true })
  }
}
function selectMark(side, id) {
  selected = selected === id ? null : id
  focusedId = id
  draw()
  refocus(side, id)
}
for (const side of ["before", "after"]) {
  const plot = $(side)
  const target = (event) => event.target.closest?.(".body-mark")
  plot.addEventListener("pointermove", (event) => {
    const mark = target(event)
    if (mark) showTip(mark, side, { x: event.clientX, y: event.clientY })
    else hideTip()
  })
  plot.addEventListener("pointerleave", hideTip)
  plot.addEventListener("focusin", (event) => {
    const mark = target(event)
    if (mark) {
      focusedId = mark.dataset.id
      showTip(mark, side)
    }
  })
  plot.addEventListener("focusout", hideTip)
  plot.addEventListener("click", (event) => {
    const mark = target(event)
    if (mark) {
      halt()
      selectMark(side, mark.dataset.id)
    }
  })
  plot.addEventListener("keydown", (event) => {
    const mark = target(event)
    if (!mark) return
    if (event.key === "Escape") {
      selected = null
      draw()
      refocus(side, mark.dataset.id)
      hideTip()
      return
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      halt()
      selectMark(side, mark.dataset.id)
      return
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return
    event.preventDefault()
    halt()
    const ids = variant.request.bodies.map((b) => b.id)
    const delta = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1
    const index =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? ids.length - 1
          : (ids.indexOf(mark.dataset.id) + delta + ids.length) % ids.length
    refocus(side, ids[index])
  })
}
function repositionTip() {
  if (!hovering || !tooltipAnchor) return
  const { side, point } = tooltipAnchor
  if (
    hovering.isConnected &&
    (point
      ? document.elementFromPoint(point.x, point.y)?.closest(".body-mark") === hovering
      : document.activeElement === hovering)
  ) {
    showTip(hovering, side, point)
  } else hideTip()
}
window.addEventListener("resize", repositionTip)
document.addEventListener("scroll", repositionTip, true)
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideTip()
})

function renderBoard(side, state, title, caption, status, trace) {
  displayed[side] = state
  $(side + "-title").textContent = title
  $(side + "-caption").textContent = caption
  $(side + "-status").textContent = status
  const root = board(variant.request, state, context, {
    title,
    trace,
    selection: selected,
    targets: $("targets").checked,
    candidates: $("candidates").checked && view === "placement",
    terminal: variant.result.authored.positions
  })
  for (const mark of root.querySelectorAll(".body-mark")) {
    if (focusedId) mark.setAttribute("tabindex", mark.dataset.id === focusedId ? "0" : "-1")
  }
  $(side).replaceChildren(root)
}
function reference() {
  const r = variant.reference ?? current.reference
  displayed.before = null
  $("before-title").textContent = r.label || "Released chart"
  $("before-status").textContent = "Semiotic reference"
  $("before-caption").textContent =
    r.description || "The public chart renders the source example in its native coordinate system."
  if (!referenceImages.has(r)) {
    const img = el("img")
    img.alt = r.description || current.title + " rendered by the released chart"
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(r.svg)
    referenceImages.set(r, img)
  }
  const img = referenceImages.get(r)
  if ($("before").firstChild !== img) $("before").replaceChildren(img)
}

function makeLegend() {
  const items = variant.request.bodies.map((b, i) => {
    const item = el("li"),
      button = el("button"),
      swatch = el("span")
    swatch.className = "swatch"
    swatch.style.backgroundColor = bodyColor(i)
    button.type = "button"
    button.dataset.id = b.id
    button.append(swatch, nameOf(context, b))
    item.append(button)
    return item
  })
  $("legend").replaceChildren(...items)
}
$("legend").addEventListener("click", (e) => {
  const button = e.target.closest("button")
  if (button) {
    halt()
    selected = selected === button.dataset.id ? null : button.dataset.id
    draw()
  }
})

function fillScores() {
  const { bodies } = variant.request
  const a = displayed.before ? scores(bodies, displayed.before) : null,
    b = scores(bodies, displayed.after)
  $("before-score-label").textContent = displayed.before
    ? $("before-title").textContent
    : "Released chart"
  $("after-score-label").textContent = $("after-title").textContent
  $("scores").tBodies[0].replaceChildren(
    ...Object.entries(fields).map(([key, label]) => {
      const row = el("tr")
      row.dataset.metric = key
      const head = el("th", label)
      head.scope = "row"
      row.append(head, el("td", a ? count(a[key]) : "—"), el("td", count(b[key])))
      return row
    })
  )
}

function facts() {
  const { result, request, proof } = variant,
    valid = verified.has(variant),
    exact = result.status === "exhaustive"
  const viable = count(proof?.feasibleLayouts ?? result.searchSpace)
  const p = $("assurance")
  let assurance
  p.dataset.verified = String(valid)
  p.dataset.sourceVerified = String(sourceVerified.has(variant))
  p.dataset.sampleVerified = String(sampleVerified.has(variant))
  p.dataset.lowerBoundVerified = String(lowerBoundVerified.has(variant))
  if (!valid) assurance = "This saved example has no matching verified certificate."
  else if (view === "motion")
    assurance =
      "Lean checked every integer center and velocity in the saved trace against the tick equations, including disk containment at every tick."
  else if (request.bodies.every((b) => b.fixed) && proof.feasibleLayouts === "1")
    assurance = "The chart fixes every center. Lean verified its single legal placement and its score."
  else if (lowerBoundVerified.has(variant))
    assurance =
      "Lean verified a global optimum across " +
      viable +
      " allowed placements by matching a lower bound. None of the disks overlap, and each uses a nearest allowed center to its target."
  else if (exact)
    assurance =
      "Lean verified the best score across all " +
      viable +
      " allowed placements under the selected priority. Multiple placements can tie."
  else
    assurance =
      "Lean verified the chosen placement scores at least as well as the end of motion and the single-body adjustment. The global minimum remains open."
  if (
    view === "motion" &&
    ["ChainReactionChart", "CrucibleChart", "GauntletChart", "ProcessFlowChart"].includes(request.chart)
  )
    assurance +=
      " These ticks move the disks for the projected reading. The chart’s controller history is separate."
  if (p.textContent !== assurance) p.textContent = assurance
  const ps = []
  if (view === "placement") {
    ps.push(
      request.priority === "separation"
        ? "Separate bodies minimizes overlapping disk pairs, then their squared overlap penalty, then squared distance to targets."
        : "Preserve targets minimizes squared distance to targets first, then overlapping disk pairs and their squared overlap penalty."
    )
    ps.push(
      "For each overlapping pair, the penalty is the squared sum of the radii minus the squared center distance. Tangent disks contribute zero. Distances use board units."
    )
    ps.push(
      "A body can occupy its terminal center or a supplied alternative. Use Show allowed centers to see those choices. Select one body to isolate its choices and region."
    )
    ps.push(
      "Rust examined " +
        count(result.evaluated) +
        " placements under an effective budget of " +
        count(result.effectiveBudget) +
        "."
    )
  } else {
    ps.push(
      "Each integer tick applies gravity, advances the centers, and confines each disk to its body region. The marks and trails use the saved native states."
    )
    ps.push(
      request.contacts === "exchange"
        ? "Sampled contacts exchange the approaching velocity components along the dominant axis, in input pair order."
        : "Sampled overlaps are observed while bodies move independently."
    )
    ps.push(
      "The score table measures the two currently displayed native states. Motion samples are compared with the tick equations; the placement optimum applies to the Settled placement view."
    )
  }
  ps.push(
    "The released chart uses its own simulation and coordinate system. Its image provides a visual reference. Native scores apply to the integer disk model."
  )
  if (valid && !exact && !lowerBoundVerified.has(variant) && proof.primaryMinimum) {
    const metric = request.priority === "separation" ? "overlaps" : "displacement"
    ps.push(
      "Lean also verified that " +
        fields[metric].toLowerCase() +
        " reaches its global minimum of " +
        result.optimized.score[metric] +
        ". The remaining tie-breakers retain the bounded-search guarantee."
    )
  }
  if (lowerBoundVerified.has(variant))
    ps.push(
      "The independent lower bound covers both priority orders. No legal placement can improve overlap or squared target distance."
    )
  const nodes = ps.map((text) => el("p", text))
  const sourceSummary = $("source-assurance")
  sourceSummary.hidden = !sourceVerified.has(variant)
  if (sourceVerified.has(variant)) {
    sourceSummary.textContent =
      "Checked against source records · " + variant.sourceProof.claims.join(" · ")
    if (sampleVerified.has(variant))
      sourceSummary.textContent +=
        ". Lean verified the seed-driven turns, right-turn counts and final bins of every sampled ball."
    const receipt = el("p", "Source certificate SHA-256 ")
    receipt.append(el("code", variant.sourceProof.certificateSha256))
    nodes.push(receipt)
  }
  if (sampleVerified.has(variant)) {
    const receipt = el("p", "Galton sample certificate SHA-256 ")
    receipt.append(el("code", variant.sampleProof.certificateSha256))
    nodes.push(receipt)
  }
  if (lowerBoundVerified.has(variant)) {
    const receipt = el("p", "Lower-bound certificate SHA-256 ")
    receipt.append(el("code", variant.lowerBoundProof.certificateSha256))
    nodes.push(receipt)
  }
  if (valid) {
    const receipt = el("p", "Lean " + proof.leanVersion + " · nanoda replay · Certificate SHA-256 ")
    receipt.append(el("code", proof.certificateSha256))
    nodes.push(receipt)
  }
  $("rules").replaceChildren(...nodes)
}

function table() {
  if (!$("records").open) return
  const t = $("bodies"),
    h = el("tr")
  for (const title of [
    "Body",
    "Source reading",
    "Radius",
    "Current center",
    "Velocity",
    "Target",
    "Region"
  ])
    h.append(el("th", title))
  const head = el("thead")
  head.append(h)
  const body = el("tbody")
  variant.request.bodies.forEach((b, i) => {
    const row = el("tr"),
      p = displayed.after[i],
      target = b.target,
      region = b.region
    const name = el("button", nameOf(context, b))
    name.type = "button"
    name.dataset.id = b.id
    name.setAttribute("aria-pressed", String(selected === b.id))
    const th = el("th")
    th.scope = "row"
    th.append(name)
    row.append(
      th,
      ...[
        reading(b.id) || "—",
        b.radius,
        "(" + p.x + ", " + p.y + ")",
        p.vx === undefined ? "—" : "(" + p.vx + ", " + p.vy + ")",
        "(" + target.x + ", " + target.y + ")",
        region ? [region.left, region.top, region.right, region.bottom].join(", ") : "Frame"
      ].map((value) => el("td", value))
    )
    body.append(row)
  })
  t.replaceChildren(head, body)
}
$("bodies").addEventListener("click", (event) => {
  const button = event.target.closest("button")
  if (!button) return
  halt()
  selectMark("after", button.dataset.id)
})
$("records").addEventListener("toggle", () => {
  if (variant) table()
})

function draw() {
  hideTip()
  const { request, result } = variant,
    certified = verified.has(variant),
    mode = $("comparison").value
  const stageStatus = (key) =>
    !certified
      ? ""
      : {
          optimized:
            result.status === "exhaustive" || lowerBoundVerified.has(variant)
              ? "Global minimum verified"
              : "Baseline guarantee verified",
          authored: "Trace endpoint verified",
          local:
            variant.proof.stages.local === "one-body-optimum"
              ? "One-body optimum verified"
              : "Baseline guarantee verified"
        }[key]
  if (mode === "reference") reference()
  else if (view === "motion") {
    const t = mode === "previous" ? Math.max(0, tick - 1) : 0
    renderBoard(
      "before",
      result.trace[t],
      t === 0 ? "Initial state" : "Tick " + t,
      "The saved center and velocity of each body at tick " + t + ".",
      certified ? "Trace verified" : ""
    )
  } else
    renderBoard(
      "before",
      result[mode].positions,
      mode === "local" && result.localEvaluated === 1 ? "Terminal baseline only" : stageNames[mode],
      mode === "local"
        ? result.localEvaluated === 1
          ? "The search used its terminal baseline without evaluating a separate single-body move."
          : "The best examined position set using at most one body change from the trace endpoint."
        : "Each body occupies its center at the last simulated tick.",
      stageStatus(mode)
    )
  if (view === "motion") {
    const state = result.trace[tick]
    let contacts = 0
    for (const [i, p] of state.entries())
      for (let j = 0; j < i; j++) {
        const q = state[j]
        if (
          (q.x - p.x) ** 2 + (q.y - p.y) ** 2 <=
          (request.bodies[i].radius + request.bodies[j].radius) ** 2
        )
          contacts++
      }
    const moving = state.filter((p) => p.vx !== 0 || p.vy !== 0).length
    $("motion-reading").textContent =
      moving +
      " moving · " +
      contacts +
      " disk contact" +
      (contacts === 1 ? "" : "s") +
      " at this tick · Gravity (" +
      request.gravity.x +
      ", " +
      request.gravity.y +
      ")"
    renderBoard(
      "after",
      result.trace[tick],
      "Tick " + tick,
      result.trace.length === 1
        ? "This example supplies the initial state at tick zero."
        : result.trace.every((frame) => equalPositions(frame, result.trace[0]))
          ? "All disks keep the same centers throughout this trace."
          : "Trails show up to eight recent steps. Select a body to read its velocity.",
      certified ? "Trace verified" : "",
      result.trace.slice(Math.max(0, tick - 8), tick + 1)
    )
  } else {
    renderBoard(
      "after",
      result.optimized.positions,
      stageNames.optimized,
      "Placement choices preserve each body’s identity, radius and allowable region.",
      stageStatus("optimized")
    )
  }
  for (const button of $("legend").querySelectorAll("button"))
    button.setAttribute("aria-pressed", String(selected === button.dataset.id))
  fillScores()
  facts()
  table()
  const b = request.bodies.find((body) => body.id === selected)
  $("selection").textContent = b
    ? "Selected · " + bodyText(selected, displayed.after).replaceAll("\n", " · ")
    : ""
}
function chooseView(newView, preferred) {
  halt()
  view = newView
  for (const v of ["placement", "motion"]) $(v).setAttribute("aria-pressed", String(v === view))
  $("transport").hidden = view !== "motion"
  $("candidates").parentElement.hidden = view !== "placement"
  const choices =
    view === "placement"
      ? [
          ["authored", stageNames.authored],
          ["local", variant.result.localEvaluated === 1 ? "Terminal baseline only" : stageNames.local]
        ]
      : [
          ["initial", "Initial state"],
          ["previous", "Previous tick"]
        ]
  if ((variant.reference ?? current.reference)?.svg) choices.push(["reference", "Released chart"])
  options($("comparison"), choices, preferred)
  draw()
}
function chooseVariant() {
  const mode = $("comparison").value
  halt()
  variant = current.variants.find((v) => v.request.priority === $("priority").value)
  context = variant.context ?? current.context ?? {}
  makeLegend()
  if (!variant.request.bodies.some((body) => body.id === selected)) selected = null
  if (!variant.request.bodies.some((body) => body.id === focusedId)) focusedId = null
  const max = variant.result.trace.length - 1
  tick = Math.min(tick, max)
  $("tick").max = max
  $("tick").value = tick
  $("play").disabled = max === 0
  $("tick").disabled = max === 0
  $("time").textContent = tick + " / " + max
  chooseView(view, mode)
}
function chooseExample() {
  selected = null
  focusedId = null
  tick = 0
  current = cases.find((c) => c.id === $("example").value)
  $("case-title").textContent = current.title
  $("case-description").textContent = current.description
  sampleReading()
  options(
    $("priority"),
    current.variants.map((v) => [v.request.priority, priorityNames[v.request.priority]]),
    $("priority").value
  )
  chooseVariant()
}
function chooseChart() {
  const subset = cases.filter((c) => c.chart === $("chart").value)
  options(
    $("example"),
    subset.map((c) => [c.id, c.title])
  )
  $("example").parentElement.hidden = subset.length === 1
  chooseExample()
}
for (const [field, fn] of inputs.map((select, i) => [
  select,
  [chooseChart, chooseExample, chooseVariant, draw][i]
]))
  field.addEventListener("change", fn)
for (const v of ["placement", "motion"]) $(v).addEventListener("click", () => chooseView(v))
for (const key of ["targets", "candidates"]) $(key).addEventListener("change", draw)
$("controls").addEventListener("submit", (e) => e.preventDefault())

try {
  const embed = $("embedded-gallery")
  let gallery
  if (embed) gallery = JSON.parse(embed.textContent)
  else {
    const location = new URL(window.location.href)
    const response = await fetch(
      new URL(location.searchParams.get("gallery") ?? "./verified.gallery.json", location)
    )
    if (!response.ok) throw Error("Example data returned HTTP " + response.status)
    gallery = await response.json()
  }
  cases = gallery.cases
  await Promise.all(cases.flatMap((c) => c.variants.map((v) => bind(c, v))))
  options(
    $("chart"),
    [...new Set(cases.map((c) => c.chart))].map((chart) => [
      chart,
      chart.replace(/Chart$/, "").replace(/([a-z])([A-Z])/g, "$1 $2")
    ])
  )
  const initial = new URL(window.location.href).searchParams
  const chosen = cases.find((c) => c.id === initial.get("example")) ?? cases[0]
  $("chart").value = chosen.chart
  chooseChart()
  if (chosen.id !== current.id) {
    $("example").value = chosen.id
    chooseExample()
  }
  if (current.variants.some((v) => v.request.priority === initial.get("priority"))) {
    $("priority").value = initial.get("priority")
    chooseVariant()
  }
  if (initial.get("view") === "motion") chooseView("motion")
  if ([...$("comparison").options].some((o) => o.value === initial.get("comparison"))) {
    $("comparison").value = initial.get("comparison")
    draw()
  }
  $("review").hidden = false
  $("loading").hidden = true
} catch (error) {
  $("loading").textContent = "Could not load the PhysicsFrame review. " + error.message
}
