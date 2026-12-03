import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const pkg = "@semiotic-experiment/chart-feeds"
const graph = JSON.parse(readFileSync("fixtures/network-author/families.json"))[0].input
const recipe = JSON.parse(readFileSync("fixtures/physics/review.json"))[0].source
await withPackedBrowser(process.argv[2], async ({ page, wasmRequests }) => {
  await page.evaluate(async pkg => { window.charts = await import(pkg) }, pkg)
  assert.equal(wasmRequests.length, 0)
  const results = await page.evaluate(async ({ graph, recipe }) => {
    const { createCountChart, createNetworkChart, createPhysicsChart } = window.charts
    const config = { chart: "histogram", capacity: 2, x: { start: 0, step: 1, bins: 3 } }
    const [a, b] = await Promise.all([createCountChart(config), createCountChart({ ...config, data: [{ x: 1 }] })])
    const one = a.push([{ x: 0 }, { x: 1 }])
    const after = a.push({ x: null })
    const stayed = b.snapshot().counts
    a.dispose()
    b.dispose()
    const { nodes, edges, ...opts } = graph
    const g = await createNetworkChart(opts)
    const network = g.push({ nodes, edges })
    const p = await createPhysicsChart(recipe)
    const physical = p.snapshot()
    p.dispose()
    g.dispose()
    return { one, after, stayed, kind: network.kind, bodies: physical.projection.request.bodies.length }
  }, { graph, recipe })
  assert.deepEqual(results.one.changes, [[0, 1], [1, 1]])
  assert.deepEqual(results.after.changes, [[0, 0]])
  assert.equal(results.after.omitted, 1)
  assert.deepEqual(results.stayed, [0, 1, 0])
  assert.equal(results.kind, graph.kind)
  assert.ok(results.bodies > 0)
  assert.deepEqual(wasmRequests.map(r => r.file.split("/").at(-1)).sort(), ["count-feed.wasm", "network-author.wasm", "physics-feed.wasm"])
  const waterfall = await page.evaluate(async () => {
    const request = { animation: false, capacity: 2, xField: "phase", valueField: "amount", initialValue: 100 }
    const host = document.getElementById("first")
    const chart = await charts.mountWaterfall(host, { ...request, data: [{phase: "Opening", amount: 10}] })
    try {
      chart.push({phase: "Sales", amount: 25})
      let rejected = false
      try { chart.push([{phase: "ignored", amount: 2}, {id: null, amount: 7}]) } catch { rejected = true }
      const next = chart.push({phase: "Costs", amount: -5})
      return { rejected, ids: next.rows.map(row => row.id), baseline: next.baseline,
        labels: [...host.querySelectorAll("tbody tr")].map(tr => [...tr.cells].map(td => td.textContent)) }
    } finally { chart.dispose() }
  })
  assert.deepEqual(waterfall, { rejected: true, ids: ["step-2", "step-3"], baseline: 110,
    labels: [["Sales", "25", "110", "135"], ["Costs", "-5", "135", "130"]] })
}, pkg)
console.log("Installed chart-feeds tarball lazily loads one shared module per family with private chart state.")
