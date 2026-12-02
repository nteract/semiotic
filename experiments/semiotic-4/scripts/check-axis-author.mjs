import { layoutAxisLabels } from "../packages/axis-labels/layout.mjs"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { resolve } from "node:path"
import {
  axisTickCandidates,
  prepareAxisLabels,
  prepareContextualAxisLabels
} from "../packages/axis-labels/author.mjs"

const binary = resolve(process.argv[2] ?? "target/debug/semiotic4-static")
function solve(request) {
  const run = spawnSync(binary, ["axis-labels"], {
    input: JSON.stringify(request),
    encoding: "utf8"
  })
  if (run.error) throw run.error
  if (run.status !== 0) {
    const { error } = JSON.parse(run.stderr)
    throw Object.assign(new Error(error), { code: error })
  }
  return JSON.parse(run.stdout)
}

function native(prepared) {
  const result = solve(prepared.request)
  return result.selected.map((i) => prepared.plans[result.plan].labels[i])
}

const scale = (x) => +x
scale.domain = () => [2, 98]
let requested
scale.ticks = (n) => {
  requested = n
  return [20, 40, 60, 80]
}
const candidates = (axis, other) =>
  axisTickCandidates({ scale, size: 140, axis, ...other })
const values = (ticks) => ticks.map((tick) => tick.value)
assert.deepEqual(
  values(candidates({ extent: "rounded", ticks: 12 })),
  [20, 40, 60, 80]
)
assert.equal(requested, 2)
candidates({ tickCount: 3 }, { size: 1000 })
assert.equal(requested, 3)
candidates({ ticks: 4, tickCount: 9 }, { size: 1000 })
assert.equal(requested, 4)
assert.deepEqual(candidates({ ticks: 0 }), [])
assert.deepEqual(values(candidates({ extent: "exact", ticks: 0 })), [2, 98])
assert.deepEqual(
  values(candidates({ tickCount: 3, extent: "exact" })),
  [2, 50, 98]
)
assert.deepEqual(
  values(candidates({ includeMax: true, includeMin: true })),
  [2, 20, 40, 60, 80, 98]
)
assert.deepEqual(
  values(
    candidates({ tickValues: [40, 20], includeMax: true, includeMin: true })
  ),
  [20, 40]
)
assert.ok(
  candidates({ tickValues: [40, 20], includeMax: true }).every(
    (tick) => !tick.domainMax
  )
)
assert.deepEqual(candidates({ visible: false, tickValues: [20] }), [])

const dates = [new Date("2026-11-30Z"), new Date("2026-12-02Z")]
const dateScale = (d) =>
  (100 * (Number(d) - +dates[1])) / (+dates[0] - +dates[1])
dateScale.domain = () => dates
let dateTicks = candidates({ extent: "exact", ticks: 3 }, { scale: dateScale })
assert.ok(dateTicks.every((tick) => tick.value instanceof Date))
assert.deepEqual(
  dateTicks.map((tick) => tick.pixel),
  [100, 50, 0]
)
const band = (id) => ({ A: 40, B: 20, C: 0 })[id]
band.bandwidth = () => 12
band.domain = () => ["A", "B", "C"]
const bandTicks = candidates(
  { tickValues: ["unknown", "C", "B", "A"] },
  { scale: band }
)
assert.deepEqual(values(bandTicks), ["A", "B", "C"])
assert.deepEqual(
  bandTicks.map((tick) => tick.pixel),
  [46, 26, 6]
)

const measure = ({ pixel }) => ({ start: pixel - 2.001, end: pixel + 2.001 })
const fixed = (ticks, axis = {}, extra = {}) =>
  prepareAxisLabels({ ticks, axis, measure, ...extra })
const contextual = (ticks, axis = {}, extra = {}) =>
  prepareContextualAxisLabels({ ticks, axis, measure, ...extra })
const notes = fixed(
  bandTicks,
  { orient: "bottom", autoRotate: true, tickAnchor: "edges" },
  { gap: 0.001 }
)
assert.equal(notes.request.gap, 1)
assert.equal(notes.request.plans[0].labels[0].start, Math.floor(43.999 * 64))
assert.equal(notes.request.plans[0].labels[0].end, Math.ceil(48.001 * 64))
assert.deepEqual(
  notes.plans[0].labels.map((l) => l.anchor),
  ["end", "middle", "start"]
)
assert.deepEqual(
  notes.plans[1].labels.map((l) => l.anchor),
  ["end", "end", "end"]
)
assert.deepEqual(
  notes.plans.map((p) => p.angle),
  [0, -45]
)
assert.deepEqual(
  notes.request.plans.map((p) => p.penalty),
  [0, 1]
)
assert.deepEqual(
  fixed(bandTicks, { orient: "top", autoRotate: true }).plans.map(
    (p) => p.angle
  ),
  [0, 45]
)
const side = fixed(bandTicks, {
  orient: "right",
  autoRotate: true,
  tickAnchor: "edges",
  tickFormat(...args) {
    assert.equal(args.length, 1)
    return args[0]
  }
})
assert.equal(side.plans.length, 1)
assert.deepEqual(
  side.plans[0].labels.map((l) => [l.anchor, l.baseline]),
  [
    ["start", "auto"],
    ["start", "middle"],
    ["start", "hanging"]
  ]
)

const stableDates = fixed(dateTicks, {
  tickFormat(value, i, all) {
    assert.ok(
      value instanceof Date && +value === all[i] && all.every(Number.isFinite)
    )
    return i
  }
})
assert.deepEqual(
  stableDates.plans[0].labels.map((l) => l.text),
  ["0", "1", "2"]
)
assert.deepEqual(
  fixed(dateTicks).plans[0].labels.map((l) => l.text),
  ["Nov 30", "Dec 1", "Dec 2"]
)
const landmarks = fixed(dateTicks, { landmarkTicks: true })
assert.equal(landmarks.plans[0].labels[0].landmark, true)
assert.equal(landmarks.plans[0].labels.filter((l) => l.landmark).length, 2)

const ticks = [0, 1, 2, 3].map((value, i) => ({ value, pixel: i * 7 }))
const wide = ({ pixel }) => ({ start: pixel - 3.5, end: pixel + 3.5 })
const equal = fixed(ticks, {}, { measure: wide })
assert.deepEqual(
  native(equal).map((l) => l.index),
  [0, 2]
)
const bonus = fixed(ticks, {}, { measure: wide, endpointBonus: 2 })
assert.deepEqual(
  native(bonus).map((l) => l.index),
  [0, 3]
)
const marked = fixed(
  ticks,
  { landmarkTicks: (_, i) => i === 1 },
  { measure: wide, landmarkBonus: 5 }
)
assert.deepEqual(
  native(marked).map((l) => l.index),
  [1, 3]
)
const manual = fixed(
  [
    {
      value: 0,
      pixel: 0,
      label: "Start",
      landmark: true,
      domainMin: false,
      domainMax: true
    }
  ],
  { includeMin: true }
)
assert.deepEqual(
  [manual.plans[0].labels[0].text, manual.request.plans[0].labels[0]],
  ["Start", { start: -129, end: 129, weight: 3, required: false }]
)
assert.equal(
  fixed([{ value: 0, pixel: 0, label: "Start" }], { tickFormat: () => 42 })
    .plans[0].labels[0].text,
  "42"
)

const duplicates = ticks.map((t) => ({ ...t, label: "Same" }))
assert.deepEqual(
  fixed(duplicates, { includeMax: true }).plans[0].labels.map((l) => l.index),
  [3]
)
assert.deepEqual(
  fixed(duplicates, { includeMin: true, includeMax: true }).plans[0].labels.map(
    (l) => l.index
  ),
  [0, 3]
)
assert.throws(() => fixed(ticks, { tickFormat: () => ({}) }), /return text/)
assert.throws(
  () => fixed(ticks, {}, { measure: () => ({ start: 0, end: -1 }) }),
  /measurement/
)
assert.throws(() => fixed(ticks, {}, { gap: -1 }), /gap/)

const observe = (value, i, all) =>
  (i === 0 ? "start" : "after " + all[i - 1]) + ":" + value
const exact = contextual(
  ticks,
  { tickFormat: observe, autoRotate: true, tickAnchor: "edges" },
  { measure: wide }
)
assert.equal(exact.scope, "all-subsets")
assert.equal(exact.plans.length, 32)
for (let i = 0; i < exact.plans.length; i++) {
  const labels = exact.plans[i].labels
  for (const [j, label] of labels.entries()) {
    assert.equal(
      label.text,
      observe(
        label.value,
        j,
        labels.map((l) => l.value)
      )
    )
    assert.equal(exact.request.plans[i].labels[j].required, true)
  }
}
const surviving = native(exact)
assert.equal(surviving.length, 2)
assert.equal(
  surviving[1].text,
  observe(
    surviving[1].value,
    1,
    surviving.map((l) => l.value)
  )
)
const repeated = contextual(ticks, { tickFormat: () => "same" })
assert.ok(repeated.plans.every((plan) => plan.labels.length <= 1))

const hideOdd = { tickFormat: (v) => (v % 2 ? "" : String(v)) }
assert.deepEqual(
  native(fixed(ticks, hideOdd)).map((l) => l.value),
  [0, 2]
)
assert.deepEqual(
  native(contextual(ticks, hideOdd)).map((l) => l.value),
  [0, 2]
)
const blankPin = { ...hideOdd, includeMax: true }
assert.throws(
  () => fixed(ticks, blankPin),
  (e) => e.code === "requiredLabelHasNoText" && e.scope === "fixed-labels"
)
assert.throws(
  () => contextual(ticks, blankPin),
  (e) => e.code === "requiredLabelHasNoText" && e.scope === "all-subsets"
)
const pinRecovers = {
  includeMin: true,
  tickFormat: (v, i, all) => (v === 0 && all.length > 2 ? "" : String(v))
}
assert.throws(() => fixed(ticks, pinRecovers), /requiredLabelHasNoText/)
assert.ok(native(contextual(ticks, pinRecovers)).some((l) => l.index === 0))

const many = Array.from({ length: 23 }, (_, i) => ({ value: i, pixel: i * 12 }))
const proposed = contextual(
  many,
  { autoRotate: true, includeMax: true },
  { candidateSelections: [[2, 5, 9, 18]] }
)
assert.equal(proposed.scope, "regular-subsets")
assert.ok(proposed.plans.length <= 64)
assert.ok(
  proposed.plans.some(
    (p) => p.labels.map((l) => l.index).join(",") === "2,5,9,18,22"
  )
)
assert.ok(
  proposed.plans.some((p) => p.labels.length === 1 && p.labels[0].index === 22)
)
assert.ok(proposed.plans.every((p) => p.labels.some((l) => l.index === 22)))
assert.throws(
  () => contextual(many, {}, { candidateSelections: [[1, 1]] }),
  /indices/
)
assert.throws(
  () => contextual(many, {}, { candidateSelections: [[99]] }),
  /indices/
)
assert.deepEqual(native(fixed([], { autoRotate: true })), [])
// Go through the public scale -> prepared plan -> native result -> painted labels entry.
const gridScale = (value) => value * 20
gridScale.domain = () => [0, 4]
gridScale.ticks = (hint) =>
  Array.from({ length: hint }, (_, i) => (4 * i) / (hint - 1))
gridScale.tickFormat = (hint) => (v) =>
  hint === 5 ? "An unusually long axis label " + v : v.toFixed(1)
const textBox = ({ pixel, text }) => ({
  start: pixel - text.length * 2,
  end: pixel + text.length * 2
})
const layout = (options = {}) =>
  layoutAxisLabels({
    solve,
    scale: gridScale,
    size: 400,
    measure: textBox,
    ...options
  })
const bestGrid = layout()
assert.equal(bestGrid.gridHint, 4)
assert.equal(bestGrid.result.count, 4)
assert.deepEqual(
  bestGrid.labels.map((l) => l.text),
  ["0.0", "1.3", "2.7", "4.0"]
)
for (const axis of [
  { ticks: 5 },
  { tickCount: 5 },
  { extent: "exact" },
  { tickValues: [0, 1, 2, 3, 4] }
]) {
  const explicit = layout({ axis })
  assert.equal(explicit.gridHint, 5)
  assert.equal(explicit.request.plans.length, 1)
  assert.equal(explicit.result.count, 1)
}
// Skip one grid whose built-in formatter suppresses a required endpoint.
gridScale.tickFormat = (hint) => (v) =>
  hint === 5 && v === 0 ? "" : v.toFixed(1)
assert.equal(layout({ axis: { includeMin: true } }).gridHint, 4)
assert.throws(
  () => layout({ axis: { includeMin: true, ticks: 5 } }),
  (e) => e.code === "requiredLabelHasNoText"
)

const irregular = [0, 50, 52, 110, 112, 170, 172, 174, 230, 290, 292, 350].map(
  (pixel, value) => ({ value, pixel })
)
const important = [0, 2, 3, 7, 8, 10, 11]
const indexFormat = (value, i, all) =>
  i === 0 ? "First " + value : "After " + all[i - 1] + ": " + value
const irregularAxis = {
  tickFormat: indexFormat,
  landmarkTicks: (v) => important.includes(v)
}
const generous = ({ pixel }) => ({ start: pixel - 7, end: pixel + 7 })
const comparison = contextual(irregular, irregularAxis, { measure: generous })
assert.ok(
  !comparison.plans.some(
    (p) => p.labels.map((l) => l.index).join() === important.join()
  )
)
const seeded = layoutAxisLabels({
  solve,
  ticks: irregular,
  axis: irregularAxis,
  measure: generous
})
assert.equal(seeded.scope, "regular-subsets")
assert.deepEqual(
  seeded.labels.map((l) => l.index),
  important
)
assert.deepEqual(
  seeded.labels.map((l) => l.text),
  important.map(indexFormat)
)
const cannotFit = { includeMin: true, includeMax: true, tickAnchor: "edges" }
assert.throws(
  () =>
    layoutAxisLabels({
      solve,
      ticks: irregular,
      axis: cannotFit,
      measure: () => ({ start: 0, end: 10 })
    }),
  (e) => e.code === "requiredLabelsCannotFit" && e.scope === "regular-subsets"
)
const recoversOnSparse = layoutAxisLabels({
  solve,
  ticks: irregular,
  axis: pinRecovers,
  measure: generous
})
assert.ok(recoversOnSparse.labels.some((l) => l.index === 0))
assert.throws(
  () =>
    layoutAxisLabels({
      solve,
      ticks: irregular,
      axis: { includeMax: true, tickFormat: () => "" },
      measure: generous
    }),
  (e) => e.code === "requiredLabelHasNoText" && e.scope === "regular-subsets"
)
console.log(
  "Axis author checks passed for numeric, Date, band and reversed scales, measured presentation, exact and bounded survivor formatting, hard pins and soft preferences."
)
