import { archiveCharts, archiveOnly } from "../docs/src/v4/archive.js"
// Compare the handbook to the restored router, its navigation and example sources,
// and to the contracts present on this branch. Keep these checks independent of
// the lists the handbook uses to render its pages.
import assert from "node:assert/strict"
import { buildReportCard } from "./lib/v4-docs-report-card.mjs"
import { buildHandbookFrames } from "./lib/v4-docs-frames.mjs"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, isAbsolute, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { marked } from "marked"
import { flattenNav } from "../docs/src/components/navData.js"
import { EXAMPLE_ROUTE_DEFINITIONS } from "../docs/src/pages/examples/exampleRouteDefinitions.js"
import { chartRedirects, playgroundRedirects, pages, sections, nativeGuides } from "../docs/src/v4/catalog.js"
import { featureSupport, getFeatureSupport } from "../docs/src/v4/featureSupport.js"
import { chartSupport } from "../docs/src/v4/chartSupport.js"
import { extractRoutesFromSource } from "./prerender.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const app = readFileSync(resolve(root, "docs/src/App.jsx"), "utf8")
const originalRoutes = new Set(
  extractRoutesFromSource(app).map((path) => "/" + path)
)
const chartOrFrame = (path) => /^\/(charts|frames)\//.test(path)
const indexPaths = new Set(["/blog", "/charts", "/frames"])
const chartAliases = {
  "/charts/physics-pile-chart": "/charts/unit-pile-chart",
}

function checkSource(file) {
  assert.equal(
    typeof file,
    "string",
    "Expected a repository-relative source path"
  )
  const absolute = resolve(root, file)
  assert(
    !isAbsolute(file) && absolute.startsWith(root + sep),
    `Invalid repository path: ${file}`
  )
  assert(
    statSync(absolute, { throwIfNoEntry: false })?.isFile(),
    `Missing documentation source: ${file}`
  )
}

for (const { path, sourceFile } of EXAMPLE_ROUTE_DEFINITIONS) {
  assert(!originalRoutes.has(path), `Duplicate example route: ${path}`)
  originalRoutes.add(path)
  checkSource("docs/src/pages/examples/" + sourceFile)
}

const nav = new Set(flattenNav().map((item) => item.path))
const profiles = new Map(pages.map((page) => [page.path, page]))
const sectionIds = new Set(sections.map((section) => section.id))
assert.equal(profiles.size, pages.length, "Duplicate handbook page path")
assert.equal(sectionIds.size, sections.length, "Duplicate section ID")
assert.equal(
  new Set(sections.map((section) => section.path)).size,
  sections.length,
  "Duplicate section path"
)

const contractDir = "experiments/semiotic-4/contracts/"
const contracts = readdirSync(resolve(root, contractDir)).filter((name) =>
  name.endsWith(".md")
)
assert.deepEqual(
  nativeGuides.map((page) => page.source).sort(),
  contracts.map((name) => contractDir + name).sort(),
  "Each current experiment contract should have exactly one reference page"
)

// Relative references in the handbook must work from the product checkout.
// Offline studies and proofs use absolute links into the math lab.
for (const file of ["experiments/semiotic-4/README.md", ...nativeGuides.map(page => page.source)]) {
  const source = resolve(root, file)
  marked.walkTokens(marked.lexer(readFileSync(source, "utf8")), token => {
    if (token.type !== "link" || !token.href || token.href.startsWith("/") || token.href.startsWith("#")) return
    const destination = new URL(token.href, pathToFileURL(source))
    if (destination.protocol !== "file:") return
    const path = fileURLToPath(destination)
    assert(path.startsWith(root + sep) && statSync(path, { throwIfNoEntry: false }),
      `Missing local target ${token.href} in ${file}`)
  })
}

const nativePaths = new Set([
  "/v4/frames",
  "/v4/charts/data-table",
  "/v4/examples/chart-choice",
  "/v4/examples/runtime-dashboard",
  "/v4/examples/learning-hierarchy",
  "/v4/examples/the-ferry-paradox",
  "/v4/examples/what-the-stacks-forgot",
  "/v4/quickstart",
  "/v4/status",
  "/v4/report-card",
  ...nativeGuides.map((page) => page.path)
])
for (const page of pages) {
  const { path, title, section, support } = page
  assert(title?.trim(), `Missing handbook title: ${path}`)
  if (path.startsWith("/charts/")) {
    assert.doesNotMatch(path, /^\/charts\/(?:real-?time|streaming)-/i, "Choose a chart name for its visual encoding")
    assert.doesNotMatch(title, /^(?:real[ -]?time|streaming)\b/i, "Arrival mode belongs in the ordinary chart configuration")
  }
  assert(sectionIds.has(section), `Unknown handbook section: ${path}`)
  assert(
    originalRoutes.has(path) || nativePaths.has(path),
    `Catalog entry has no registered page: ${path}`
  )
  if (page.source) checkSource(page.source)
  if (indexPaths.has(path)) continue

  assert(
    ["partial", "planned", "available"].includes(support?.status),
    `Missing implementation status: ${path}`
  )
  if (nativePaths.has(path)) {
    assert.equal(
      support.status,
      "available",
      `Native documentation mislabeled: ${path}`
    )
    continue
  }
  const expected = chartOrFrame(path)
    ? chartSupport[path]
    : getFeatureSupport(path)
  assert(expected, `Missing explicit v4 coverage for archived page: ${path}`)
  assert.deepEqual(
    support,
    expected,
    `Catalog and implementation record disagree: ${path}`
  )
  if (support.status !== "available")
    assert(
      support.remaining?.trim(),
      `Missing scope of v3-only behavior: ${path}`
    )
  if (support.status !== "planned") {
    assert(support.available?.trim(), `Missing supported behavior: ${path}`)
    assert(support.evidence, `Missing implementation evidence: ${path}`)
  }
  if (support.evidence) checkSource(support.evidence)
}

for (const path of archiveOnly) {
  assert(originalRoutes.has(path), "Stale archive exclusion " + path)
  assert(!profiles.has(path), "Archived page in v4 " + path)
}
for (const path of [
  ...nav,
  ...EXAMPLE_ROUTE_DEFINITIONS.map((example) => example.path),
  ...nativePaths
]) {
  if (path === "/" || archiveOnly.has(path)) continue
  const canonical = (chartRedirects[path] ?? playgroundRedirects[path])?.split("#")[0] ?? path
  assert(profiles.has(canonical), `Missing catalog entry: ${canonical}`)
  if (canonical !== path) assert(!profiles.has(path), `Duplicate chart entry: ${path}`)
}
for (const path of [
  ...Object.keys(chartSupport),
  ...Object.keys(featureSupport)
]) {
  assert(
    profiles.has(path),
    `Implementation record has no catalog entry: ${path}`
  )
}
for (const path of originalRoutes) {
  if (archiveOnly.has(path)) continue
  if (chartOrFrame(path)) {
    const canonical = chartAliases[path] ?? chartRedirects[path]?.split("#")[0] ?? path
    assert(
      chartSupport[canonical],
      `Chart or frame route missing implementation coverage: ${path}`
    )
    assert(
      profiles.has(canonical),
      `Chart or frame missing from the handbook: ${path}`
    )
  } else if (path.startsWith("/features/")) {
    assert(
      getFeatureSupport(path),
      `Feature route missing implementation coverage: ${path}`
    )
  }
}

// Check the counts printed in the handbook from the actual Rust classifier.
const experiment = resolve(root, "experiments/semiotic-4")
const charts = buildHandbookFrames(experiment)
const report = buildReportCard(charts)
for (const [name, path] of archiveCharts) {
  assert(!report.charts.some(c => c.href === path || c.v3Names.includes(name)), "Archived chart in report " + name)
}
for (const group of report.groups) {
  assert(pages.some(p => p.path === group.guide), "Missing report guide " + group.guide)
  for (const check of group.checks) statSync(resolve(root, check.evidence))
}
for (const chart of report.charts) {
  assert(pages.some(p => p.path === chart.href), "Missing report page " + chart.href)
  if (chart.fixture) statSync(resolve(root, chart.fixture))
  for (const { evidence } of Object.values(chart.outcomes)) if (evidence) statSync(resolve(root, evidence))
}
const frames = JSON.parse(readFileSync(resolve(experiment, "contracts/frame-vocabulary.json"), "utf8")).frames
const principles = readFileSync(resolve(experiment, "contracts/visual-literacy.md"), "utf8")
const lessons = marked.lexer(principles).find(token => token.type === "table" && token.header[0].text === "Frame")
assert.deepEqual(lessons.rows.map(row => row[0].text).sort(), frames.map(frame => frame.id).sort(),
  "Include one teaching example and encoding check for each semantic frame")
assert.ok(lessons.rows.every(row => row.length === 4 && row.every(cell => cell.text.trim())))
const guide = readFileSync(resolve(experiment, "contracts/frame-combinations.md"), "utf8")
const chapterCharts = new Set(Object.keys(charts).map(path => path.split("#")[0]))
const layerSets = Object.values(charts).map(({ matches }) => {
  const layers = new Map()
  for (const { frame, layers: ids } of matches) {
    for (const id of ids) {
      if (!layers.has(id)) layers.set(id, new Set())
      layers.get(id).add(frame)
    }
  }
  return { layers: [...layers.values()], all: new Set(matches.map(m => m.frame)) }
})
assert.ok(guide.includes(`${layerSets.length} configurations across ${chapterCharts.size} chart types`))
assert.ok(guide.includes(`${layerSets.reduce((n, chart) => n + chart.layers.length, 0)} layers with at least one matching frame`))

function* selections(size, prefix = [], start = 0) {
  if (prefix.length === size) {
    yield prefix
    return
  }
  for (let i = start; i <= frames.length - size + prefix.length; i++) {
    yield* selections(size, [...prefix, frames[i].id], i + 1)
  }
}
const rows = [2, 3, 4].map(size => {
  let total = 0, shared = 0, splitOnly = 0, absent = 0, exact = 0
  for (const selection of selections(size)) {
    const covers = set => selection.every(id => set.has(id))
    const matching = layerSets.filter(chart => covers(chart.all))
    const layers = matching.flatMap(chart => chart.layers.filter(covers))
    total++
    if (layers.length) shared++
    else if (matching.length) splitOnly++
    else absent++
    if (layers.some(layer => layer.size === size)) exact++
  }
  return [size, total, shared, splitOnly, absent, exact]
})
const printed = guide.split(/\r?\n/)
  .filter(line => /^\s*\|(?:\s*\d+\s*\|){6}\s*$/.test(line))
  .map(line => line.trim().slice(1, -1).split("|").map(Number))
assert.deepEqual(printed, rows, "Update the combination counts in the handbook")

// The same drawing demonstrates exact, contained and split readings.
const chord = Object.fromEntries(charts["/charts/chord-diagram"].matches.map(m => [m.frame, m.layers]))
assert.deepEqual(chord.connections, ["ribbons"])
assert.deepEqual(chord.flows, ["ribbons"])
assert.deepEqual(chord.parts, ["outgoing-arcs"])
assert.deepEqual(Object.keys(chord).filter(frame => chord[frame].includes("ribbons")).sort(),
  ["connections", "flows", "measurements"])

console.log(
  `Verified ${profiles.size} handbook entries, ${Object.keys(chartSupport).length} chart and frame assessments, ${Object.keys(featureSupport).length} feature and archive assessments, and ${contracts.length} v4 contracts.`
)
