import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { createTimeChart } from "../packages/layout-feed/time.mjs"
import { encode, loadEngine } from "../packages/layout-feed/engine.mjs"
import { openHistoricalSwarm } from "../examples/time-charts/historical-swarm.mjs"
import { buildTimeReplay } from "./build-time-replay.mjs"

const require = createRequire(import.meta.url)
const file = resolve("packages/layout-feed/dist/time-plot.wasm")
const options = { source: await WebAssembly.compile(readFileSync(file)) }
const replayFile = process.argv[2] ?? buildTimeReplay()
const replay = { source: await WebAssembly.compile(readFileSync(replayFile)) }
const swarm = { chart: "swarm", capacity: 3, plot: {width: 100, height: 80} }
await assert.rejects(createTimeChart(swarm, replay), /mountScatterplot/)
const production = await loadEngine(options.source)
try { assert.throws(() => production.call("feed_open", encode(swarm)), /invalidInput/) }
finally { production.dispose() }
// Execute the shipping v3 builders rather than duplicating their geometry as the oracle.
const js = require("esbuild").buildSync({
  stdin: { contents: `
export { buildSwarmScene } from "./src/components/stream/xySceneBuilders/swarmScene"
export { buildWaterfallScene } from "./src/components/stream/xySceneBuilders/waterfallScene"
export { resolveWaterfallXDomain, resolveWaterfallYDomain } from "./src/components/stream/pipelineDomainResolution"
export { scaleLinear } from "d3-scale"`, resolveDir: resolve("../..") },
  nodePaths: process.env.NODE_PATH?.split(":") ?? [], bundle: true, write: false, format: "esm", platform: "node"
}).outputFiles[0].text
const v3 = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"))
const history = [
  { id: "a", time: 1, value: 4, category: "cold" }, { id: "b", time: 2, value: 3, category: "hot" },
  { id: "c", time: 7, value: -5, category: "hot" }, { id: "gap", time: 8, value: null },
  { id: "d", time: 10, value: 2 }, { id: "e", time: 7, value: -3, category: "other" },
  { id: "f", time: 9, value: 0, category: "hot" }, { id: "g", time: 12, value: 10 }
]
function compare(expected, actual, path = "scene") {
  if (typeof expected === "number" && typeof actual === "number") {
    assert.ok(Math.abs(expected-actual) <= 1e-11*Math.max(1,Math.abs(expected)), path + ": " + actual + " vs " + expected)
  } else if (expected && typeof expected === "object") {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), path)
    for (const key of Object.keys(expected)) compare(expected[key], actual[key], path + "." + key)
  } else assert.deepEqual(actual, expected, path)
}
function checkV3(request, history, scene) {
  const { capacity, plot } = request
  const data = history.slice(-capacity)
  const dropped = history.slice(0, history.length-data.length)
  const numeric = values => values.length ? [Math.min(...values),Math.max(...values)] : null
  let xs = numeric(data.map(r => r.time))
  let ys = numeric(data.filter(r => r.value != null).map(r => r.value))
  const base = request.chart === "waterfall" ? (request.initialValue ?? 0) + dropped.reduce((sum,r) => sum+(r.value ?? 0),0) : null
  const getX = r => r.time, getY = r => r.value
  if (request.chart === "waterfall") {
    if (xs) xs = v3.resolveWaterfallXDomain(data,getX,xs,undefined,"linear")
    ys = v3.resolveWaterfallYDomain(data,getX,getY,0,true,base)
  }
  assert.deepEqual(scene.xDomain, xs)
  assert.deepEqual(scene.yDomain, ys)
  assert.equal(scene.baseline, base)
  assert.deepEqual(scene.rows, data.map(r => ({ ...r, value:r.value ?? null, category:r.category ?? null })))
  const ctx = { scales: { x:v3.scaleLinear(xs ?? [0,1],[0,plot.width]), y:v3.scaleLinear(ys ?? [0,1],[plot.height,0]) },
    getX, getY, getCategory: r => r.category, waterfallBaseline:base,
    config:{ waterfallStyle:request, swarmStyle:request, barColors:request.colors } }
  const marks = request.chart === "swarm" ? v3.buildSwarmScene(ctx,data).map(m => ({ type:"point", id:m.datum.id, x:m.x, y:m.y,
    r:m.r, fill:m.style.fill, opacity:m.style.opacity }))
    : v3.buildWaterfallScene(ctx,data,plot).map(m => ({ type:"rect", id:m.datum.id, x:m.x, y:m.y, width:m.w, height:m.h,
      fill:m.style.fill, baseline:m.datum.baseline, cumEnd:m.datum.cumEnd, delta:m.datum.delta }))
  compare(marks,scene.marks)
}
for (const config of [{ chart:"waterfall" }, { chart:"waterfall", initialValue:42, gap:2, positiveColor:"#030", negativeColor:"#300" },
  { chart:"swarm" }, { chart:"swarm", radius:5, opacity:0.3, fill:"gray", colors:{ hot:"red",cold:"blue",other:"" } }]) {
  const req = { ...config, capacity:4, plot:{ width:280,height:140 } }
  const open = input => config.chart === "swarm" ? openHistoricalSwarm(input, replay) : createTimeChart(input, options)
  const owner = await open(req)
  const empty = await open({ ...req,data:[] })
  assert.equal(owner.snapshot().revision,0)
  assert.equal(empty.snapshot().revision,1)
  empty.dispose()
  const seen = []
  for (const rows of [history.slice(0,1),history.slice(1,3),[],history.slice(3,5),history.slice(5)]) {
    const actual = owner.push(rows.length===1 ? rows[0] : rows)
    seen.push(...rows)
    const fresh = await open({ ...req,data:seen })
    assert.deepEqual({ ...actual,revision:1 },fresh.snapshot())
    checkV3(req,seen,actual)
    fresh.dispose()
  }
  const before = owner.snapshot()
  assert.throws(() => owner.push([{ id:"z",time:77,value:30 },{ id:"z",time:78,value:31 }]), /duplicateId/)
  assert.deepEqual(owner.snapshot(),before)
  owner.dispose()
  assert.throws(() => owner.snapshot(),/disposed/i)
}
const overflow = await createTimeChart({ chart:"waterfall",capacity:2,plot:{width:20,height:20},data:[{id:"huge",time:0,value:Number.MAX_VALUE}] },options)
assert.throws(() => overflow.push({id:"too much",time:1,value:Number.MAX_VALUE}),/numericOverflow/)
assert.equal(overflow.snapshot().rows.length,1)
overflow.dispose()

const engine = process.env.STREAM_BROWSER ?? "chromium"
const packed = resolve("target/time-charts/index.html")
execFileSync(process.execPath, ["scripts/pack-time-charts.mjs", packed, replayFile], { stdio:"inherit" })
const browser = await require("playwright")[engine].launch()
try {
  const context = await browser.newContext({ offline:true })
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", e => errors.push(e.message))
  const reference = pathToFileURL(packed)
  reference.searchParams.set("renderer","svg")
  await page.goto(reference.href)
  await page.getByRole("button", {name:"Push readings"}).click()
  for (const kind of ["waterfall","swarm"]) {
    const chart = page.locator("#"+kind)
    assert.equal(await chart.locator("tbody tr").count(),6)
    assert.equal(await chart.getAttribute("data-revision"),"2")
    const mark = chart.locator('[data-id="Reading 6"]')
    const tip = chart.getByRole("tooltip")
    await mark.hover()
    await tip.waitFor()
    assert.match(await tip.innerText(),kind==="waterfall" ? /Reading 6 · 30 to 27 \(change -3\)/ : /Reading 6 · South, time 6, value -3/)
    await page.setViewportSize({ width: 650, height: 810 })
    await chart.getByRole("heading").hover()
    await tip.waitFor({state:"hidden"})
    await mark.hover()
    const m = await mark.boundingBox(), t = await tip.boundingBox()
    const x = m.x + m.width/2, y = m.y
    assert.ok(Math.hypot(Math.max(0,t.x-x,x-t.x-t.width),Math.max(0,t.y-y,y-t.y-t.height))<24)
    await mark.focus()
    await mark.press("Escape")
    await tip.waitFor({state:"hidden"})
  }
  const before = await page.locator("main").innerHTML()
  await page.getByRole("button",{name:"Try a duplicate"}).click()
  assert.match(await page.getByRole("status").innerText(),/rejected by 2/)
  assert.equal(await page.locator("main").innerHTML(),before)
  assert.deepEqual(errors,[])
} finally { await browser.close() }
console.log("Waterfall and swarm match v3 scene builders, full-history data and bounded pushes; offline " + engine + " hover, resize, keyboard and rollback passed.")
