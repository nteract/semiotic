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
