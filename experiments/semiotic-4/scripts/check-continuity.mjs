import assert from "node:assert/strict"

async function checkViewComparison(page) {
  const result = await page.evaluate(async () => {
    const { composeMarks, loadContinuity } = await import("@semiotic-experiment/static-host")
    const reader = await loadContinuity("comparisons")
    const marks = composeMarks([
      { id: "a", label: "First", kind: "reading", record: 7, value: 5 },
      { id: "b", label: "Second", kind: "reading", record: "7", value: 5 },
      { id: "c", label: "Conflicting", kind: "reading", record: 7, value: 9 },
      { id: "total", label: "Both", kind: "sum", subjects: ["a", "b"] },
      { id: "again", label: "Both again", kind: "reference", subjects: ["total"] },
      { id: "gap", label: "Change", kind: "change", subjects: ["a", "b"] }
    ])
    const ask = options => reader.compareViews({ marks, questions: ["a", "b"], shown: ["total"], ...options })
    return {
      report: ask({ annotations: ["again", "gap"] }),
      redundant: ask({ annotations: ["again"] }).bridge,
      already: ask({ shown: ["gap", "total"] }).bridge.annotations,
      rejected: [{ questions: ["c"] }, { shown: ["a", "a"] }, { questions: [] },
        { annotations: ["total"] }, { questions: ["unknown"] }].map(options => {
        try { ask(options); return false } catch { return true }
      })
    }
  })
  const { report } = result
  assert.deepEqual(result.rejected, Array(5).fill(true))
  assert.deepEqual(result.already, [])
  assert.equal(result.redundant, null)
  assert.deepEqual(report.answers[0], { question: "a", status: "ambiguous",
    exchange: [{ record: 7, delta: -1 }, { record: "7", delta: 1 }], difference: -1 })
  assert.deepEqual(report.obstructions[0].breaks, ["gap"])
  assert.deepEqual(report.bridge.annotations, ["gap"])
  assert.deepEqual(report.bridge.answers, ["a", "b"].map((question, i) => ({
    question, status: "recoverable", divisor: 2,
    terms: [{ mark: "total", weight: 1 }, { mark: "gap", weight: i ? 1 : -1 }]
  })))
}

// Exercise the same pin on actual aggregates and individually drawn XY points.
// The bin's mark ID stays fixed while the identity of its occupants changes.
export async function checkContinuity(page) {
  await checkViewComparison(page)
  await checkRouteContinuity(page)
  for (const renderer of ["svg", "canvas"]) {
    const readings = await page.evaluate(async renderer => {
      const { mountHistogram, mountHeatmap, mountSankey } = await import("@semiotic-experiment/chart-feeds")
      const { suggestChartViews } = await import("@semiotic-experiment/communication")
      const { loadContinuity, mountLine } = await import("@semiotic-experiment/static-host")
      const targets = Array.from({ length: 5 }, () => document.querySelector("main").appendChild(document.createElement("div")))
      const data = [
        { id: "a", wait: 11, team: "North", shift: "AM" },
        { id: "b", wait: 12, team: "South", shift: "AM" },
        { id: "c", wait: 13, team: "North", shift: "AM" },
        { id: "d", wait: 21, team: "South", shift: "PM" }
      ]
      const config = { data, capacity: 5, idField: "id" }
      const options = { renderer, animation: false }
      const hist = await mountHistogram(targets[0], { ...config, xField: "wait", x: { start: 0, step: 10, bins: 3 } }, options)
      const heat = await mountHeatmap(targets[1], { ...config, aggregation: "count", xField: "team", yField: "shift",
        x: { categories: ["North", "South"] }, y: { categories: ["AM", "PM"] } }, options)
      const line = mountLine(targets[2], { data: data.map(({ id, wait }, x) => ({ id, x, y: wait })) }, options)
      const flow = await mountSankey(targets[3], {
        nodes: [{ id: "queue", layer: 0 }, { id: "north", layer: 1 }, { id: "south", layer: 1 }],
        edges: [{ id: "north", source: "queue", target: "north", value: 2 },
          { id: "south", source: "queue", target: "south", value: 2 }], animation: false
      }, { renderer })
      const narrower = await mountHistogram(targets[4], { ...config, xField: "wait", x: { start: 0, step: 5, bins: 6 } }, options)
      let stop
      try {
        await line.ready
        const [a, b, c] = await Promise.all(Array.from({ length: 3 }, () => loadContinuity("tickets")))
        const bin = step => row => ({ bindings: { encodedValue: "ticket count", distributionSummary: ["wait", "minutes", 0, step, row.id] } })
        const first = await a.read(hist, undefined, bin(10))
        const pin = first.pin("bin:1")
        const count = first.pinReading("bin:1", ["measurements"])
        const distribution = first.pinReading("bin:1", ["distributions"])
        // Three records in [10,20) also occupy [10,15). Preserve the count, retire the old interval.
        const rebinned = await c.read(narrower, undefined, bin(5))
        const countTarget = rebinned.traceReading(count)
        const lost = rebinned.traceReading(distribution)
        const same = first.traceReading(distribution)
        const suggest = gap => suggestChartViews({
          rows: data.map(({ id, wait }, x) => ({ id, x, y: gap && id === "b" ? null : wait })),
          fields: { id: "id", x: "x", y: "y" }, decision: { possibleTasks: ["trend"],
            continuity: { pin, source: { scope: "tickets", generation: 0, sourceRevision: gap ? 1 : 0 } } }
        })
        const suggestions = [suggest(false).decision.bestNow, suggest(true).decision.bestNow]
        const changes = []
        let wake
        const next = () => new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error("Missing continuity update")), 5000)
          wake = () => { clearTimeout(timeout); resolve() }
        })
        stop = b.follow(heat, pin, event => {
          changes.push(event.reading ?? String(event.error))
          wake()
        })
        await next()
        heat.select("bin:0")
        const arrival = { id: "e", wait: 15, team: "South", shift: "AM" }
        const update = next()
        hist.push(arrival)
        heat.push(arrival)
        await update
        let stale = false
        try { first.trace(pin) } catch { stale = true }
        const waits = await a.read(hist, undefined, bin(10))
        const contaminated = waits.traceReading(distribution)
        const mixed = waits.trace(pin)
        const restored = (await c.read(line, row => [row.id])).trace(pin)
        // Nodes and their incoming links overlap. Declare which tickets
        // traversed each route. Neither their labels nor their values suffice.
        const routeFrame = await c.read(flow, row => ({
          "node:queue": ["a", "b", "c", "d"],
          "node:north": ["a", "c"], "link:north": ["a", "c"],
          "node:south": ["b", "d"], "link:south": ["b", "d"]
        })[row.id], row => ({ bindings: row.id === "link:north" ? {
          linkedItems: ["north", "queue"], directedLinks: ["queue", "north"], transferAmounts: "ticket count"
        } : { encodedValue: "ticket count" } }))
        const routePin = routeFrame.pinReading("link:north", ["flows"])
        const shipment = routeFrame.traceReading(routePin)
        const routes = routeFrame.trace(pin)
        const filtered = waits.filter(pin, routeFrame)
        const evict = next()
        heat.push({ id: "f", wait: 25, team: "South", shift: "PM" })
        await evict
        const reset = next()
        heat.reset(data)
        await reset
        return { changes, mixed, restored, routes, filtered, stale, suggestions, countTarget, lost, same, contaminated, shipment }
      } finally {
        stop?.()
        for (const owner of [hist, heat, line, flow, narrower]) owner.dispose()
        for (const element of targets) element.remove()
      }
    }, renderer)
    const { changes, mixed, restored, routes, filtered, stale } = readings
    assert.equal(readings.countTarget.single, "bin:2")
    assert.deepEqual(readings.lost.candidates[0].changed, ["distributionSummary"])
    assert.equal(readings.same.single, "bin:1")
    assert.equal(readings.contaminated.motion, "explain")
    assert.equal(readings.shipment.records.single, null)
    assert.equal(readings.shipment.single, "link:north")
    assert.deepEqual(readings.suggestions, ["LineChart", "Table"])
    assert.equal(changes.length, 4)
    assert.ok(stale)
    assert.deepEqual(changes.slice(0, 3).map(r => [r.motion, r.covered, r.blocked, r.missing]), [
      ["regroup", 3, [], []], ["explain", 2, ["b"], []], ["explain", 1, ["b"], ["a"]]
    ])
    assert.match(changes[3], /generation/)
    assert.deepEqual(mixed.matches, [{ id: "bin:1", shared: 3, total: 4, whole: false }])
    assert.equal(mixed.single, null)
    assert.deepEqual(restored.matches.map(m => m.id), ["a", "b", "c"])
    assert.equal(restored.exact, true)
    assert.equal(restored.origin, "declared")
    assert.deepEqual([routes.covered, routes.blocked, routes.missing], [2, ["b"], []])
    assert.deepEqual(routes.matches.filter(m => m.whole).map(m => m.id).sort(), ["link:north", "node:north"])
    assert.equal(filtered.exact, true)
    assert.deepEqual(filtered.rescued, ["b"])
    assert.deepEqual(filtered.views.map(view => view.origin), ["retained", "declared"])
    assert.equal(restored.from.origin, "retained")
  }
}

async function checkRouteContinuity(page) {
  const results = await page.evaluate(async () => {
    const { mountGeoFrame, mountFlowMap } = await import("@semiotic-experiment/chart-feeds")
    const { loadContinuity } = await import("@semiotic-experiment/static-host")
    const lines = [
      { id: "east", from: [-30, 0], to: [30, 0] },
      { id: "north", from: [0, -30], to: [0, 30] }
    ]
    const target = document.querySelector("main").appendChild(document.createElement("div"))
    const results = []
    try {
      for (const shared of [true, false]) {
        const map = shared ? await mountGeoFrame(target, { data: { lines } }) : await mountFlowMap(target, { data: lines })
        try {
          const reader = await loadContinuity("routes")
          const read = () => reader.read(map, row => [row.id])
          const ids = map.semanticScene().table.rows.map(row => row.id)
          const first = await read()
          const pins = ids.map(id => first.pin(id))
          if (shared) map.zoomBy(1)
          else map.push(lines)
          const next = await read()
          results.push({ ids, followed: pins.map(pin => next.trace(pin).single) })
        } finally { map.dispose() }
      }
    } finally { target.remove() }
    return results
  })
  for (const { ids, followed } of results) {
    assert.equal(ids.length, 2)
    assert.deepEqual(followed, ids)
  }
}
