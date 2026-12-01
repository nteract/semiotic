import { initSolver } from "../network-author/solver.mjs"
import { buildDrawing } from "../network-author/drawing.js"

const $ = (id) => document.getElementById(id)
const fmt = (v) => v.toLocaleString("en-US")
const features = [
  ["avoidCrossings", "crossings", "Crossing transfer pairs"],
  ["leaveRoom", "bandOverlaps", "Unrelated bands covered"],
  ["shortenLinks", "flowTravel", "Flow-weighted lane steps"],
  ["keepGroupsTogether", "groupGaps", "Lanes between group pairs"],
  ["keepOrder", "authoredDisplacement", "Steps from authored rows"]
]
const prices = [40, 10, 1, 0, 0]
const methods = {
  "adjacent-paths":
    "Every transfer connects adjacent lanes. This order attains the universal lower bound directly.",
  "input-lower-bound":
    "The lower bound counts unavoidable lane travel and unavoidable gaps within groups.",
  "degree-lower-bound":
    "The lower bound includes the extra travel every busy lane incurs because only two other lanes can be its nearest neighbors.",
  "weighted-hub":
    "All transfers share a dispatch lane. Placing the largest spoke prices nearest the hub attains the lowest possible score.",
  "component-dp":
    "Independent sets of lanes were each solved exactly and packed together.",
  "subset-dp":
    "The solver found the cheapest structural score by reusing the answer for each subset of lanes.",
  "geometry-search":
    "The solver used the cheapest possible completion of each partial order to rule out alternatives."
}
function makeCase(id, title, description, n, endpoints, commonWindow, order) {
  const ids = Array.from({ length: n }, (_, i) => "Lane " + (i + 1))
  const nodes = order.map((i) => ({
    id: ids[i],
    group: i % 2 ? "Delivery" : "Intake"
  }))
  const edges = endpoints.map(([a, b], i) => ({
    id: "Transfer " + (i + 1),
    source: ids[a],
    target: ids[b],
    value: 1 + (i % 5),
    startTime: commonWindow ? 0 : i % 3,
    endTime: commonWindow ? 9 : 6 + (i % 4)
  }))
  return { id, title, description, input: { nodes, edges } }
}
const chain = makeCase(
  "chains",
  "Two production lines",
  "Two separate chains have staggered transfers and a return along the same pair of lanes.",
  8,
  [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 2],
    [4, 5],
    [5, 6],
    [6, 7]
  ],
  false,
  [0, 4, 1, 5, 2, 6, 3, 7]
)
const branching = makeCase(
  "window",
  "Dispatch in one shift",
  "A central dispatch lane serves seven stations during the same shift. Every intervening lane is active for the full transfer.",
  8,
  Array.from({ length: 7 }, (_, i) => [0, i + 1]),
  true,
  [0, 1, 2, 3, 4, 5, 6, 7]
)
const componentCount = 4,
  size = 6
const components = makeCase(
  "components",
  "Four independent shifts",
  "Four independent processes each contain six lanes. The authored order lists the first lane of every shift before the second lane of any shift.",
  componentCount * size,
  Array.from({ length: componentCount }, (_, k) =>
    [
      [0, 1],
      [0, 2],
      [1, 3],
      [2, 3],
      [3, 4],
      [3, 5]
    ].map(([a, b]) => [k * size + a, k * size + b])
  ).flat(),
  true,
  Array.from(
    { length: componentCount * size },
    (_, i) => (i % componentCount) * size + Math.floor(i / componentCount)
  )
)
const tip = $("tip")
function hide() {
  tip.hidden = true
}
function show(mark, x, y) {
  tip.textContent = mark.dataset.info
  tip.hidden = false
  const box = mark.getBoundingClientRect()
  x ??= (box.left + box.right) / 2
  y ??= (box.top + box.bottom) / 2
  tip.style.left =
    Math.max(4, Math.min(innerWidth - tip.offsetWidth - 4, x + 10)) + "px"
  tip.style.top =
    Math.max(4, Math.min(innerHeight - tip.offsetHeight - 4, y + 10)) + "px"
}
const plot = $("plot")
plot.onpointermove = (event) => {
  const mark = event.target.closest(".mark")
  if (mark) show(mark, event.clientX, event.clientY)
  else hide()
}
plot.onfocusin = (e) => {
  const mark = e.target.closest(".mark")
  if (mark) show(mark)
}
plot.onpointerleave = plot.onfocusout = $("viewport").onscroll = hide
window.addEventListener("resize", hide)
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hide()
})
$("zoom").onchange = () => {
  plot.style.width = $("zoom").value + "%"
  hide()
}

async function start() {
  const embedded = $("embedded-wasm")
  const bytes =
    embedded &&
    Uint8Array.from(atob(embedded.textContent.trim()), (x) => x.charCodeAt(0))
  const solve = await initSolver(bytes)
  const catalog = $("embedded-examples")
    ? JSON.parse($("embedded-examples").textContent)
    : [
        ...(await (
          await fetch("../../fixtures/network-author/flows.json")
        ).json()),
        {
          id: "certified-timed",
          input: await (
            await fetch("../../fixtures/network/process-arrangement-timed.json")
          ).json()
        }
      ]
  const cases = [
    chain,
    branching,
    components,
    {
      ...catalog.find((c) => c.id === "certified-timed"),
      title: "Four lanes, five priced features",
      description:
        "At the preset prices, Lean and nanoda independently checked all 24 orders. A score of 103 is attainable even though every optimal drawing still incurs interference."
    },
    ...catalog.filter((c) => c.input.kind === "process")
  ]
  for (const item of cases) $("case").add(new Option(item.title, item.id))
  for (const [i, [name, , label]] of features.entries()) {
    const field = document.createElement("input")
    field.type = "number"
    field.id = name
    field.min = 0
    field.max = 1000
    field.step = 1
    field.value = prices[i]
    const row = document.createElement("label")
    row.htmlFor = name
    row.append(label, field)
    $("costs").append(row)
  }
  let input, result
  function draw() {
    hide()
    plot.replaceChildren(
      buildDrawing(
        result[$("drawing").value],
        { ...input, kind: "process" },
        null,
        $("drawing").selectedOptions[0].textContent
      ).root
    )
  }
  function update() {
    const selected = cases.find((c) => c.id === $("case").value)
    $("description").textContent = selected.description
    const costs = Object.fromEntries(
      features.map(([name]) => [name, Number($(name).value)])
    )
    if (features.some(([name]) => !$(name).checkValidity())) return
    input = {
      kind: "process-optimal",
      nodes: selected.input.nodes,
      edges: selected.input.edges,
      costs,
      searchBudget: Number($("budget").value),
      includeScene: true
    }
    result = solve(input)
    $("status").textContent = result.optimal
      ? "Global minimum reached"
      : "Runtime bound remains open"
    for (const [field, value] of [
      ["upper", result.upperBound],
      ["lower", result.lowerBound],
      ["gap", result.gap]
    ])
      $(field).textContent = fmt(value)
    $("method").textContent =
      methods[result.method] +
      (result.clearanceInCuts
        ? " Activity-band coverage is included exactly in the lane-distance score."
        : "")
    if (
      selected.id === "fulfillment" &&
      features.every(([name], i) => costs[name] === prices[i])
    ) {
      $("method").textContent +=
        " An independent enumeration of all 3,628,800 orders found an optimum of 143 at these prices."
    }
    $("metrics").replaceChildren(
      ...features.map(([price, key, label]) => {
        const row = document.createElement("tr")
        for (const v of [
          label,
          result.authoredMetrics[key],
          result.metrics[key],
          costs[price]
        ]) {
          const cell = row.insertCell()
          cell.textContent = typeof v === "number" ? fmt(v) : v
        }
        return row
      })
    )
    const w = result.work
    $("work").textContent =
      fmt(w.subsetStates) +
      " subset states · " +
      fmt(w.subsetTransitions) +
      " predecessor choices · " +
      fmt(w.swapEvaluations) +
      " swap drawings · " +
      fmt(w.geometryPrefixes) +
      " geometry prefixes inspected · " +
      fmt(w.prunedPrefixes) +
      " prefixes ruled out."
    draw()
  }
  function chooseCase() {
    const selected = cases.find((c) => c.id === $("case").value)
    for (const [i, [price]] of features.entries())
      $(price).value = selected.input.costs?.[price] ?? prices[i]
    $("budget").value = "20000"
    update()
  }
  const requested = new URL(location.href).searchParams.get("case")
  if (cases.some((c) => c.id === requested)) $("case").value = requested
  $("case").onchange = chooseCase
  $("budget").onchange = $("costs").oninput = update
  $("drawing").onchange = draw
  chooseCase()
}
start().catch((error) => {
  $("status").textContent = error.message
})
