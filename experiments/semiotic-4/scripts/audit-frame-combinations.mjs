import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { buildHandbookFrames } from "../../../scripts/lib/v4-docs-frames.mjs"

const args = process.argv.slice(2)
if (
  args.length > 1 ||
  (args.length && !["--json", "--check"].includes(args[0]))
) {
  throw new Error(
    "Usage: node scripts/audit-frame-combinations.mjs [--json | --check]"
  )
}

const experiment = new URL("../", import.meta.url)
const { frames } = JSON.parse(
  readFileSync(new URL("contracts/frame-vocabulary.json", experiment), "utf8")
)
const profiles = buildHandbookFrames(fileURLToPath(experiment))
const charts = Object.entries(profiles).map(([path, { matches }]) => {
  const byLayer = new Map()
  const byFrame = new Map()
  for (const { frame, layers } of matches) {
    byFrame.set(frame, layers)
    for (const layer of layers) {
      if (!byLayer.has(layer)) byLayer.set(layer, [])
      byLayer.get(layer).push(frame)
    }
  }
  return { path, byFrame, byLayer }
})

function* selections(size, start = 0, selected = []) {
  if (selected.length === size) {
    yield selected
    return
  }
  for (let i = start; i <= frames.length - (size - selected.length); i++) {
    yield* selections(size, i + 1, [...selected, frames[i]])
  }
}

// Any layer supporting the selection must have every one of these facts.
function impliedAdditionalFrames(selected) {
  const facts = new Set(selected.flatMap((frame) => frame.requires))
  return frames
    .filter(
      (frame) =>
        !selected.includes(frame) &&
        frame.requires.every((fact) => facts.has(fact))
    )
    .map((frame) => frame.id)
}

function classify(selected) {
  const ids = selected.map((frame) => frame.id)
  const witnesses = []
  const splitCharts = []
  for (const { path, byFrame, byLayer } of charts) {
    if (!ids.every((frame) => byFrame.has(frame))) continue
    const before = witnesses.length
    for (const [layer, readings] of byLayer) {
      if (ids.every((frame) => readings.includes(frame))) {
        witnesses.push({
          path,
          layer,
          readings,
          exact: readings.length === ids.length
        })
      }
    }
    if (witnesses.length === before) {
      splitCharts.push({
        path,
        layers: Object.fromEntries(
          ids.map((frame) => [frame, byFrame.get(frame)])
        )
      })
    }
  }
  const coverage = witnesses.length
    ? "shared"
    : splitCharts.length
      ? "splitOnly"
      : "absent"
  return {
    frames: ids,
    impliedAdditionalFrames: impliedAdditionalFrames(selected),
    coverage,
    witnesses,
    splitCharts
  }
}

const combinations = [2, 3, 4].flatMap((size) =>
  Array.from(selections(size), classify)
)
const counts = [2, 3, 4].map((size) => {
  const entries = combinations.filter((item) => item.frames.length === size)
  return {
    size,
    total: entries.length,
    shared: entries.filter((item) => item.coverage === "shared").length,
    splitOnly: entries.filter((item) => item.coverage === "splitOnly").length,
    absent: entries.filter((item) => item.coverage === "absent").length,
    exact: entries.filter((item) =>
      item.witnesses.some((witness) => witness.exact)
    ).length,
    exactPossible: entries.filter(
      (item) => !item.impliedAdditionalFrames.length
    ).length
  }
})
const report = {
  charts: new Set(charts.map(({ path }) => path.split("#")[0])).size,
  configurations: charts.length,
  matchedLayers: charts.reduce((total, chart) => total + chart.byLayer.size, 0),
  refinements: frames.flatMap((frame) =>
    impliedAdditionalFrames([frame]).map((implies) => ({
      frame: frame.id,
      implies
    }))
  ),
  counts,
  combinations
}

function checkCoverage() {
  const guide = readFileSync(
    new URL("contracts/frame-combinations.md", experiment),
    "utf8"
  )
  assert(guide.includes(`${report.configurations} configurations across ${report.charts} chart types`))
  assert(guide.includes(`${report.matchedLayers} layers with at least one matching frame`))
  const rows = guide
    .split(/\r?\n/)
    .filter((line) => /^\s*\|(?:\s*\d+\s*\|){6}\s*$/.test(line))
    .map((line) => line.trim().slice(1, -1).split("|").map(Number))
  assert.deepEqual(
    rows,
    counts.map(({ size, total, shared, splitOnly, absent, exact }) => [
      size,
      total,
      shared,
      splitOnly,
      absent,
      exact
    ]),
    "Update the coverage table in contracts/frame-combinations.md from the handbook census"
  )

  // One chord chart exercises inclusion, exact membership and separate layers.
  const path = "/charts/chord-diagram"
  for (const [ids, shared, split] of [
    [["connections", "flows"], [["ribbons", false]], undefined],
    [["connections", "flows", "measurements"], [["ribbons", true]], undefined],
    [["flows", "parts"], [], { flows: ["ribbons"], parts: ["outgoing-arcs"] }]
  ]) {
    const selection = combinations.find(
      ({ frames }) =>
        frames.length === ids.length && ids.every((id) => frames.includes(id))
    )
    const matches = selection.witnesses
      .filter((w) => w.path === path)
      .map(({ layer, exact }) => [layer, exact])
    assert.deepEqual(matches, shared, path + " shared " + ids.join(" + "))
    assert.deepEqual(
      selection.splitCharts.find((chart) => chart.path === path)?.layers,
      split,
      path + " split " + ids.join(" + ")
    )
  }
  console.log(
    "Verified documented frame coverage and the chord diagram’s shared, exact and split readings."
  )
}

if (args[0] === "--check") {
  checkCoverage()
} else if (args[0] === "--json") {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(
    `Handbook census of ${report.charts} chart types, ${report.configurations} configurations and ${report.matchedLayers} layers with frame matches`
  )
  console.table(counts)
  console.log("Required additional readings")
  for (const { frame, implies } of report.refinements)
    console.log(`${frame} ⇒ ${implies}`)
  console.log("Pair\tCoverage\tExample")
  for (const item of combinations.filter(
    (combo) => combo.frames.length === 2
  )) {
    const witness = item.witnesses.find((w) => w.exact) ?? item.witnesses[0]
    const example = witness
      ? `${witness.path} (${witness.layer})`
      : (item.splitCharts[0]?.path ?? "—")
    console.log([item.frames.join(" + "), item.coverage, example].join("\t"))
  }
}
