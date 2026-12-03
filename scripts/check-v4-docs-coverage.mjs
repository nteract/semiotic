// Compare the handbook to the restored router, its navigation and example sources,
// and to the contracts present on this branch. Keep these checks independent of
// the lists the handbook uses to render its pages.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, isAbsolute, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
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
  "/charts/physical-flow-chart": "/charts/packet-flow-chart"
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

const nativePaths = new Set([
  "/v4/frames",
  "/v4/quickstart",
  "/v4/status",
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

for (const path of [
  ...nav,
  ...EXAMPLE_ROUTE_DEFINITIONS.map((example) => example.path),
  ...nativePaths
]) {
  if (path === "/") continue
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

execFileSync(
  process.execPath,
  [
    resolve(root, "experiments/semiotic-4/scripts/audit-frame-combinations.mjs"),
    "--check"
  ],
  { stdio: "inherit" }
)

console.log(
  `Verified ${profiles.size} handbook entries, ${Object.keys(chartSupport).length} chart and frame assessments, ${Object.keys(featureSupport).length} feature and archive assessments, and ${contracts.length} v4 contracts.`
)
