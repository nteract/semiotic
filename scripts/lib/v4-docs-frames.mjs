import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { chartRedirects, pages } from "../../docs/src/v4/catalog.js"

// Build once, then use the same frame classifier as native chart callers.
export function buildHandbookFrames(experiment) {
  const profiles = JSON.parse(
    readFileSync(resolve(experiment, "fixtures/frames/handbook.json"), "utf8")
  )
  const expected = pages
    .filter(({ path }) => path.startsWith("/charts/"))
    .map(({ path }) => path)
  const paths = profiles.charts.map(({ path }) => path)
  const distinct = new Set(paths)
  assert.equal(distinct.size, paths.length, "Duplicate chart configuration")
  assert.deepEqual(
    paths.filter((path) => !path.includes("#")).sort(),
    expected.sort(),
    "Each documented chart needs a default configuration with its layer evidence"
  )
  for (const path of paths) {
    const [page, id] = path.split("#")
    assert(distinct.has(page), "Missing canonical chart for " + path)
    if (id !== undefined) assert(/^[a-z][a-z0-9-]*$/.test(id), "Invalid anchor at " + path)
  }
  for (const href of Object.values(chartRedirects)) {
    assert(distinct.has(href), "Missing migrated configuration at " + href)
  }
  const artifacts = execFileSync(
    "cargo",
    [
      "build",
      "--locked",
      "--release",
      "-p",
      "semiotic-chart-core",
      "--features",
      "frames",
      "--bin",
      "semiotic4-frames",
      "--message-format=json-render-diagnostics"
    ],
    { cwd: experiment, encoding: "utf8" }
  )
  const binary = artifacts
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .find(
      (entry) => entry.target?.name === "semiotic4-frames" && entry.executable
    )?.executable
  assert.ok(binary, "Cargo did not emit the semantic frames classifier")
  return Object.fromEntries(
    profiles.charts.map(({ path, title, reading, layers }) => {
      assert(reading.trim(), "Describe the chart configuration at " + path)
      if (path.includes("#")) assert(title?.trim(), "Name the configuration at " + path)
      const input = JSON.stringify({ version: profiles.version, layers })
      const report = JSON.parse(
        execFileSync(binary, { input, encoding: "utf8" })
      )
      return [path, { title, reading, matches: report.matches }]
    })
  )
}

// Bake each answer from the actual recommender. The same rows drive both
// the browser plots and the contributor declarations used to preserve Day 6.
export function buildHandbookDecision(experiment) {
  const rows = [[55, 11], [74, 16], [62, 13], [88, 19], [96, 14], [null, 22], [103, 23], [118, 28]]
    .map(([visits, sales], i) => ({ id: "Day " + (i + 1), day: i + 1, visits, sales }))
  const charts = ["line", "scatter", "connected-scatterplot"]
  const stamp = { scope: "shop", generation: 0, sourceRevision: 0, origin: "declared" }
  const series = Object.fromEntries(charts.map(chart => [chart, rows
    .filter(row => chart === "line" || row.visits !== null)
    .map(row => ({ id: row.id, x: chart === "line" ? row.day : row.visits, y: row.sales }))]))
  const continuity = {
    pin: { ...stamp, id: "Day 6", members: ["Day 6"] },
    views: Object.fromEntries(charts.map(chart => [chart, {
      ...stamp, marks: series[chart].map(({ id }) => ({ id, members: [id] }))
    }]))
  }
  function recommend(possibleTasks, preserve) {
    const input = {
      version: 1, charts,
      data: { kind: "table", rows: rows.length, x: "ordered", distinctX: rows.length, measures: 2, series: 1 },
      decision: { possibleTasks, questions: 1, ...(preserve && { continuity }) }
    }
    return JSON.parse(execFileSync("cargo", ["run", "--quiet", "--locked", "--release",
      "-p", "semiotic-chart-core", "--features", "recommend", "--bin", "semiotic4-intent", "--", "recommend"],
    { cwd: experiment, input: JSON.stringify(input), encoding: "utf8" }))
  }
  function branch(tasks) {
    const open = recommend(tasks, false)
    const pinned = recommend(tasks, true)
    const question = open.decision.nextQuestion
    const node = { open, pinned }
    if (question) {
      assert.ok(question.yes.length < tasks.length && question.no.length < tasks.length)
      node.yes = branch(question.yes)
      node.no = branch(question.no)
    }
    return node
  }
  return { series, root: branch(["trend", "correlation", "outlier-detection"]) }
}

// Fix the sibling order, then ask the authoring host for both placements.
export function buildHandbookBranches(experiment, authorReport) {
  const menus = JSON.parse(
    readFileSync(
      resolve(experiment, "fixtures/frames/branch-layouts.json"),
      "utf8"
    )
  )
  return Object.fromEntries(
    Object.entries(menus).map(([name, nodes]) => [
      name,
      Object.fromEntries(
        ["tree", "cluster"].map((kind) => {
          const authored = (branchPlacement) =>
            authorReport({ kind, nodes, branchPlacement }).candidates[0]
          const centered = authored("centered")
          const shortest = authored("shortest-horizontal")
          assert.deepEqual(centered.order, shortest.order)
          const { branchPlacement: reference, ...midpoint } = centered.scene
          const { branchPlacement: placement, ...optimized } = shortest.scene
          assert.equal(placement.unit, "millipixel")
          assert.equal(placement.lowerBound, placement.horizontalTravel)
          assert.equal(reference.horizontalTravel, placement.midpointTravel)
          return [
            kind,
            {
              midpoint,
              optimized,
              midpointTravel: reference.horizontalTravel,
              horizontalTravel: placement.horizontalTravel,
              lowerBound: placement.lowerBound
            }
          ]
        })
      )
    ])
  )
}

// The same graph drawn twice, with the two reader needs in each order. The
// engine chooses the weights and reports what each need got.
export function buildHandbookIntent(experiment, authorReport) {
  const cases = JSON.parse(
    readFileSync(
      resolve(experiment, "fixtures/network-author/families.json"),
      "utf8"
    )
  )
  const { input, title } = cases.find((entry) => entry.id === "force")
  const drawn = (priorities) => {
    const report = authorReport({ ...input, intent: { priorities } })
    const chosen = report.candidates[report.ranking.selected]
    // The page says the first need got the best drawing compared and the
    // second was traded for it. Hold the engine's report to that.
    assert.deepEqual(
      report.intent.aims.map(({ aim, status, outcome }) => [aim, status, outcome]),
      priorities.map((aim, place) => [aim, "set", place ? "traded" : "best"])
    )
    return {
      priorities,
      scene: chosen.scene,
      metrics: chosen.metrics,
      weights: report.ranking.weights,
      aims: report.intent.aims
    }
  }
  const groups = drawn(["groups", "connections"])
  const connections = drawn(["connections", "groups"])
  assert.notDeepEqual(groups.scene, connections.scene)
  // Each order gives its first need a lower cost than the other order does.
  assert.ok(
    groups.metrics.keepGroupsTogether < connections.metrics.keepGroupsTogether
  )
  assert.ok(connections.metrics.avoidCrossings < groups.metrics.avoidCrossings)
  // The departments in authored order. A drawing lists its nodes in the order
  // it placed them, so the page must not take colors from that order.
  const departments = [...new Set(input.nodes.map((node) => node.group))]
  return { title, departments, groups, connections }
}
