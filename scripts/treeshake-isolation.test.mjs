// Consumer-level tree-shaking gate for the published ESM chunks.
//
// Published chunks merge many modules, so a single module-scope side effect
// (a displayName assignment, top-level plugin registration, an un-annotated
// React factory) retains every chart that shares the chunk. Entry-graph
// budgets cannot see that: they measure whole facades. This test bundles one
// named import from dist the way an application would (esbuild, code
// splitting, tree shaking) and asserts that unrelated charts' component names
// — carried by their `withDisplayName(..., "Name")` initializers and
// `componentName` literals — are absent from the initial-load graph.
//
// Run after `npm run dist:prod`.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { gzipSync } from "node:zlib"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const EXTERNAL = [
  "react",
  "react-dom",
  "react-dom/*",
  "react/*",
  "matter-js",
  "@dimforge/rapier2d-compat",
  "world-atlas",
  "world-atlas/*",
  "roughjs",
  "@chenglou/pretext",
  "topojson-client"
]

test("multi-import size is independent of temporary consumer paths", () => {
  const measure = () => {
    const output = execFileSync(
      process.execPath,
      [join(root, "scripts/check-multi-import-size.mjs"), "--print", "--analyze"],
      { cwd: root, encoding: "utf8" }
    )
    const bytes = output.match(/gzip:.*\((\d+) bytes\)/)?.[1]
    assert.ok(bytes, "the consumer should report a gzip byte count")
    const files = output.match(/ {2}initial output files:\n([\s\S]*?) {2}largest retained inputs:/)?.[1]
    assert.ok(files, "the consumer should report its initial chunk filenames and sizes")
    return { gzipBytes: Number(bytes), files }
  }
  assert.deepEqual(measure(), measure())
})

async function eagerBundle(exportKey, symbol) {
  const filename = resolve(root, pkg.exports[exportKey].import)
  assert.ok(existsSync(filename), `${filename} is missing; run npm run dist:prod`)
  const result = await build({
    stdin: { contents: `export { ${symbol} } from ${JSON.stringify(filename)}`, resolveDir: root },
    absWorkingDir: root,
    bundle: true,
    splitting: true,
    format: "esm",
    outdir: join(root, "node_modules/.cache/semiotic-treeshake-isolation"),
    write: false,
    metafile: true,
    minify: true,
    platform: "browser",
    target: "es2022",
    external: EXTERNAL,
    logLevel: "silent"
  })
  const outputs = result.metafile.outputs
  const textByPath = new Map(result.outputFiles.map((file) => [file.path, file.text]))
  // Dynamically imported chunks are entry points too; select the consumer's.
  const entry = Object.keys(outputs).find((path) => outputs[path].entryPoint === "<stdin>")
  const eager = new Set()
  const pending = [entry]
  while (pending.length > 0) {
    const path = pending.pop()
    if (eager.has(path)) continue
    eager.add(path)
    for (const edge of outputs[path].imports) {
      if (!edge.external && edge.kind === "import-statement") pending.push(edge.path)
    }
  }
  const files = [...eager].map((path) => textByPath.get(resolve(root, path)) ?? "")
  const inputs = new Set()
  for (const path of eager) {
    for (const [input, contribution] of Object.entries(outputs[path].inputs)) {
      if (contribution.bytesInOutput > 0) inputs.add(input)
    }
  }
  return {
    inputs,
    code: files.join("\n"),
    deferredCode: Object.keys(outputs)
      .filter((path) => !eager.has(path))
      .map((path) => textByPath.get(resolve(root, path)) ?? "")
      .join("\n"),
    gzipBytes: files.reduce((sum, text) => sum + gzipSync(text, { level: 9 }).length, 0)
  }
}

test("LineChart defers forecast row generation while forecastExtents is synchronous", async () => {
  const chart = await eagerBundle("./xy", "LineChart")
  const helper = await eagerBundle("./xy", "forecastExtents")
  // Training underlines duplicate the first segment's rows during forecast preparation.
  assert.ok(!chart.code.includes(".trainUnderline"))
  assert.ok(chart.deferredCode.includes(".trainUnderline"))
  assert.ok(helper.code.includes(".trainUnderline"))
  assert.ok(!helper.code.includes("__forecastOpacity"), "extent calculation pulled in overlay styling")
})

test("word-cloud rasterization stays out of ordinary chart consumers", async () => {
  const engineMarker = "getSprite() expects a nonnegative padding"
  for (const [entry, symbol] of [[".", "LineChart"], ["./xy", "Scatterplot"], ["./ordinal", "BarChart"], ["./network", "SankeyDiagram"]]) {
    const bundled = await eagerBundle(entry, symbol)
    assert.ok(!bundled.code.includes(engineMarker), `${entry} eagerly retained d3-cloud`)
    assert.ok(!bundled.deferredCode.includes(engineMarker), `${entry} retained an unused raster chunk`)
  }
  const cloud = await eagerBundle("./wordcloud", "prepareWordCloudLayout")
  assert.ok((cloud.code + cloud.deferredCode).includes(engineMarker), "the dedicated entry must contain its raster engine")
})

test("the CommonJS word-cloud boundary bundles its ESM-only engine", async () => {
  const require = createRequire(import.meta.url)
  const cloud = require(resolve(root, pkg.exports["./wordcloud"].require))
  assert.equal(typeof cloud.WordCloud, "function")
  const fixture = JSON.parse(readFileSync(join(root, "src/components/wordcloud/wordCloud.fixture.json"), "utf8"))
  const React = require("react")
  const { renderToStaticMarkup } = require("react-dom/server")
  for (const api of [cloud, await import(resolve(root, pkg.exports["./wordcloud"].import))]) {
    const html = renderToStaticMarkup(React.createElement(api.WordCloud, { ...fixture.options, layout: fixture.layout }))
    assert.match(html, /class="stream-network-frame"/)
    assert.doesNotMatch(html, /class="stream-wordcloud-frame"/)
    assert.equal((html.match(/data-word-id=/g) ?? []).length, 3)
  }
  const empty = await cloud.prepareWordCloudLayout({ data: [] })
  assert.deepEqual(empty.words, [])
  assert.ok(Object.isFrozen(empty))
  await assert.rejects(cloud.prepareWordCloudLayout({ data: [{ text: "care", value: 1 }] }), { code: "CANVAS_REQUIRED" })
})

test("cold recipe facades do not load the physics simulation", () => {
  for (const key of ["./recipes", "./recipes/core"]) {
    const pending = [resolve(root, pkg.exports[key].import)]
    const seen = new Set()
    while (pending.length) {
      const file = pending.pop()
      if (seen.has(file)) continue
      seen.add(file)
      const code = readFileSync(file, "utf8")
      assert.ok(!/\bworkerSleepTimes\(/.test(code), `${key} retains the physics kernel through ${file}`)
      assert.ok(!/Physics worker motion frame requires/.test(code), `${key} retains the physics store through ${file}`)
      for (const pattern of [
        /from\s*["'](\.?\.?\/[^"']+\.js)["']/g,
        /import\s*["'](\.?\.?\/[^"']+\.js)["']/g
      ]) {
        for (const match of code.matchAll(pattern)) pending.push(resolve(dirname(file), match[1]))
      }
    }
  }
})

test("compositional recipe exports survive both package formats without retaining chart hosts", async () => {
  const require = createRequire(import.meta.url)
  for (const key of ["./recipes", "./recipes/core", "./recipes/react"]) {
    const esm = await import(resolve(root, pkg.exports[key].import))
    const cjs = require(resolve(root, pkg.exports[key].require))
    const symbols = key === "./recipes/react"
      ? ["CompositionalNavigator"]
      : ["prepareCompositionalGraph", "routeCompositionalGraph", "compositionalDagLayout"]
    for (const symbol of symbols) {
      assert.equal(typeof esm[symbol], "function", `${key} ESM: ${symbol}`)
      assert.equal(typeof cjs[symbol], "function", `${key} CJS: ${symbol}`)
    }
  }
  const solver = await eagerBundle("./recipes/core", "routeCompositionalGraph")
  assert.ok(!solver.code.includes("StreamNetworkFrame"))
  assert.ok(!solver.code.includes("CompositionalNavigator"))
  const navigator = await eagerBundle("./recipes/react", "CompositionalNavigator")
  assert.ok(!navigator.code.includes("CAPABILITY_COMPOUND_OPTIMIZE"))
  const waffle = await eagerBundle("./recipes/core", "waffleLayout")
  assert.ok(!waffle.code.includes("CAPABILITY_COMPOUND_OPTIMIZE"))
})

test("chart downloads stay outside the initial public entry graphs", async () => {
  for (const entry of [".", "./ai", "./utils", "./utils/core"]) {
    const { code, deferredCode } = await eagerBundle(entry, "exportChart")
    assert.match(code, /\bimport\(/, `${entry} must retain its deferred export implementation`)
    for (const message of ["No SVG element found in the container", "Failed to create PNG blob"]) {
      assert.ok(!code.includes(message), `${entry} must not eagerly load the chart download implementation`)
      assert.ok(deferredCode.includes(message), `${entry} must retain SVG and PNG downloads in a deferred chunk`)
    }
  }
})

// Published-chunk boundaries for lazily registered built-ins.
//
// A bare frame can load every built-in layout or XY plugin on demand, so that
// code is always reachable from a chart's bundle. It must be reachable only
// through the dynamic import: if a layout shares a published file with code a
// chart needs up front, the application's bundler has to ship the whole file
// eagerly. `publishedChunkAnchors` in scripts/build.mjs gives each layout and
// plugin its own chunk; these cases fail when one is added without an anchor,
// or when a shared helper lands in a layout's chunk and drags it along.
const layoutSource = (name) => `src/components/stream/layouts/${name}LayoutPlugin.ts`
const sceneSource = (name) => `src/components/stream/xySceneBuilders/${name}Scene.ts`
const builtInBoundaryCases = [
  ["./network", "SankeyDiagram", ["force", "chord", "hierarchy", "orbit"].map(layoutSource)],
  ["./network", "ForceDirectedGraph", ["sankey", "chord", "hierarchy", "orbit"].map(layoutSource)],
  ["./network", "ChordDiagram", ["sankey", "force", "hierarchy", "orbit"].map(layoutSource)],
  ["./network", "Treemap", ["sankey", "force", "chord", "orbit"].map(layoutSource)],
  ["./network", "OrbitDiagram", ["sankey", "force", "chord"].map(layoutSource)],
  ["./network", "ProcessSankey", ["sankey", "force", "chord", "hierarchy", "orbit"].map(layoutSource)],
  ["./xy", "LineChart", ["heatmap", "bar", "candlestick", "waterfall"].map(sceneSource)],
  ["./xy", "Scatterplot", ["heatmap", "bar", "candlestick", "waterfall", "area", "line"].map(sceneSource)],
  ["./xy", "Heatmap", ["bar", "candlestick", "waterfall", "area", "line"].map(sceneSource)],
  ["./xy", "CandlestickChart", ["heatmap", "bar", "waterfall", "area", "line"].map(sceneSource)],
  ["./xy", "WaterfallChart", ["heatmap", "bar", "candlestick", "area", "line"].map(sceneSource)]
]

function publishedChunksContaining(sourceModule) {
  const attribution = JSON.parse(readFileSync(join(root, "dist/bundle-inputs.json"), "utf8"))
  return Object.entries(attribution)
    .filter(([, chunk]) => chunk.group === "client-primary" && (chunk.inputs[sourceModule] ?? 0) > 0)
    .map(([file]) => resolve(root, "dist", file))
}

// These cases bundle with Rolldown, the bundler Vite applications ship with
// and the one `npm run check:cold-consumer` measures. esbuild's code
// splitting assigns chunks by file reachability, so it keeps any module that
// is both statically and dynamically imported in the initial load no matter
// how the published files are divided; the esbuild cases above cannot see
// this boundary.
const requireFromVite = createRequire(createRequire(import.meta.url).resolve("vite/package.json"))
async function rolldownEagerBundle(exportKey, symbol) {
  const filename = resolve(root, pkg.exports[exportKey].import)
  assert.ok(existsSync(filename), `${filename} is missing; run npm run dist:prod`)
  const { rolldown } = await import(pathToFileURL(requireFromVite.resolve("rolldown")).href)
  const entryId = "\0semiotic-boundary-entry"
  const bundle = await rolldown({
    cwd: root,
    input: entryId,
    external: (id) => EXTERNAL.some((name) => (name.endsWith("/*") ? id.startsWith(name.slice(0, -1)) : id === name || id.startsWith(`${name}/`))),
    platform: "browser",
    treeshake: true,
    logLevel: "silent",
    plugins: [
      {
        name: "boundary-entry",
        resolveId: (id) => (id === entryId ? id : null),
        load: (id) => (id === entryId ? `export { ${symbol} } from ${JSON.stringify(filename)}` : null)
      }
    ]
  })
  const { output } = await bundle.generate({ format: "esm", minify: true })
  await bundle.close()
  const chunks = output.filter((item) => item.type === "chunk")
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const eager = new Set()
  const pending = [chunks.find((chunk) => chunk.isEntry).fileName]
  while (pending.length > 0) {
    const name = pending.pop()
    if (eager.has(name) || !byName.has(name)) continue
    eager.add(name)
    pending.push(...byName.get(name).imports)
  }
  const modules = new Set()
  for (const name of eager) {
    for (const [id, module] of Object.entries(byName.get(name).modules)) {
      if (module.renderedLength > 0) modules.add(id)
    }
  }
  return { modules, code: [...eager].map((name) => byName.get(name).code).join("\n") }
}

async function rolldownEagerModules(exportKey, symbol) {
  return (await rolldownEagerBundle(exportKey, symbol)).modules
}

test("a tick formatter leaves out evidence hashing and aesthetic profiles", async () => {
  for (const bundle of [eagerBundle, rolldownEagerBundle]) {
    const { code } = await bundle("./utils/core", "smartTickFormat")
    assert.match(code, /toPrecision/)
    assert.doesNotMatch(code, /Math\.cbrt\(/, "retained the SHA-256 constant generator")
    assert.doesNotMatch(code, /Semiotic balanced|mark-scaffold-hierarchy/)
  }
})

test("circle annotations do not eagerly load the D3 hierarchy bundle", async () => {
  const retainsHierarchy = (modules) => [...modules].some((id) =>
    id.replaceAll("\\", "/").includes("/node_modules/d3-hierarchy/")
  )
  for (const [entry, symbol] of [
    [".", "LineChart"], ["./xy", "LineChart"], ["./line", "LineChart"],
    ["./ordinal", "BarChart"], ["./network", "SankeyDiagram"],
    ["./network/zoom", "ZoomableNetworkCustomChart"], ["./atlas", "MotifBraidChart"],
    ["./realtime", "RealtimeLineChart"], ["./physics", "GaltonBoardChart"],
    ["./geo", "ChoroplethMap"], ["./wordcloud", "WordCloud"]
  ]) {
    assert.equal(retainsHierarchy(await rolldownEagerModules(entry, symbol)), false,
      `${entry} ${symbol} eagerly retains d3-hierarchy through shared annotations`)
  }
  assert.equal(retainsHierarchy(await rolldownEagerModules("./network", "Treemap")), true,
    "hierarchy charts must still retain their actual D3 layout")
})

for (const [exportKey, symbol, lazySources] of builtInBoundaryCases) {
  test(`semiotic${exportKey.slice(1)} ${symbol} loads other built-ins only on demand`, async () => {
    const eagerModules = await rolldownEagerModules(exportKey, symbol)
    assert.ok(eagerModules.size > 0, `${symbol} produced an empty initial load`)
    const eagerlyLoaded = []
    for (const sourceModule of lazySources) {
      const chunks = publishedChunksContaining(sourceModule)
      assert.ok(chunks.length > 0, `${sourceModule} is missing from dist/bundle-inputs.json`)
      if (chunks.some((chunk) => eagerModules.has(chunk))) eagerlyLoaded.push(sourceModule)
    }
    assert.deepEqual(eagerlyLoaded, [], `${symbol} eagerly loads ${eagerlyLoaded.join(", ")}`)
  })
}

// On-demand engines. Ordinal transitions and intros, and network intros, only
// run for a chart that sets `animate`, so they load through a dynamic import.
// A value one of them takes from a module the chart needs up front would be
// hoisted there, and a helper only they use would drag its chunk into the
// initial load; either way the module shows up among the eager ones here.
const engineSource = (name) => `src/components/stream/${name}.ts`
const ordinalEngine = ["ordinalTransitions", "ordinalIntro", "introPlan"].map(engineSource)
const networkEngine = ["networkIntro", "introPlan"].map(engineSource)
const lazyEngineCases = [
  ["./ordinal", "BarChart", ordinalEngine],
  ["./ordinal", "PieChart", ordinalEngine],
  ["./network", "SankeyDiagram", networkEngine],
  ["./network", "Treemap", networkEngine]
]

for (const [exportKey, symbol, lazySources] of lazyEngineCases) {
  test(`semiotic${exportKey.slice(1)} ${symbol} loads its animation engine only on demand`, async () => {
    const eagerModules = await rolldownEagerModules(exportKey, symbol)
    assert.ok(eagerModules.size > 0, `${symbol} produced an empty initial load`)
    const eagerlyLoaded = []
    for (const sourceModule of lazySources) {
      const chunks = publishedChunksContaining(sourceModule)
      assert.ok(chunks.length > 0, `${sourceModule} is missing from dist/bundle-inputs.json`)
      if (chunks.some((chunk) => eagerModules.has(chunk))) eagerlyLoaded.push(sourceModule)
    }
    assert.deepEqual(eagerlyLoaded, [], `${symbol} eagerly loads ${eagerlyLoaded.join(", ")}`)
  })
}

const cases = [
  {
    exportKey: "./network",
    symbol: "SankeyDiagram",
    absent: ["ForceDirectedGraph", "ChordDiagram", "TreeDiagram", "OrbitDiagram", "ProcessSankey", "StreamXYFrame"]
  },
  {
    exportKey: "./physics",
    symbol: "GaltonBoardChart",
    absent: ["StreamXYFrame", "PacketFlowChart", "CrucibleChart", "GauntletChart"],
    // Envelope annotations fall back to linear for natural curves. Sharing
    // their resolver must not retain the unused curve algorithm here.
    absentInputs: ["node_modules/d3-shape/src/curve/natural.js"],
    // The shared pipeline store must not pull the EventDrop live runtime or the
    // emitter schedule into charts that never configure them.
    absentText: ["Changing live windows.size", "Missing emitter template", "Live EventDrop requires a finite event time"]
  },
  {
    exportKey: "./ordinal",
    symbol: "BarChart",
    absent: ["PieChart", "SwarmPlot", "ViolinPlot", "GaugeChart", "StreamXYFrame"]
  },
  {
    exportKey: "./xy",
    symbol: "Scatterplot",
    absent: ["LineChart", "Heatmap", "CandlestickChart", "WaterfallChart", "BubbleChart"]
  },
  {
    exportKey: ".",
    symbol: "LineChart",
    presentInputs: ["node_modules/d3-shape/src/curve/natural.js"],
    absent: ["BarChart", "SankeyDiagram", "StreamNetworkFrame", "StreamOrdinalFrame", "StreamGeoFrame"]
  },
  {
    exportKey: "./geo",
    symbol: "ChoroplethMap",
    absent: ["ProportionalSymbolMap", "FlowMap", "DistanceCartogram"]
  },
  {
    exportKey: "./ai",
    symbol: "suggestCharts",
    selfNamed: false,
    absent: ["StreamXYFrame", "StreamOrdinalFrame", "StreamNetworkFrame", "StreamGeoFrame"],
    // The chart-free recommender (about 40 KiB via semiotic/ai/core) must not
    // grow a chart runtime when imported from the HOC catalog entry.
    maxGzipKiB: 120
  }
]

for (const { exportKey, symbol, absent, absentText = [], absentInputs = [], presentInputs = [], maxGzipKiB, selfNamed = true } of cases) {
  test(`${exportKey === "." ? "semiotic" : `semiotic${exportKey.slice(1)}`} ${symbol} retains no unrelated charts`, async () => {
    const { code, gzipBytes, inputs } = await eagerBundle(exportKey, symbol)
    // Boolean asserts keep a failure message readable instead of dumping the bundle.
    if (selfNamed) assert.ok(new RegExp(`["']${symbol}["']`).test(code), `${symbol} itself should be named in its bundle`)
    const retained = absent.filter((name) => new RegExp(`["']${name}["']`).test(code))
    assert.deepEqual(retained, [], `${symbol} retained unrelated charts: ${retained.join(", ")}`)
    const retainedText = absentText.filter((text) => code.includes(text))
    assert.deepEqual(retainedText, [], `${symbol} retained unrelated runtime code: ${retainedText.join(", ")}`)
    for (const input of absentInputs) assert.ok(!inputs.has(input), `${symbol} retained unused ${input}`)
    for (const input of presentInputs) assert.ok(inputs.has(input), `${symbol} dropped supported ${input}`)
    if (maxGzipKiB != null) {
      assert.ok(gzipBytes <= maxGzipKiB * 1024, `${symbol} initial load is ${(gzipBytes / 1024).toFixed(1)} KiB gzip`)
    }
  })
}
