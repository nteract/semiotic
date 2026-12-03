import { mountChart } from "../../packages/static-host/dist/index.js"

const bytes = Uint8Array.from(atob(__ANNOTATION_WASM__), (c) => c.charCodeAt(0))
const source = await WebAssembly.compile(bytes)
const chartRoot = document.querySelector("#chart")
const message = document.querySelector("#message")
const busy = document.querySelector("#busy"),
  quiet = document.querySelector("#quiet")
const allowance = document.querySelector("#allowance")
const note = {
  id: "valve",
  type: "callout-circle",
  pointId: "station-50",
  title: "Valve inspected",
  label: "Station 50",
  color: "#174e52",
  radius: 7,
  dx: -1,
  dy: 1
}
const readings = [
  [0, 100],
  [25, 62],
  [50, 50],
  [75, 18],
  [100, 0]
].map(([x, y]) => ({ id: "station-" + x, x, y }))
let chart,
  seq = 0,
  shown = false
function box() {
  const label = chartRoot.querySelector(
    '[data-annotation-id="valve"] [data-annotation-label]'
  )
  const plot = chartRoot.querySelector('[data-layer="marks"]')
  const bounds = label.getBoundingClientRect(),
    inverse = plot.getScreenCTM().inverse()
  const a = new DOMPoint(bounds.left, bounds.top).matrixTransform(inverse)
  const b = new DOMPoint(bounds.right, bounds.bottom).matrixTransform(inverse)
  return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y }
}
const side = () =>
  chartRoot
    .querySelector('[data-annotation-id="valve"]')
    .getAttribute("data-annotation-side")
const sides = {
  ne: "upper right",
  nw: "upper left",
  se: "lower right",
  sw: "lower left",
  e: "right",
  w: "left",
  n: "above",
  s: "below"
}
async function reset() {
  chart?.dispose()
  chart = mountChart(
    chartRoot,
    {
      version: 3,
      chart: "line",
      plot: { width: 560, height: 240 },
      data: readings,
      labels: {
        title: "Pressure along the inspection route",
        xLabel: "Station",
        yLabel: "Pressure",
        seriesLabel: "Readings"
      },
      annotations: [{ ...note, allowedDataOverlap: Number(allowance.value) }]
    },
    { source }
  )
  await chart.ready
  shown = false
  seq = 0
  busy.disabled = false
  message.textContent =
    "The note is at the " +
    sides[side()] +
    ". Its anchor is the circle at station 50."
}
async function push(crossing) {
  const before = box(),
    prior = side()
  const coords = crossing
    ? [
        [39, 42],
        [42, 42],
        [46, 42]
      ]
    : [
        [86, 12],
        [90, 8]
      ]
  const rows = coords.map(([x, y]) => ({ id: "sweep-" + ++seq, x, y }))
  await chart.push([{ id: "gap-" + seq, x: null, y: null }, ...rows])
  const after = box(),
    now = side()
  function count(rect) {
    return rows.filter((row) => {
      const mark = chartRoot.querySelector('[data-source-id="' + row.id + '"]')
      const x = mark.cx.baseVal.value,
        y = mark.cy.baseVal.value
      return (
        x >= rect.x &&
        x < rect.x + rect.width &&
        y >= rect.y &&
        y < rect.y + rect.height
      )
    }).length
  }
  if (prior !== now) {
    const ghost = document.createElementNS("http://www.w3.org/2000/svg", "rect")
    for (const k of ["x", "y", "width", "height"])
      ghost.setAttribute(k, String(before[k]))
    for (const [k, v] of Object.entries({
      fill: "none",
      stroke: "#97611b",
      "stroke-dasharray": "4 3",
      "pointer-events": "none",
      "aria-hidden": "true",
      "data-previous-label": ""
    }))
      ghost.setAttribute(k, v)
    chartRoot.querySelector('[data-layer="marks"]').append(ghost)
  }
  const oldCount = count(before),
    newCount = count(after)
  message.textContent =
    (prior === now
      ? "The note stayed at the " + sides[now]
      : "The note moved from the " + sides[prior] + " to the " + sides[now]) +
    ". The old box covers " +
    oldCount +
    " new reading centers. The current box covers " +
    newCount +
    "."
  shown ||= crossing
  busy.disabled = shown
}
let pending = false
function action(fn) {
  return async () => {
    if (pending) return
    pending = true
    try {
      await fn()
    } finally {
      pending = false
    }
  }
}
busy.onclick = action(() => push(true))
quiet.onclick = action(() => push(false))
document.querySelector("#reset").onclick = action(reset)
allowance.onchange = action(reset)
await reset()
