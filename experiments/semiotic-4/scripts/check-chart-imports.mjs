// A page carries the charts it imports, and not the rest.
//
// Each import below is bundled alone, as an application's bundler would do it, and
// the modules that reached the bundle are read back. A solver chart must not bring
// the map code. A plot must not bring what only a network uses. A helper must bring
// nothing but itself. One React or Vue component must not bring the other charts.
//
// The brush and the animation player are fetched when a request asks for them, so
// each import is bundled a second time the way a bundler splits it, and what
// arrives with the chart is read apart from what arrives later.
//
// Angular's own compiler decides what an application keeps, so its components are
// read as source in tooling/adapter-charts.test.mts and are not bundled here.
//
// Build first: packages/layout-feed, which also builds the shared package it imports. Needs esbuild on the module path.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

const require = createRequire(import.meta.url)
const esbuild = require("esbuild")
const packages = fileURLToPath(new URL("../packages/", import.meta.url))
const feeds = packages + "layout-feed/"

const settings = (code, resolveDir, loader) => ({ stdin: { contents: code, resolveDir, loader }, bundle: true, minify: true,
  format: "esm", write: false, metafile: true, platform: "browser", logLevel: "silent", external: ["react", "vue"],
  alias: { "@semiotic-experiment/chart-feeds/framework": feeds + "framework.mjs" } })

/** The modules an output kept, as paths under `packages/`. */
const kept = output => Object.entries(output.inputs).filter(([, input]) => input.bytesInOutput > 0)
  .map(([file]) => file.replace(/^.*\/packages\//, "").replace(/^packages\//, "")).filter(file => file !== "<stdin>")

/** Bundle some source and report its size and the modules it kept. */
async function carried(code, resolveDir = feeds, loader = "js") {
  const result = await esbuild.build(settings(code, resolveDir, loader))
  const [output] = Object.values(result.metafile.outputs)
  const bytes = result.outputFiles[0].contents
  return { modules: kept(output), min: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length }
}

/** Bundle some source in chunks and report what is fetched with it, and what waits for a later request. */
async function fetched(code, resolveDir = feeds, loader = "js") {
  const { metafile: { outputs } } = await esbuild.build({ ...settings(code, resolveDir, loader), splitting: true, outdir: "/chunks" })
  // Each chunk fetched on request is an entry of its own. The import under test is the one bundled from this source.
  const first = new Set(Object.keys(outputs).filter(file => outputs[file].entryPoint === "<stdin>"))
  assert.equal(first.size, 1)
  // A chunk the entry imports with a statement arrives with it. A framework's own package is not a chunk.
  for (const file of first) for (const { path, kind } of outputs[file].imports) if (kind === "import-statement" && outputs[path]) first.add(path)
  const rest = Object.keys(outputs).filter(file => !first.has(file))
  return {
    first: [...first].flatMap(file => kept(outputs[file])),
    later: rest.flatMap(file => kept(outputs[file])),
    min: [...first].reduce((sum, file) => sum + outputs[file].bytes, 0)
  }
}

const one = (name, from = "./index.mjs") => `import { ${name} } from "${from}"\nglobalThis.kept = ${name}`
const adapter = name => [one(name, "./charts.ts"), "ts"]

// What only some charts use. Each is named for the module that holds it.
const map = /layout-feed\/geo-/
const networkOnly = /layout-feed\/(network-perspective|network-placement|network-scene|move-nodes)\.mjs$/
// Panning and zooming, which a map and a network have and a plot has not.
const travel = /layout-feed\/navigate-plot\.mjs$/
const solverMounts = /layout-feed\/solver-mounts\.mjs$/
const drawings = /layout-feed\/author-view\.mjs$/
const records = /layout-feed\/record-/
const rects = /layout-feed\/rect-view\.mjs$/
const canvasView = /layout-feed\/network-canvas-view\.mjs$/

const cases = [
  ["a mark helper", [one("arrowHead")], { only: ["host-core/dist/core/marks.js"] }],
  ["a solver chart", [one("mountBump")], { keeps: [solverMounts], drops: [map, networkOnly, travel, drawings, records, rects] }],
  ["a heatmap", [one("mountHeatmap")], { keeps: [rects], drops: [map, networkOnly, solverMounts, drawings, records, canvasView] }],
  ["a map chart", [one("mountChoropleth")], { keeps: [map, travel, solverMounts], drops: [networkOnly, drawings, records, rects] }],
  ["a plot", [one("mountPlot")], { keeps: [drawings], drops: [map, networkOnly, travel, solverMounts, records, rects] }],
  ["a network", [one("mountNetwork")], { keeps: [drawings, networkOnly, travel], drops: [map, solverMounts, records, rects] }],
  ["a record view", [one("mountParallelCoordinates")], { keeps: [records], drops: [map, networkOnly, solverMounts, drawings, rects, canvasView] }],
  ["a React heatmap", [...adapter("Heatmap"), "react"], { keeps: [rects], drops: [map, networkOnly, solverMounts, drawings, records, canvasView] }],
  ["a React plot", [...adapter("Plot"), "react"], { keeps: [drawings], drops: [map, networkOnly, travel, solverMounts, records, rects] }],
  ["a Vue bump chart", [...adapter("BumpChart"), "vue"], { keeps: [solverMounts], drops: [map, networkOnly, drawings, records, rects] }],
  ["a Vue map", [...adapter("ChoroplethMap"), "vue"], { keeps: [map, solverMounts], drops: [networkOnly, drawings, records, rects] }]
]

// What a chart fetches only when its request asks: the brush, and the animation player with its SVG painter.
const onDemand = [/host-core\/dist\/core\/brush\.js$/, /host-core\/dist\/animation\.js$/, /host-core\/dist\/svg-marks\.js$/]
const waits = [
  ["a solver chart", [one("mountBump")]],
  ["a heatmap", [one("mountHeatmap")]],
  ["a histogram", [one("mountHistogram")]],
  ["a waterfall", [one("mountWaterfall")]],
  ["a treemap", [one("mountTreemap")]],
  ["a sankey", [one("mountSankey")]],
  ["a plot", [one("mountPlot")]],
  ["a network", [one("mountNetwork")]],
  ["a map chart", [one("mountChoropleth")]],
  ["a record view", [one("mountParallelCoordinates")]],
  ["a headless count", [one("createCountChart")]],
  ["a headless network", [one("createNetworkChart")]],
  ["a React heatmap", [...adapter("Heatmap"), "react"]],
  ["a Vue bump chart", [...adapter("BumpChart"), "vue"]]
]

const everything = await carried(`export * from "./index.mjs"`)
const lines = []
for (const [name, [code, loader, framework], { only, keeps = [], drops = [] }] of cases) {
  const { modules, min, gzip } = await carried(code, framework ? packages + framework + "/src" : feeds, loader)
  if (only) assert.deepEqual(modules, only, name + " brings only itself")
  for (const pattern of keeps) assert.ok(modules.some(file => pattern.test(file)), name + " keeps " + pattern)
  for (const pattern of drops) {
    assert.deepEqual(modules.filter(file => pattern.test(file)), [], name + " carries what it does not use")
  }
  // A single import that weighs most of the package means something shared began importing the rest.
  assert.ok(min < everything.min * .4, name + " is " + min + " bytes of " + everything.min)
  lines.push(name.padEnd(18) + String(min).padStart(8) + String(gzip).padStart(8) + String(modules.length).padStart(5))
}

// The names above must still be the files that hold that code.
for (const pattern of onDemand) assert.ok(everything.modules.some(file => pattern.test(file)), "nothing matches " + pattern)
const split = []
for (const [name, [code, loader, framework]] of waits) {
  const { first, later, min } = await fetched(code, framework ? packages + framework + "/src" : feeds, loader)
  for (const pattern of onDemand) {
    assert.deepEqual(first.filter(file => pattern.test(file)), [], name + " fetches what only a request can ask for")
    assert.ok(later.some(file => pattern.test(file)), name + " cannot fetch " + pattern + " later")
  }
  split.push(name.padEnd(18) + String(min).padStart(8))
}

console.log("One import, minified and gzip bytes, and its modules. Everything is " + everything.min + " and " + everything.gzip + ".")
console.log(lines.join("\n"))
console.log("One import in chunks: the minified bytes fetched with it, before a request asks for a brush or an animation.")
console.log(split.join("\n"))
