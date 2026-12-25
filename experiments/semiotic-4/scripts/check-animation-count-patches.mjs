import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { performance as clock } from "node:perf_hooks"
import { attachAnimation } from "../packages/host-core/dist/animation.js"
import { createCountChart } from "../packages/layout-feed/count.mjs"

const asset = path => new URL("../packages/" + path, import.meta.url)
const [source, animationSource] = await Promise.all(["layout-feed/dist/count-feed.wasm", "host-core/dist/semiotic_motion.wasm"].map(async file =>
  WebAssembly.compile(await readFile(asset(file)))))
const histogram = { chart: "histogram", capacity: 3, x: { start: 0, step: 1, bins: 3 }, data: [{ x: 0 }, { x: 1 }] }
const options = { source, animationSource }
let now = 0
const originalClock = Object.getOwnPropertyDescriptor(globalThis, "performance")
Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now } })
try {
  const chart = await createCountChart({ ...histogram, animation: { changes: true, stale: { afterMs: 20 } } }, options)
  try {
    now = 100
    chart.animation.setReducedMotion("reduce")
    assert.equal(chart.animation.current.stale, true)
    assert.deepEqual(chart.push({ x: null }).changes, [])
    assert.equal(chart.animation.lastTransfer.operation, "patch")
    assert.equal(chart.animation.lastTransfer.rows, 0)
    assert.equal(chart.animation.current.status, "fresh", "an offered observation refreshes source age even without a changed bin")
    chart.push({ x: 1 })
    assert.equal(chart.animation.lastTransfer.rows, 2)
    assert.deepEqual(chart.animation.current.changes, { added: 0, updated: 1, removed: 1 })
    chart.animation.setPaused(true)
    assert.equal(chart.animation.canPatch, false)
    chart.push({ x: 2 })
    chart.animation.setPaused(false)
    assert.equal(chart.animation.lastTransfer.operation, "reset")
    assert.equal(chart.animation.lastTransfer.rows, 2)
    chart.animation.replay()
    assert.equal(chart.animation.lastTransfer.rows, 2)
  } finally { chart.dispose() }

  for (const animation of [{ trail: true }, { age: { basis: "rank" } }, { transition: { staggerMs: 5 } }]) {
    const chart = await createCountChart({ ...histogram, animation }, options)
    try {
      assert.equal(chart.animation.canPatch, false)
      chart.push({ x: 1 })
      assert.equal(chart.animation.lastTransfer.operation, "commit")
    } finally { chart.dispose() }
  }
  const heatmap = await createCountChart({ ...histogram, chart: "heatmap", y: histogram.x, data: [{ x: 0, y: 2 }],
    animation: { changes: true } }, options)
  try {
    heatmap.push({ x: 1, y: 0 })
    assert.equal(heatmap.animation.lastTransfer.rows, 1)
    assert.equal(heatmap.animation.current.marks[0].id, "bin:1")
    assert.deepEqual(heatmap.snapshot().counts, [0,1,0,0,0,0,1,0,0])
  } finally { heatmap.dispose() }

  const trailing = await createCountChart({chart:"histogram", capacity:6, x:{step:10,bins:3},
    data:[{x:-5},{x:1}], animation:{changes:true}}, options)
  try {
    const id = "interval:[0,null]"
    trailing.push({x:1})
    const original = trailing.animation.current.marks.find(mark => mark.id === id)
    assert.ok(original)
    trailing.push([{x:10},{x:1}])
    const moved = trailing.animation.current.marks.find(mark => mark.id === id)
    assert.ok(moved && moved.x < original.x)
    assert.equal(trailing.animation.current.changes.added,1)
  } finally { trailing.dispose() }

  const stable = { id: "valid", x: 0, y: 0 }
  const failures = []
  const recovering = attachAnimation(null, { stale: { afterMs: 20 } },
    { source: animationSource, paint() {}, onError: error => failures.push(error.message) })
  try {
    recovering.commit([stable])
    await recovering.ready
    const accepted = recovering.lastTransfer
    now += 19
    recovering.commit([{ ...stable, x: NaN }])
    assert.equal(failures.length, 1)
    assert.deepEqual(recovering.lastTransfer, accepted)
    now += 2
    await new Promise(resolve => setTimeout(resolve, 32))
    assert.equal(recovering.current.stale, true, "a rejected full commit preserves freshness and the live sampling clock")
    recovering.commit([stable], { sourceChanged: false })
    assert.equal(recovering.current.stale, true, "a layout-only recovery must preserve last accepted source time")
    recovering.setPaused(true)
    recovering.commit([{ ...stable, x: Infinity }])
    now += 10
    recovering.setPaused(false)
    assert.equal(failures.length, 2)
    recovering.replay()
    assert.equal(recovering.lastTransfer.rows, 1)
    assert.equal(recovering.current.stale, true)
  } finally { recovering.dispose() }

  const rect = { id: "cell", kind: "rect", x: 0, y: 0, width: 4, height: 3 }
  const path = { id: "route", kind: "path", x: 0, y: 0, path: [[0,0],[100,0]], sourceGroup: "a" }
  const errors = []
  const controller = attachAnimation(null, {
    texture: true, flow: { colorBy: "source", colors: { a: "#001122", b: "#223344" } }
  }, { source: animationSource, paint() {}, onError: e => errors.push(e.message) })
  try {
    controller.commit([rect, path])
    await controller.ready
    const first = controller.current
    assert.equal(first.textureAreas[0].id, "cell")
    assert.equal(first.flowColors.get("route"), "#001122")
    const replacement = { ...rect, id: "new", height: 8 }
    controller.patch([replacement, { ...path, sourceGroup: "b" }], ["cell"])
    replacement.height = 0
    const updated = controller.current
    assert.equal(updated.textureAreas[0].height, 8)
    assert.equal(updated.flowColors.get("route"), "#223344")
    assert.equal(first.textureAreas[0].id, "cell")
    assert.equal(first.flowColors.get("route"), "#001122")
    const transfer = controller.lastTransfer
    for (const [upsert, remove] of [[[rect, rect], []], [[{ ...rect, x: NaN }], []], [[], ["missing"]]]) {
      assert.throws(() => controller.patch(upsert, remove))
      assert.deepEqual(controller.current, updated)
      assert.deepEqual(controller.lastTransfer, transfer)
    }
    assert.equal(errors.length, 3)
    controller.patch([], ["route"])
    assert.equal(controller.error, null)
    controller.replay()
    assert.equal(controller.lastTransfer.rows, 1)
    assert.deepEqual(controller.current.particles, [])
  } finally { controller.dispose() }
} finally { Object.defineProperty(globalThis, "performance", originalClock) }

// A native receipt and one materialized bin are the structural performance check.
// Report wall time separately so CI machine and timer variance cannot change correctness.
const occupied = 49_900
const chart = await createCountChart({ chart: "histogram", capacity: 50_000,
  x: { start: 0, step: 1, bins: 50_000 }, data: Array.from({length: occupied}, (_,x) => ({x})),
  animation: { highlight: { when: "attention", criticalAbove: 10_000 } }
}, options)
try {
  // The automatic full-list diff also reports a small wire transfer. Detect any
  // JS enumeration of the large bin/projection index before taking wall times.
  const iterators = [Symbol.iterator, "entries", "keys", "values"]
  const original = iterators.map(key => Map.prototype[key])
  try {
    for (const [i, key] of iterators.entries()) {
      Map.prototype[key] = function(...args) {
        if (this.size >= occupied) throw Error("A one-bin push enumerated the complete projection")
        return original[i].apply(this, args)
      }
    }
    assert.deepEqual(chart.push({ x: 1 }).changes, [[1,2]])
  } finally {
    for (const [i, key] of iterators.entries()) Map.prototype[key] = original[i]
  }
  const elapsed = []
  for (let i = 0; i < 99; i++) {
    const start = clock.now()
    const receipt = chart.push({ x: 1 })
    elapsed.push(clock.now() - start)
    assert.deepEqual(receipt.changes, [[1,i+3]])
    assert.equal(chart.animation.lastTransfer.operation, "patch")
    assert.equal(chart.animation.lastTransfer.rows, 1)
    assert.ok(chart.animation.lastTransfer.bytes < 1024)
  }
  elapsed.sort((a,b) => a-b)
  console.log(JSON.stringify({ occupiedBins: occupied, pushes: elapsed.length, projectedBinsPerPush: 1,
    lastWireBytes: chart.animation.lastTransfer.bytes, p50Ms: elapsed[Math.ceil(elapsed.length * 0.50)-1], p95Ms: elapsed[Math.ceil(elapsed.length * 0.95)-1] }))
} finally { chart.dispose() }
