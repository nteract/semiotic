import { initSolver } from "../network-author/solver.mjs"
import { buildDrawing } from "../network-author/drawing.js"
import { inspectPlot } from "../network-author/inspect-plot.js"

const $ = (id) => document.getElementById(id)
const { plot, hide, applyZoom } = inspectPlot()
const labels = {
  avoidCrossings: "Crossing pairs",
  protectHeavyLinks: "Flow involved in crossings",
  keepOrder: "Changes to authored order",
  shortenLinks: "Weighted steps from the diagonal",
  keepGroupsTogether: "Group separation",
  crossings: "Proper crossings",
  crossingFlow: "Smaller flow at each crossing",
  reversedPairs: "Reversed node pairs",
  worstAspect: "Worst rectangle aspect ratio",
  stripCount: "Strips",
  height: "Shelf packing height",
  shelves: "Shelves",
  scaleTicks: "Expansion in thousandths",
  peakTracks: "Peak tracks on one side",
  access: "Flow-weighted access distance",
  groupChanges: "Leaf group changes",
  reversedSiblings: "Reversed sibling pairs"
}
const workLabels = {
  augmentations: "flow augmentations",
  flowSolves: "network flow solves",
  subsetStates: "subset states",
  subsetTransitions: "subset choices",
  segmentOrders: "additional complete orders",
  columnTransitions: "column transitions",
  prefixEvaluations: "prefix evaluations",
  stripEvaluations: "strip evaluations",
  uniformStripCounts: "balanced strip counts",
  candidateLayouts: "center layouts",
  pairChecks: "disk pairs checked",
  borderChecks: "border checks",
  quartets: "endpoint quartets",
  thresholds: "weight levels",
  joins: "block combinations",
  retainedStates: "retained states"
}
const methods = {
  "interval-circulation":
    "Return sides were assigned together under the track cap.",
  "balanced-interval-sweep":
    "Interval congestion fixes the minimum peak track count.",
  "column-dp":
    "The solver combined neighboring column orders and reused each best prefix.",
  "preference-subsets":
    "Each independently movable column was solved from its pairwise preferences.",
  "segment-enumeration":
    "The solver evaluated complete orders using the drawn segments.",
  "quartet-search":
    "The solver used unavoidable alternations on four endpoints to bound the remaining orders.",
  "quartet-floor":
    "The drawing reaches the sum of the unavoidable four-endpoint costs.",
  "boundary-group-dp":
    "Subtrees with the same groups at both ends share a cheapest continuation.",
  "balanced-uniform-strips":
    "Equal values permit balanced strips; the solver compares the possible strip counts.",
  "ordered-strip-dp":
    "The solver compared every contiguous final strip and reused the optimum for the preceding cells.",
  "uniform-disk-clearance":
    "Within each allowed center layout, a disk pair or border sets the exact minimum expansion. The report selects the cheapest layout.",
  "equal-diameters":
    "Equal disk envelopes give an exact capacity for each shelf.",
  "single-shelf":
    "All disks fit on one shelf, attaining the tallest disk’s height.",
  "shelf-dp":
    "Every feasible last shelf competes with the best packing of all earlier disks.",
  "matrix-thresholds":
    "Nested weight levels place a lower bound on the total distance from the diagonal.",
  "matrix-subset":
    "Each prefix of rows cuts a set of weighted relationships. The subset table reuses that cost.",
  "group-count-bound":
    "Visiting each leaf group gives a lower bound on the number of group changes."
}
const nice = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("-", " ")
function fmt(x) {
  if (typeof x === "number")
    return x.toLocaleString("en-US", { maximumFractionDigits: 4 })
  if (x && typeof x === "object") {
    const num = x.numerator ?? x.num,
      den = x.denominator ?? x.den
    if (den != null) return fmt(num / den) + " (" + num + "/" + den + ")"
  }
  return x == null ? "—" : String(x)
}
async function loadExamples() {
  const embedded = $("embedded-examples")
  if (embedded) return JSON.parse(embedded.textContent)
  const records = await (await fetch("./cases.json")).json()
  return Promise.all(
    records.map(async (item) => ({
      ...item,
      input: await (
        await fetch("../../fixtures/network/" + item.file + ".json")
      ).json()
    }))
  )
}
async function start() {
  const bytes = $("embedded-wasm")
  const [solve, cases] = await Promise.all([
    initSolver(
      bytes &&
        Uint8Array.from(atob(bytes.textContent.trim()), (c) => c.charCodeAt(0))
    ),
    loadExamples()
  ])
  for (const c of cases) $("case").add(new Option(c.title, c.id))
  let example, input, result
  function render() {
    hide()
    const field = $("drawing").value
    const routing = field === "scene" ? result.routing : result.authoredRouting
    const scene = result[field] ?? result.authoredScene
    if (!scene) {
      plot.replaceChildren()
      return
    }
    plot.replaceChildren(
      buildDrawing(
        scene,
        { ...input, kind: example.kind.replace(/-optimal$/, "") },
        routing,
        $("drawing").selectedOptions[0].textContent
      ).root
    )
    applyZoom()
  }
  function update() {
    if (
      [...$("settings").querySelectorAll("input")].some(
        (el) => !el.checkValidity()
      )
    )
      return
    try {
      result = solve(input)
      $("status").textContent =
        result.feasible === false
          ? "Fixed centers cannot separate these marks"
          : result.optimal
            ? "Optimum reached"
            : "Bound remains open"
      const disks = ["force", "orbit"].includes(example.id)
      const display = (v) => (disks && v != null ? fmt(v / 1000) + "×" : fmt(v))
      $("score-label").textContent = disks
        ? "Required expansion"
        : example.id === "treemap"
          ? "Worst aspect ratio"
          : example.id === "circlepack"
            ? "Shelf height"
            : example.id === "circular"
              ? "Access cost"
              : "Chosen score"
      $("upper").textContent = display(result.upperBound)
      $("lower").textContent = display(result.lowerBound)
      $("gap").textContent = display(result.gap)
      $("method").textContent =
        (methods[result.method] ?? "Method · " + nice(result.method)) +
        (result.minimumPeak != null
          ? " Minimum peak " +
            result.minimumPeak +
            ", allowed peak " +
            result.trackCap +
            "."
          : "")
      const witness = result.candidates?.[result.selected]?.witness
      if (witness?.kind === "pair")
        $("method").textContent +=
          " The limiting pair is " + witness.nodes.join(" and ") + "."
      if (witness?.kind === "border")
        $("method").textContent +=
          " The limiting mark is " +
          witness.node +
          " at the " +
          witness.side +
          " border."
      if (result.axis)
        $("method").textContent += " The chosen strips are " + result.axis + "."
      if (disks)
        $("method").textContent +=
          " The authored view shows the original size. The table compares the expansion each center configuration requires."
      const pairs = Object.entries(result.metrics)
      $("metrics").replaceChildren(
        ...pairs.map(([key, value]) => {
          const row = document.createElement("tr")
          for (const v of [
            labels[key] ?? nice(key),
            fmt(result.authoredMetrics[key]),
            fmt(value)
          ])
            row.insertCell().textContent = v
          return row
        })
      )
      $("work").textContent = Object.entries(result.work ?? {})
        .filter(([k, v]) => k in workLabels && v > 0)
        .map(([k, v]) => fmt(v) + " " + workLabels[k])
        .join(" · ")
      $("config").textContent = JSON.stringify(input, null, 2)
      render()
    } catch (e) {
      $("status").textContent = e.message
      for (const id of ["upper", "lower", "gap"]) $(id).textContent = "—"
      $("metrics").replaceChildren()
      plot.replaceChildren()
      $("work").textContent = ""
      $("method").textContent = ""
    }
  }
  function number(key, label, value, min, max, set) {
    const control = document.createElement("input")
    Object.assign(control, {
      type: "number",
      min,
      max,
      step: 1,
      id: key,
      value,
      required: true
    })
    const row = document.createElement("label")
    row.htmlFor = key
    row.append(label, control)
    $("settings").append(row)
    control.oninput = () => {
      if (control.checkValidity()) {
        set(control.valueAsNumber)
        update()
      }
    }
  }
  function choose() {
    example = cases.find((c) => c.id === $("case").value)
    input = {
      ...structuredClone(example.input),
      kind: example.kind,
      includeScene: true
    }
    $("description").textContent = example.description
    const legend = document.createElement("legend")
    legend.textContent = "Layout controls"
    $("settings").replaceChildren(legend)
    function select(
      key,
      label,
      values,
      value,
      onChange,
      container = $("settings")
    ) {
      const el = document.createElement("select")
      el.id = key
      for (const [v, title] of values) el.add(new Option(title, v))
      el.value = value
      const row = document.createElement("label")
      row.htmlFor = key
      row.append(label, el)
      container.append(row)
      el.onchange = () => {
        onChange(el.value)
        update()
      }
    }
    if (example.id === "treemap") {
      number(
        "width",
        "Available width",
        input.width ?? 600,
        1,
        4096,
        (v) => (input.width = v)
      )
      number(
        "height",
        "Available height",
        input.height ?? 400,
        1,
        4096,
        (v) => (input.height = v)
      )
      select(
        "axis",
        "Strip direction",
        [
          ["either", "Either"],
          ["horizontal", "Horizontal"],
          ["vertical", "Vertical"]
        ],
        input.axis ?? "either",
        (v) => (input.axis = v)
      )
      const parents = new Set(input.nodes.map((n) => n.parent))
      const branches = input.nodes.filter((n) => parents.has(n.id))
      select(
        "parentId",
        "Show children of",
        branches.map((n) => [n.id, n.label ?? n.id]),
        input.parentId ?? branches.find((n) => !n.parent).id,
        (v) => (input.parentId = v)
      )
    }
    if (example.id === "circlepack") {
      number(
        "width",
        "Available shelf width",
        input.width ?? 128,
        1,
        4096,
        (v) => (input.width = v)
      )
      number(
        "clearance",
        "Clearance between envelopes",
        input.clearance ?? 4,
        0,
        128,
        (v) => (input.clearance = v)
      )
    }
    if (["force", "orbit"].includes(example.id)) {
      number(
        "padding",
        "Clearance in scene pixels",
        input.padding ?? 12,
        0,
        128,
        (v) => (input.padding = v)
      )
      select(
        "layout",
        "Center configurations",
        [
          ["authored", "Authored only"],
          ["candidates", "Compare candidates"]
        ],
        input.layout ?? "candidates",
        (v) => (input.layout = v)
      )
    }
    for (const [key, val] of Object.entries(input.costs ?? {})) {
      const hierarchy = ["tree", "cluster", "partition"].includes(example.id)
      const label =
        hierarchy && key === "keepGroupsTogether"
          ? "Leaf group changes"
          : (labels[key] ?? nice(key))
      number(key, label, Number(val), 0, 1000, (v) => (input.costs[key] = v))
    }
    if (example.id === "circular") {
      number(
        "extraTracks",
        "Extra tracks per side",
        input.extraTracks ?? 0,
        0,
        256,
        (v) => (input.extraTracks = v)
      )
      number(
        "minValue",
        "Minimum flow for a full return",
        input.routing?.minValue ?? 1,
        0,
        1000000,
        (v) => {
          input.routing ??= {}
          input.routing.minValue = v
        }
      )
    }
    if (example.id === "circular") {
      const drawer = document.createElement("details"),
        caption = document.createElement("summary")
      caption.textContent = "Return sides"
      drawer.append(caption)
      $("settings").append(drawer)
      for (const e of solve({ ...input, includeScene: false }).routing
        .returns) {
        select(
          "side-" + e.id,
          e.id,
          [
            ["auto", "Solver chooses"],
            ["top", "Above"],
            ["bottom", "Below"]
          ],
          input.routing?.sides?.[e.id] ?? "auto",
          (v) => {
            input.routing ??= {}
            input.routing.sides ??= {}
            if (v === "auto") delete input.routing.sides[e.id]
            else input.routing.sides[e.id] = v
          },
          drawer
        )
      }
    }
    if (["dag-optimal", "sankey-optimal"].includes(example.kind)) {
      const levels = [
        ...new Set(input.nodes.map((n) => n.layer).filter((v) => v != null))
      ].sort((a, b) => a - b)
      if (levels.length) {
        const options = [
          ["free", "All movable"],
          ...[...levels].map((v) => [String(v), "Lock column " + (v + 1)])
        ]
        if ((input.fixedLayers?.length ?? 0) > 1)
          options.push(["preset", "Use fixture pins"])
        select(
          "fixedLayers",
          "Column order",
          options,
          input.fixedLayers?.length > 1
            ? "preset"
            : String(input.fixedLayers?.[0] ?? "free"),
          (v) => {
            input.fixedLayers =
              v === "preset"
                ? example.input.fixedLayers
                : v === "free"
                  ? []
                  : [Number(v)]
          }
        )
      }
    }
    const hasBudget = "costs" in input
    $("budget-label").hidden = $("budget").hidden = !hasBudget
    if (hasBudget) {
      const val = input.searchBudget ?? 20000
      if (![...$("budget").options].some((o) => Number(o.value) === val))
        $("budget").add(new Option(fmt(val), val))
      $("budget").value = val
      input.searchBudget = val
    }
    $("drawing").value = "scene"
    $("zoom").value = "100"
    plot.style.width = "100%"
    $("viewport").scrollTo(0, 0)
    update()
  }
  $("case").onchange = choose
  $("budget").onchange = () => {
    input.searchBudget = Number($("budget").value)
    update()
  }
  $("drawing").onchange = render
  const requested = new URL(location.href).searchParams.get("case")
  if (cases.some((c) => c.id === requested)) $("case").value = requested
  choose()
}
start().catch((e) => {
  $("status").textContent = e.message
})
