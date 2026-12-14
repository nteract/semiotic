#!/usr/bin/env node
/**
 * Check SSR alignment — verifies that serverChartConfigs.ts covers all HOC
 * chart types, that key props are threaded through, AND that every scene-node
 * type emitted by a canvas scene builder has a matching SVG converter case.
 *
 * The third check is the load-bearing one: client renders via canvas (using
 * scene builders + canvas renderers); server renders via `SceneToSVG*.tsx`
 * which converts the same scene-node values to SVG. If a new node type lands
 * on canvas without a corresponding case in `*SceneNodeToSVG`, server renders
 * silently drop those marks. The bar `gradientFill` near-miss in 3.4.2 was
 * exactly this class of bug — caught by the developer who shipped it; the
 * next contributor needs the safety net.
 *
 * Fails CI if:
 * 1. An HOC chart exists but has no SSR config entry
 * 2. An SSR config entry references a chart that doesn't exist as an HOC
 * 3. Checked key props (currently oSort and cornerRadius) are missing from
 *    SSR configs for charts that support them
 * 4. A scene builder emits a `type: "X"` value that no `*SceneNodeToSVG`
 *    converter handles (canvas-only rendering — SSR drops the mark silently)
 * 5. A `*SceneNodeToSVG` converter has a `case "X":` for a node type no
 *    scene builder ever emits (dead SVG branch — usually means the scene
 *    type was renamed/removed and the SVG side wasn't updated)
 * 6. Reviewed server-prop coverage is stale/invalid or a new supported prop
 *    has no explicit classification (behavior runs in the ordinary unit lane)
 *
 * Usage:
 *   node scripts/check-ssr-alignment.js
 *
 * Tests can override the XY serializer with a temporary implementation via:
 *   SEMIOTIC_SCENE_TO_SVG=/tmp/SceneToSVGXY.tsx node scripts/check-ssr-alignment.js
 * The XY scene-type source can likewise be replaced via SEMIOTIC_SCENE_TYPES.
 */

const fs = require("fs")
const path = require("path")
const ts = require("typescript")
const { spawnSync } = require("node:child_process")
const { readRegistryKeys } = require("./lib/registry-source.cjs")

const ROOT = path.resolve(__dirname, "..")
const CHARTS_DIR = path.join(ROOT, "src/components/charts")
const SSR_CONFIGS = path.join(ROOT, "src/components/server/serverChartConfigs.ts")
const AI_SCHEMA = path.join(ROOT, "ai/schema.json")
const CHART_SPECS_INDEX = path.join(ROOT, "src/components/charts/shared/chartSpecs.ts")
const CHART_SHARED_DIR = path.join(ROOT, "src/components/charts/shared")

// ── 1. Discover HOC chart names ────────────────────────────────────────

const HOC_DIRS = ["xy", "ordinal", "network", "geo", "physics", "custom", "realtime", "wordcloud"]
const hocsOnDisk = new Set()
const namedHocCandidates = new Set()

for (const dir of HOC_DIRS) {
  const fullDir = path.join(CHARTS_DIR, dir)
  if (!fs.existsSync(fullDir)) continue
  for (const file of fs.readdirSync(fullDir)) {
    if (file.endsWith(".test.tsx") || file.endsWith(".test.ts")) continue
    if (file === "index.ts" || file === "index.tsx") continue
    if (!file.endsWith(".tsx")) continue
    const name = file.replace(".tsx", "")
    // Chart components are PascalCase by convention; camelCase `.tsx` files
    // sitting alongside them (e.g. shared JSX helpers like physicsHocUtils)
    // are not chart HOCs and shouldn't be scanned for SSR/validation entries.
    if (!/^[A-Z]/.test(name)) continue
    hocsOnDisk.add(name)

    // A source module can intentionally expose more than one related HOC
    // (RealtimeHistogram also declares its bounded TemporalHistogram sibling).
    // Record named PascalCase value exports here and reconcile them against
    // the canonical chart-spec registry below, which filters aliases/helpers.
    const source = fs.readFileSync(path.join(fullDir, file), "utf8")
    const namedExportRegex = /^export\s+(?:const|function)\s+([A-Z]\w+)/gm
    let exportMatch
    while ((exportMatch = namedExportRegex.exec(source))) {
      namedHocCandidates.add(exportMatch[1])
    }
  }
}

// Prepared Atlas readers live with their layouts and are published through a
// dedicated entry. Discover its chart exports so the same registry checks
// apply without treating helpers such as DependencyMatrix as standalone charts.
const atlasEntry = path.join(ROOT, "src/components/semiotic-atlas.ts")
const atlasSource = fs.readFileSync(atlasEntry, "utf8")
for (const exportMatch of atlasSource.matchAll(
  /export\s*\{\s*(\w+Chart)\s*\}\s*from\s*"([^"]+)"/g
)) {
  const chartSource = path.resolve(path.dirname(atlasEntry), `${exportMatch[2]}.tsx`)
  if (fs.existsSync(chartSource)) hocsOnDisk.add(exportMatch[1])
}

// ── 2. Extract SSR config chart names ──────────────────────────────────

const ssrNames = readRegistryKeys(SSR_CONFIGS, "CHART_CONFIGS")

// Portable recipes are schema-visible server-renderable layouts hosted by
// ChartRecipe rather than one-file-per-chart HOCs under src/components/charts.
const recipeNames = new Set(
  JSON.parse(fs.readFileSync(AI_SCHEMA, "utf8")).tools
    .filter((tool) => tool.function["x-semiotic-kind"] === "recipe")
    .map((tool) => tool.function.name)
)

// ── 3. Extract validation map chart names ──────────────────────────────
//
// VALIDATION_MAP is generated from CHART_SPECS. Walk the family source
// registry instead of parsing generated runtime data so this alignment gate
// reports the canonical chart catalog directly.

const chartSpecsIndexSource = fs.readFileSync(CHART_SPECS_INDEX, "utf8")
const validationNames = new Set()
const specFileRegex = /from\s+"\.\/(chartSpecs\w+)"/g
let match
while ((match = specFileRegex.exec(chartSpecsIndexSource))) {
  const specFile = path.join(CHART_SHARED_DIR, `${match[1]}.ts`)
  if (!fs.existsSync(specFile)) continue
  const specSource = fs.readFileSync(specFile, "utf8")
  const keyRegex = /^\s+(\w+):\s*\{/gm
  let keyMatch
  while ((keyMatch = keyRegex.exec(specSource))) {
    if (/^[A-Z]/.test(keyMatch[1])) {
      validationNames.add(keyMatch[1])
    }
  }
}

for (const candidate of namedHocCandidates) {
  if (validationNames.has(candidate)) hocsOnDisk.add(candidate)
}

// ── 4. Charts that are intentionally SSR-excluded ──────────────────────

const SSR_EXCLUDED = new Set([
  // Realtime-only charts — no static representation (TemporalHistogram is static)
  "RealtimeLineChart", "RealtimeHistogram", "RealtimeSwarmChart",
  "RealtimeWaterfallChart", "RealtimeHeatmap",
])

const VALIDATION_EXCLUDED = new Set([
  // Custom-layout escape hatches are public HOCs with SSR configs, but they
  // are intentionally not in CHART_SPECS / validationMap because their
  // required `layout` function and recipe-specific `layoutConfig` are not
  // statically describable by the chart-spec registry.
  "XYCustomChart", "OrdinalCustomChart", "NetworkCustomChart", "GeoCustomChart",
  "PhysicsCustomChart",
])

// ── 5. Check alignment ────────────────────────────────────────────────

const errors = []

// HOCs missing from SSR
for (const hoc of hocsOnDisk) {
  if (SSR_EXCLUDED.has(hoc)) continue
  if (!ssrNames.has(hoc)) {
    errors.push(`HOC "${hoc}" exists in src/components/charts/ but has no SSR config in serverChartConfigs.ts`)
  }
}

// SSR configs referencing non-existent HOCs
for (const name of ssrNames) {
  if (!hocsOnDisk.has(name) && !recipeNames.has(name) && name !== "Sparkline") {
    // Sparkline is SSR-only, not an HOC
    errors.push(`SSR config "${name}" has no matching HOC in the chart families or public Atlas entry`)
  }
}

// Validation map missing entries for HOCs
for (const hoc of hocsOnDisk) {
  if (VALIDATION_EXCLUDED.has(hoc)) continue
  if (!validationNames.has(hoc)) {
    errors.push(`HOC "${hoc}" missing from validationMap.ts (validateProps won't recognize it)`)
  }
}

// ── 6. Reviewed prop coverage and legacy wiring sanity checks ──────────

// This source-only inventory never imports a renderer. Its contract IDs are
// executed in the ordinary Vitest lane; text mentions below earn no coverage.
const coverage = spawnSync(
  process.execPath,
  ["--import", "tsx", path.join(ROOT, "scripts/check-server-prop-coverage.ts")],
  { cwd: ROOT, encoding: "utf8" }
)
if (coverage.stdout) process.stdout.write(coverage.stdout)
if (coverage.stderr) process.stderr.write(coverage.stderr)
if (coverage.status !== 0) {
  errors.push(
    `Server prop coverage inventory failed${coverage.error ? `: ${coverage.error.message}` : " (see diagnostics above)"}`
  )
}

// Props that should be threaded on the SSR path when they exist on the HOC.
// Retain these legacy wiring checks, but add new protection through explicit
// observable contracts in consumer-contracts/server-props.ts. A substring
// here cannot prove that a chart actually honors the prop.
//
// Family configs live in serverChartConfigs{XY,Ordinal,Network,...}.ts; the
// registry only re-exports them. Scan family sources + optional extras
// (staticXY, renderToStaticSVG) rather than the thin registry file.
const SERVER_DIR = path.join(ROOT, "src/components/server")
const FAMILY_CONFIG_SOURCES = [
  "serverChartConfigsXY.ts",
  "serverChartConfigsOrdinal.ts",
  "serverChartConfigsNetwork.ts",
  "serverChartConfigsNetworkChord.ts",
  "serverChartConfigNetworkStyles.ts",
  "serverChartConfigsNetworkHierarchy.ts",
  "serverChartConfigsGeo.ts",
  "serverChartConfigsPhysics.ts",
  "serverChartConfigsCustom.ts",
  "serverChartConfigsAtlas.ts",
  "staticXY.tsx",
  "staticOrdinal.tsx",
  "staticNetwork.tsx",
  "renderToStaticSVG.tsx",
].map((f) => path.join(SERVER_DIR, f))

const familySourceCorpus = FAMILY_CONFIG_SOURCES
  .filter((f) => fs.existsSync(f))
  .map((f) => fs.readFileSync(f, "utf8"))
  .join("\n\n")

const PROP_CHECKS = [
  { prop: "oSort", charts: ["BarChart", "StackedBarChart", "GroupedBarChart"], label: "sort/oSort", alts: ["rest.sort", "oSort"] },
  { prop: "cornerRadius", charts: ["PieChart", "DonutChart"], label: "cornerRadius" },
  // StackedArea streamgraph/silhouette — without baseline SSR always paints zero.
  { prop: "baseline", charts: ["StackedAreaChart"], label: "baseline", alts: ["rest.baseline", "props.baseline"] },
  // BoxPlot outliers toggle
  { prop: "showOutliers", charts: ["BoxPlot"], label: "showOutliers", alts: ["rest.showOutliers"] },
  // Hierarchy labels require nodeLabel (showLabels alone is insufficient)
  { prop: "nodeLabel", charts: ["Treemap", "CirclePack", "TreeDiagram"], label: "nodeLabel", alts: ["rest.nodeLabel", "nodeLabel:"] },
  // Network styleRules (ForceDirected + Sankey + Chord)
  { prop: "styleRules", charts: ["ForceDirectedGraph", "SankeyDiagram", "ChordDiagram"], label: "styleRules", alts: ["rest.styleRules"] },
  // renderChart top-level auto-place (COMMON_FRAME_PROP_KEYS)
  { prop: "autoPlaceAnnotations", charts: ["BarChart"], label: "autoPlaceAnnotations", global: true },
  // LineChart series features (forecast/anomaly/gap/directLabel)
  { prop: "forecast", charts: ["LineChart"], label: "forecast", alts: ["rest.forecast", "prepareLineSeriesForSsr"] },
  { prop: "gapStrategy", charts: ["LineChart"], label: "gapStrategy", alts: ["rest.gapStrategy", "prepareLineSeriesForSsr"] },
  { prop: "directLabel", charts: ["LineChart"], label: "directLabel", alts: ["rest.directLabel", "prepareLineSeriesForSsr"] },
]

for (const { prop, charts, label, alts, global } of PROP_CHECKS) {
  const needles = [prop, `rest.${prop}`, `props.${prop}`, ...(alts || [])]
  if (global) {
    // Prop must appear in the corpus (e.g. COMMON_FRAME_PROP_KEYS list).
    if (!needles.some((n) => familySourceCorpus.includes(n))) {
      errors.push(`SSR path is missing "${label}" prop threading (expected in renderToStaticSVG/COMMON_FRAME_PROP_KEYS or family configs)`)
    }
    continue
  }
  for (const chart of charts) {
    if (!ssrNames.has(chart)) continue
    // Locate the exported config const by camelCase name convention, e.g.
    // StackedAreaChart → stackedAreaChart, BoxPlot → boxPlot.
    const camel = chart.charAt(0).toLowerCase() + chart.slice(1)
    const exportRe = new RegExp(`export const ${camel}\\s*:\\s*ChartConfig[\\s\\S]*?^}`, "m")
    const match = familySourceCorpus.match(exportRe)
    // Fall back: any block that mentions the chart name heavily.
    let block = match ? match[0] : familySourceCorpus
    // Flow charts pass the full rest object to the same style resolver.
    // Check the call site and the helper body, not an unrelated family.
    if (/\bflowStyles\("(sankey|chord)",\s*colorBy,\s*colorScheme,\s*common,\s*rest\)/.test(block)) {
      block += familySourceCorpus.match(/^export function flowStyles\([\s\S]*?^}/m)?.[0] ?? ""
    }
    if (!needles.some((n) => block.includes(n))) {
      errors.push(`SSR config for "${chart}" is missing "${label}" prop threading`)
    }
  }
}

// ── 7. Scene type ↔ SceneToSVG parity ──────────────────────────────────
//
// The contract: every `type: "X"` discriminant in a frame's scene-node union
// must have a matching `case "X":` branch in the corresponding
// `*SceneNodeToSVG` converter, and vice versa. Drift in either direction is
// a bug — canvas-only types render blank under SSR; SVG-only branches are
// dead code or rename leftovers.
//
// Source of truth: the four scene-node type-union files. Each frame's union
// (e.g. `OrdinalSceneNode = | RectSceneNode | PointSceneNode | …`) names its
// member interfaces; each interface body declares its `type: "X"` literal.
// We parse those, not the scene-builder files, because most builders call
// shared helpers (`buildLineNode`, `buildRectNode` in SceneGraph.ts) where
// the literal lives — the union is the only single point of truth.

const STREAM_DIR = path.join(ROOT, "src/components/stream")
// Scan the same leaf implementations used by the runtime. SceneToSVG.tsx is
// only a compatibility facade and has no converter bodies to inspect.
const FRAMES = {
  xy:      { typesFile: "types.ts",        unionName: "SceneNode",        svgFn: "xySceneNodeToSVG",      svgFile: "SceneToSVGXY.tsx" },
  ordinal: { typesFile: "ordinalTypes.ts", unionName: "OrdinalSceneNode", svgFn: "ordinalSceneNodeToSVG", svgFile: "SceneToSVGOrdinal.tsx" },
  network: { typesFile: "networkSceneTypes.ts", unionName: "NetworkSceneNode", svgFn: "networkSceneNodeToSVG", svgFile: "SceneToSVGNetwork.tsx" },
  geo:     { typesFile: "geoTypes.ts",     unionName: "GeoSceneNode",     svgFn: "geoSceneNodeToSVG",     svgFile: "SceneToSVGGeo.tsx" },
}

// Type-discriminant strings that legitimately appear on one side only.
// Each entry needs a one-line justification.
const PARITY_EXCEPTIONS = {
  // canvas-only (no SSR equivalent yet) — none currently.
  canvasOnly: new Set([]),
  // SVG-only — case branches that aren't scene-node `type` discriminants.
  svgOnly: new Set([
    // "top" / "bottom" / "left" / "right" are `roundedEdge` discriminator
    // values inside the ordinal rect branch's inner `switch (roundedEdge)`,
    // not top-level scene types. The case-label parser walks the whole
    // function body so it picks them up; this exemption tells the parity
    // check to ignore them. Network edge sub-types (`bezier` / `curved` /
    // `ribbon`) live in `networkSceneEdgeToSVG`, which the parity pass does
    // not parse today — if/when edge parity is added, those will need
    // separate handling, not a one-sided exception here.
    "top", "bottom", "left", "right",
  ]),
}

/** Type-files that hold scene-node interfaces, indexed by unqualified file name. */
const TYPES_FILES = [...Object.values(FRAMES).map(f => f.typesFile), "textScene.tsx"]

function sceneTypesPath(file) {
  return file === FRAMES.xy.typesFile && process.env.SEMIOTIC_SCENE_TYPES
    ? path.resolve(process.env.SEMIOTIC_SCENE_TYPES)
    : path.join(STREAM_DIR, file)
}

/**
 * Build a global map of `interfaceName → type-discriminant string` by
 * scanning every scene-node interface across all four type files. Cross-
 * frame reuse (e.g. ordinal's union references PointSceneNode declared in
 * types.ts) resolves through this map.
 */
function buildInterfaceTypeMap() {
  const map = new Map()
  for (const file of TYPES_FILES) {
    const src = fs.readFileSync(sceneTypesPath(file), "utf8")
    // Match `export interface NAME { ... type: "X" ... }` non-greedily on
    // the body — the [^}]* prevents bleeding into the next interface.
    const re = /export\s+interface\s+(\w+(?:Node|Edge))(?:\s+extends\s+[^{]+)?\s*\{[^}]*?\btype:\s*"(\w+)"/gs
    let m
    while ((m = re.exec(src))) {
      map.set(m[1], m[2])
    }
  }
  return map
}

/** Parse the named union to a list of member interface names. */
function extractUnionMembers(source, unionName) {
  // Whitespace, comments, parentheses and EOF do not delimit a TypeScript
  // union. Read its syntax so a formatting change cannot erase scene types
  // or make names mentioned only in comments look like emitted marks.
  const file = ts.createSourceFile("scene-types.ts", source, ts.ScriptTarget.Latest, true)
  const alias = file.statements.find(
    (statement) => ts.isTypeAliasDeclaration(statement) && statement.name.text === unionName
  )
  if (!alias) return []
  function members(type) {
    if (ts.isParenthesizedTypeNode(type)) return members(type.type)
    if (ts.isUnionTypeNode(type)) return type.types.flatMap(members)
    if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) return [type.typeName.text]
    throw new Error(`Unsupported scene union member in ${unionName}: ${type.getText(file)}`)
  }
  return members(alias.type)
}

/** Return a named function body, including its outer braces. */
function extractFunctionBody(source, functionName) {
  const declRe = new RegExp(`(?:export\\s+)?function\\s+${functionName}\\b`, "g")
  const declMatch = declRe.exec(source)
  if (!declMatch) return null
  // Brace-balance walk from the start of the function body.
  let i = source.indexOf("{", declMatch.index)
  if (i < 0) return null
  let depth = 0
  const start = i
  for (; i < source.length; i++) {
    if (source[i] === "{") depth++
    else if (source[i] === "}") {
      depth--
      if (depth === 0) break
    }
  }
  return source.slice(start, i + 1)
}

/**
 * Extract every `case "X":` literal in a converter.
 *
 * Cursor-preserving wrappers keep the public converter small and delegate its
 * switch to a `${functionName}Mark` helper. Scan both bodies explicitly so the
 * parity gate continues to inspect the actual conversion logic instead of
 * reporting every scene type missing merely because presentation was wrapped.
 * If that helper is renamed or removed, the empty handled set fails closed.
 */
function extractCaseLabels(source, functionName) {
  const cases = new Set()
  const caseRe = /\bcase\s+"(\w+)":/g
  for (const candidate of [functionName, `${functionName}Mark`]) {
    const body = extractFunctionBody(source, candidate)
    if (!body) continue
    let cm
    while ((cm = caseRe.exec(body))) cases.add(cm[1])
  }
  return cases
}

console.log("\n[scene parity] checking each frame's canvas ↔ SVG type coverage")

const interfaceToType = buildInterfaceTypeMap()

for (const [frame, { typesFile, unionName, svgFn, svgFile }] of Object.entries(FRAMES)) {
  // The test override replaces the XY implementation, never supplements it:
  // scanning both copies could let the real source mask a mutated fixture.
  const svgPath = frame === "xy" && process.env.SEMIOTIC_SCENE_TO_SVG
    ? path.resolve(process.env.SEMIOTIC_SCENE_TO_SVG)
    : path.join(STREAM_DIR, svgFile)
  const sceneToSvgSrc = fs.readFileSync(svgPath, "utf8")
  const typesPath = sceneTypesPath(typesFile)
  const typesSrc = fs.readFileSync(typesPath, "utf8")

  const memberNames = extractUnionMembers(typesSrc, unionName)
  if (memberNames.length === 0) {
    errors.push(`${frame}: scene union "${unionName}" has no resolvable members in ${typesPath}`)
  }
  const emitted = new Set()
  for (const memberName of memberNames) {
    const t = interfaceToType.get(memberName)
    if (t) emitted.add(t)
    else {
      errors.push(`${frame}: union member "${memberName}" has no resolvable type discriminant — scene coverage cannot be verified`)
    }
  }

  const handled = extractCaseLabels(sceneToSvgSrc, svgFn)

  // Canvas-only drift — emitted by a scene builder, not handled in SVG
  for (const type of emitted) {
    if (PARITY_EXCEPTIONS.canvasOnly.has(type)) continue
    if (!handled.has(type)) {
      errors.push(`Scene type "${type}" is part of the ${frame} ${unionName} union but ${svgFn} has no \`case "${type}":\` branch — SSR will drop these marks. Add a branch in src/components/stream/${svgFile}, or list the type in PARITY_EXCEPTIONS.canvasOnly with justification.`)
    }
  }

  // SVG-only drift — handled in SVG, not emitted by any builder
  for (const type of handled) {
    if (PARITY_EXCEPTIONS.svgOnly.has(type)) continue
    if (!emitted.has(type)) {
      errors.push(`${svgFn} has a \`case "${type}":\` branch but no scene-node interface in the ${frame} ${unionName} union declares \`type: "${type}"\` — likely dead code. Remove the case, or list the type in PARITY_EXCEPTIONS.svgOnly with justification.`)
    }
  }

  console.log(`  ${frame}: ${emitted.size} emitted / ${handled.size} handled (${[...emitted].sort().join(", ")})`)
}

// ── 8. Report ──────────────────────────────────────────────────────────

if (errors.length > 0) {
  console.error("\nSSR Alignment Check FAILED:\n")
  for (const err of errors) {
    console.error(`  ✗ ${err}`)
  }
  console.error(`\n${errors.length} issue(s) found.`)
  console.error("Fix the reported registry/SceneToSVG implementation or coverage metadata (consumer-contracts/README.md).")
  process.exit(1)
} else {
  console.log("\n✅ SSR alignment check passed")
  console.log(`   ${hocsOnDisk.size} HOC charts on disk`)
  console.log(`   ${ssrNames.size} SSR configs, including ${recipeNames.size} schema-visible recipe(s) (+ ${SSR_EXCLUDED.size} intentionally excluded)`)
  console.log(`   ${validationNames.size} validation map entries`)
}
