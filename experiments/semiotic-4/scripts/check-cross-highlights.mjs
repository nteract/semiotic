import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

export async function checkLinkedRevisions() {
  const { linkCharts, loadContinuity, mountChart } = await import("@semiotic-experiment/static-host")
  const { mountScatterplot, mountWorkerScatter } = await import("@semiotic-experiment/scatter-host")
  const { mountHistogram, mountHeatmap, mountGroupedBar, mountStackedBar } = await import("@semiotic-experiment/chart-feeds")
  const require = (ok, reason) => { if (!ok) throw Error(reason) }
  const plot = { width: 300, height: 150 }
  const host = document.body.appendChild(document.createElement("div"))
  // The normalized view groups the same transactions differently. Only one
  // contributor initially overlaps, and correcting it moves the match.
  {
    const matrix = (stack, corrected = false) => {
      const series = stack ? ["Web", "Store"] : ["Day", "Night"]
      const category = stack ? "Sales" : "Shifts"
      const groups = !stack ? [["a", "b"], ["c"]] : corrected ? [["c"], ["a", "b"]] : [["a", "c"], ["b"]]
      return { series, rows: [{ id: category, values: groups.map(ids => ids.length) }],
        ...(stack && { normalize: true }), barTraces: groups.map((ids, i) => ({
          category, series: series[i], unit: "orders", aggregate: "count", revision: Number(corrected),
          inputs: ids.map(sourceId => ({ sourceId, value: 1 })), ...(stack && { denominator: 3 })
        })) }
    }
    const shifts = await mountGroupedBar(host, { plot, data: matrix(false) }, { animation: false })
    const sales = await mountStackedBar(host, { plot, data: matrix(true), legendInteraction: "highlight" }, { animation: false })
    let linked
    try {
      const id = shifts.semanticScene().table.rows[0].id
      const target = sales.semanticScene(1, 1).table.rows[0]
      require(target.details.barTrace.inputs[0].sourceId === "b", "Stack lost its source")
      target.details.barTrace.inputs.length = 0
      sales.contributorFrame().marks[1].members.length = 0
      const reader = await loadContinuity("transactions")
      const original = (await reader.read(shifts)).pin(id)
      require(original.members.length === 2, "Grouped reading lost its records")
      linked = await linkCharts("transactions", { shifts: { chart: shifts }, sales: { chart: sales } })
      linked.pin({ view: "shifts", id })
      const matches = () => linked.state()?.matches.filter(mark => mark.view === "sales")
      require(matches()?.length === 2 && matches().some(m => m.id === target.id && m.relation === "part-of"),
        "Differently aggregated sales did not link")
      const invalid = matrix(true)
      invalid.barTraces[0].denominator = 4
      let refused = false
      try { sales.push(invalid) } catch { refused = true }
      require(refused && matches()?.length === 2 && sales.snapshot().data.barTraces[0].denominator === 3,
        "An invalid denominator changed the current frame")
      sales.push(matrix(true, true))
      await linked.refresh()
      require(matches()?.length === 1 && matches()[0].id === target.id && matches()[0].relation === "shared",
        "Corrected sales did not move the pinned records")
      require((await reader.read(sales)).trace(original).single === target.id,
        "The corrected stack did not recover the original shift")

      // A measured zero and two cancelling records still belong to their
      // series. The other zero is a fill and must not acquire members.
      const trace = (category, series, denominator, entries) => ({
        category, series, denominator, revision: 2, unit: "USD", aggregate: "sum",
        inputs: entries.map(([sourceId, value]) => ({ sourceId, value }))
      })
      sales.push({ series: ["Web", "Store"], normalize: true, orientation: "horizontal",
        rows: [{ id: "Sales", values: [0, 0] }, { id: "Other", values: [2, 0] }],
        barTraces: [trace("Sales", "Web", 0, [["c", 0]]), trace("Sales", "Store", 0, [["a", 5], ["b", -5]]),
          trace("Other", "Web", 2, [["d", 2]]), trace("Other", "Store", 2, [])] })
      await linked.refresh()
      const frame = await reader.read(sales)
      const [gift, net, , fill] = sales.semanticScene().table.rows
      require(net.shape.width === 0 && frame.trace(original).single === target.id &&
        matches()?.length === 1 && matches()[0].id === net.id, "A cancelling sum dropped the pinned records")
      require(frame.pin(gift.id).members[0] === "c", "A measured zero lost its contributor")
      let empty = false
      try { frame.pin(fill.id) } catch { empty = true }
      require(empty, "An explicit fill became pinnable")
      const key = label => Array.from(host.querySelectorAll('[role="toolbar"] button'))
        .find(button => button.textContent.trim() === label)
      key("Store").click()
      require(linked.state()?.members.length === 2 && !matches().some(mark => mark.id === fill.id),
        "The legend lost cancelling records or counted a fill")
      key("Web").click()
      require(linked.state()?.members.length === 4 && linked.state().members.includes("c"),
        "The legend dropped a measured zero")
      linked.dispose()
      const plain = matrix(false)
      delete plain.barTraces
      shifts.reset(plain)
      require(!shifts.contributorFrame && !shifts.semanticScene().table.rows[0].details, "Stale contributors after reset")
    } finally {
      linked?.dispose()
      shifts.dispose()
      sales.dispose()
    }
  }
  const data = Array.from({ length: 1025 }, (_, i) => ({ id: "R" + i, x: i, y: i % 7 }))
  for (const mount of [mountScatterplot, mountWorkerScatter]) {
    const request = { data, plot, capacity: data.length, idType: "string" }
    const chart = await mount(host, mount === mountWorkerScatter ? { ...request, version: 2 } : request,
      { animation: { transition: false } })
    const hist = await mountHistogram(host, { data: data.slice(0, 2), idField: "id", xField: "x",
      x: { start: 0, step: 5, bins: 2 } }, { animation: false })
    let group
    try {
      await chart.ready
      await chart.animation.ready
      let reads = 0
      let pages = 0
      const points = Object.create(chart, { semanticScene: { value(...args) { pages++; return chart.semanticScene(...args) } } })
      group = await linkCharts("many", {
        points: { chart: points, members: row => { reads++; return [row.id] } }, bins: { chart: hist },
      })
      require(!pages && reads === data.length, "Scatter linking should visit presented marks once without paging")
      const selection = await chart.dispatch({ op: "select", id: "R0", expectedRevision: chart.committedRevision })
      await chart.presented?.(selection.revision)
      require(group.state()?.source.id === "R0" && reads === data.length, "Selection rebuilt scatter membership")
      hist.push(data[2])
      for (let i = 0; i < 60 && !group.state(); i++) await new Promise(requestAnimationFrame)
      require(group.state()?.matches.some(m => m.view === "bins" && m.total === 3) && reads === data.length,
        "A sibling change should reuse unchanged scatter readings")
      group.pin({ view: "points", id: "R1024" })
      chart.animation.setPaused(true)
      const replacement = await chart.setData([{ id: "R1024", x: 2, y: 9 }])
      require(chart.state().generation === 0 && group.state()?.source.id === "R1024", "A paused replacement changed visible marks")
      chart.animation.setPaused(false)
      await chart.presented?.(replacement.revision)
      await group.refresh()
      require(chart.state().generation === 1 && !group.state(), "A reused ID inherited the previous dataset's pin")
    } finally { group?.dispose(); chart.dispose(); hist.dispose() }
  }

  // More than two full semantic pages. Cross-highlighting only needs one
  // pass through the displayed bins, including during a paused write.
  const many = await mountHistogram(host, { data, idField: "id", xField: "x", x: { start: 0, step: 1, bins: data.length } },
    { animation: { changes: true }, plot: { width: 1500, height: 150 } })
  let counts
  try {
    const source = Object.create(many, { semanticScene: { value() { throw Error("Linking sorted a semantic page") } } })
    let visits = 0
    counts = await linkCharts("count-pages", { bins: { chart: source, members(row) {
      visits++
      require(row.details.bin.count === 1 && row.id === "bin:" + row.rowIndex, "Lost the displayed bin or its detail")
      return [row.id]
    } } })
    require(visits === data.length, "Expected one visit per occupied bin")
    many.animation.setPaused(true)
    many.push({ ...data[0], id: "another" })
    visits = 0
    await counts.refresh()
    require(visits === data.length, "Paused counts must visit the same displayed bins once")
  } finally { counts?.dispose(); many.dispose() }

  for (const mount of [mountHistogram, mountHeatmap]) {
    const x = { start: 0, step: 5, bins: 2 }
    const chart = await mount(host, { data: [data[0]], idField: "id", xField: "x", x,
      ...(mount === mountHeatmap && { yField: "y", y: x }) },
    { renderer: mount === mountHeatmap ? "svg" : "canvas", animation: { changes: true } })
    const id = chart.contributorFrame().marks[0].id
    let group, mapped
    try {
      group = await linkCharts("counts", { counts: { chart } })
      group.pin({ view: "counts", id })
      const before = host.querySelector("[data-link-highlights]").toDataURL()
      chart.animation.setPaused(true)
      chart.push(data[1])
      chart.push(data[2])
      await group.refresh()
      require(group.state()?.matches[0]?.total === 1 && host.querySelector("[data-link-highlights]").toDataURL() === before,
        "Paused count chart lost its original geometry or contributors")
      // A second attachment starts while the owner is ahead of the drawing.
      mapped = await linkCharts("mapped", { counts: { chart, members: row => [row.cells[1]] } })
      mapped.pin({ view: "counts", id })
      require(mapped.state()?.members[0] === 1, "A paused count row was read from pending data")
      mapped.dispose()
      require(host.querySelectorAll("[data-link-highlights]").length === 1 &&
        host.querySelector('[data-link-relation="shared"]')?.getAttribute("aria-description")?.includes("same 1 record"),
      "Removing one attachment removed the other group's table descriptions")
      chart.animation.setPaused(false)
      for (let i = 0; i < 60 && group.state()?.matches[0]?.total !== 3; i++) await new Promise(requestAnimationFrame)
      require(group.state()?.matches[0]?.total === 3 && group.state().members.length === 1,
        "Resuming must advance the displayed count and preserve the original pin")
    } finally { mapped?.dispose(); group?.dispose(); chart.dispose() }
  }

  const bar = (id, sourceId) => ({ id, category: id, value: 5,
    barTrace: { unit: "USD", revision: 9, aggregate: "sum", inputs: [{ sourceId, value: 5 }] } })
  const totals = mountChart(host, { version: 3, chart: "bar", plot, capacity: 2,
    rows: [bar("North", "sale"), bar("South", "refund")] }, { animation: { changes: true } })
  let regions
  try {
    await totals.ready
    await totals.animation.ready
    const reader = await loadContinuity("orders")
    const pin = (await reader.read(totals)).pin("North")
    require(pin.members[0] === "sale", "Displayed bar lost its retained contributor")
    regions = await linkCharts("orders", { regions: { chart: totals } })
    regions.pin({ view: "regions", id: "North" })
    let refusal
    try { await totals.push(bar("West", "refund")) } catch (error) { refusal = error.code }
    require(refusal === "invalidBarTrace" && totals.contributorFrame().sourceRevision === 0,
      "An invalid join changed the displayed snapshot")
    totals.animation.setPaused(true)
    const pending = await totals.push(bar("West", "sale"))
    pending.scene.rows[1].barTrace.inputs[0].sourceId = "edited"
    await regions.refresh()
    require(regions.state()?.matches[0]?.id === "North", "An unpresented bar changed the current pin")
    totals.animation.setPaused(false)
    await regions.refresh()
    require(regions.state()?.matches[0]?.id === "West" && (await reader.read(totals)).trace(pin).single === "West",
      "A retained contributor did not follow the new bar after eviction")
    const frame = await totals.setTheme("semiotic-dark")
    frame.scene.rows[1].barTrace.inputs[0].sourceId = "edited"
    const reading = [...totals.highlightSurface().readMarks().rows][1]
    require(reading.details.barTrace.inputs[0].sourceId === "sale", "Restyle leaked a mutable contributor list")
    reading.details.barTrace.inputs[0].sourceId = "edited"
    require(totals.contributorFrame().marks[1].members[0] === "sale", "An edited reading changed the bar")
  } finally { regions?.dispose(); totals.dispose() }

  const chart = mountChart(host, { version: 3, chart: "line", rows: data.slice(0, 3), plot },
    { animation: { changes: true }, renderer: "svg" })
  const hist = await mountHistogram(host, { data: data.slice(0, 2), idField: "id", xField: "x",
    x: { start: 0, step: 5, bins: 2 } }, { animation: false })
  let group
  try {
    await chart.ready
    await chart.animation.ready
    let interrupt
    let refuse = false
    // Exercise the asynchronous fallback used by owners without a mark reader.
    const source = Object.create(hist, {
      highlightSurface: { value: () => ({ ...hist.highlightSurface(), readMarks: undefined }) },
      semanticScene: { async value(...args) {
        const page = await hist.semanticScene(...args)
        if (refuse) throw Error("rejected retry")
        const next = interrupt
        interrupt = undefined
        next?.()
        return page
      } },
    })
    const errors = []
    group = await linkCharts("series", {
      trend: { chart, members: "id" }, bins: { chart: source },
    }, { onError: error => errors.push(error) })
    group.pin({ view: "trend", id: "R1" })
    const ink = () => host.querySelector('[data-link-highlights]')?.toDataURL()
    const before = ink()
    chart.animation.setPaused(true)
    await chart.setTheme("semiotic-dark")
    await chart.push(data[3])
    interrupt = () => hist.push(data[2])
    await group.refresh()
    require(group.state()?.matches.some(m => m.view === "bins" && m.total === 3) && before && ink() === before,
      "Refresh returned early or drew a pending frame over a paused line")
    chart.animation.setPaused(false)
    for (let i = 0; i < 60 && (!ink() || ink() === before); i++) await new Promise(requestAnimationFrame)
    require(ink() && ink() !== before && group.state(), "The resumed line did not update its highlights")
    // A pin made during a sibling redraw must capture the pre-push bin.
    const refreshing = group.refresh()
    group.pin({ view: "bins", id: "bin:0" })
    hist.push(data[3])
    await refreshing
    require(group.state()?.members.length === 3 && group.state().matches.some(m => m.view === "bins" && m.total === 4),
      "A pin acquired records that arrived after the selection")
    interrupt = () => { refuse = true; hist.push(data[4]) }
    let failure
    try { await group.refresh() } catch (error) { failure = error }
    require(failure?.message === "rejected retry" && !errors.length, "A failed retry must reject the awaited refresh")
    hist.push(data[5])
    failure = undefined
    try { await group.refresh() } catch (error) { failure = error }
    require(failure?.message === "rejected retry" && !errors.length, "An awaited automatic refresh reported twice")
    hist.push(data[6])
    for (let i = 0; i < 60 && !errors.length; i++) await new Promise(requestAnimationFrame)
    require(errors.length === 1 && errors[0].message === "rejected retry", "An unobserved automatic failure must report once")
  } finally { group?.dispose(); hist.dispose(); chart.dispose(); host.remove() }
}

export async function checkLinkedRecords(page, engine) {
  await page.evaluate(async () => {
    const { linkCharts, mountChart } = await import("@semiotic-experiment/static-host")
    const { mountIntersections } = await import("@semiotic-experiment/chart-feeds")
    const host = document.body.appendChild(document.createElement("div"))
    host.id = "record-check"
    const sets = await mountIntersections(host, { sets: ["Clay", "Print"],
      data: [{ id: "A", sets: ["Clay"] }, { id: "B", sets: ["Print"] }] })
    const bars = mountChart(host, { chart: "bar", version: 3, plot: { width: 240, height: 100 },
      rows: [{ id: "A", category: "A", value: 1 }, { id: "B", category: "B", value: 2 }],
    }, { renderer: "svg", animation: false })
    const group = await linkCharts("classes", { sets: { chart: sets }, bars: { chart: bars, members: "id" } })
    const id = sets.contributorFrame().marks.find(mark => mark.members.includes("A")).id
    sets.select(id)
    sets.push({ id: "C", sets: ["Clay"] })
    await group.refresh()
    if (group.state()?.members.join() !== "A" || !group.state().matches.some(m => m.view === "sets" && m.relation === "part-of"))
      throw Error("Changing a selected intersection to mixed dropped or expanded its pin")
    sets.select(null)
    if (group.state()) throw Error("An explicit clear left a mixed pin")
    window.recordLinks = group
    window.focusRecord = id => {
      sets.highlightSurface().focusMark(id)
      const { hovered, focused } = sets.state()
      return [hovered, focused?.id]
    }
    window.removeRecords = () => {
      group.dispose()
      sets.dispose()
      bars.dispose()
      host.remove()
      delete window.removeRecords
      delete window.recordLinks
      delete window.focusRecord
    }
  })
  const host = page.locator("#record-check")
  const reading = () => page.evaluate(() => window.recordLinks.state()?.source.view)
  const record = host.locator("[data-record-mark] [data-bar]").first()
  try {
    await host.locator('rect[data-source-id="A"]').focus()
    assert.equal(await reading(), "bars")
    await record.hover()
    assert.equal(await reading(), "sets")
    await page.mouse.move(0, 0)
    assert.equal(await reading(), "bars")
    await page.keyboard.press("Escape")
    await record.hover()
    assert.equal(await reading(), "sets")
    await page.keyboard.press("Escape")
    assert.equal(await host.locator("[data-link-highlights],[data-link-relation]").count(), 0)
    await page.mouse.move(0, 0)
    await record.hover()
    const id = await page.evaluate(() => window.recordLinks.state().source.id)
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.deepEqual(await page.evaluate(id => window.focusRecord(id), id), [null, id])
      await page.keyboard.press("Escape")
      assert.equal(await reading(), undefined)
    }
    if (engine === "chromium") {
      await page.evaluate(() => window.recordLinks.pin({ view: "bars", id: "B" }))
      const layer = host.locator("[data-link-highlights]").first()
      const before = await layer.evaluate(canvas => canvas.toDataURL())
      await page.emulateMedia({ forcedColors: "active" })
      await page.waitForFunction(before => document.querySelector("#record-check [data-link-highlights]")?.toDataURL() !== before, before)
      await page.emulateMedia({ forcedColors: "none" })
      await page.waitForFunction(before => document.querySelector("#record-check [data-link-highlights]")?.toDataURL() === before, before)
    }
  } finally { await page.evaluate(() => window.removeRecords()) }
  for (const mode of ["disabled", "empty"]) {
    await page.evaluate(async mode => {
      const { linkCharts } = await import("@semiotic-experiment/static-host")
      const { mountIntersections } = await import("@semiotic-experiment/chart-feeds")
      const host = document.body.appendChild(document.createElement("div"))
      host.id = "record-check"
      const chart = await mountIntersections(host, { sets: ["Clay"], data: [{ id: "A", sets: ["Clay"] }] },
        { tooltip: mode === "disabled" ? false : () => "" })
      const group = await linkCharts(mode, { sets: { chart } })
      window.removeRecords = () => { group.dispose(); chart.dispose(); host.remove(); delete window.removeRecords }
    }, mode)
    try {
      await page.mouse.move(0, 0)
      await record.hover()
      assert.equal(await host.locator("[data-link-highlights]").count(), 1)
      assert.equal(await host.getByRole("tooltip").count(), 0)
      await page.keyboard.press("Escape")
      assert.equal(await host.locator("[data-link-highlights],[data-link-relation]").count(), 0)
    } finally { await page.evaluate(() => window.removeRecords()) }
  }
}

export async function checkLinkedFlow(page, { nodes, edges, plot }) {
  await page.evaluate(async request => {
    const { mountSankey } = await import("@semiotic-experiment/chart-feeds")
    const { linkCharts, mountChart } = await import("@semiotic-experiment/static-host")
    const host = document.createElement("div")
    host.id = "linked-flow"
    document.body.append(host)
    const flow = await mountSankey(host, request)
    const totals = mountChart(host, { version: 3, chart: "bar", plot: request.plot,
      rows: [{ id: "all", category: "All transfers", value: request.edges.reduce((sum, edge) => sum + edge.value, 0) }],
    }, { renderer: "svg", animation: false })
    const links = await linkCharts("transfers", {
      flow: { chart: flow },
      totals: { chart: totals, members: () => request.edges.map(edge => edge.id) },
    })
    window.focusFlow = () => {
      const id = flow.state().hovered?.id
      flow.highlightSurface().focusMark(id)
      const { focused, hovered } = flow.state()
      return [id, focused?.id, hovered]
    }
    window.removeFlow = () => {
      delete window.focusFlow
      links.dispose()
      totals.dispose()
      flow.dispose()
      host.remove()
      delete window.removeFlow
    }
  }, { nodes, edges, plot })
  const host = page.locator("#linked-flow")
  const sankey = host.locator("[data-sankey]")
  try {
    for (const width of ["480px", "246px"]) {
      await host.evaluate((el, width) => { el.style.width = width }, width)
      await hoverCanvasReading(sankey, /ns · North → South · 5/)
      assert.equal(await host.locator("[data-link-highlights]").count(), 2)
      assert.equal(await host.locator('[data-link-relation="part-of"]').count(), 3, "both adjacent nodes and the total")
      assert.deepEqual(await page.evaluate(() => window.focusFlow()), ["link:ns", "link:ns", null])
      assert.match(await sankey.locator("[data-reading]").textContent(), /ns · North → South · 5/)
      await page.keyboard.press("Escape")
      await sankey.getByRole("tooltip").waitFor({ state: "hidden" })
      assert.equal(await host.locator("[data-link-highlights]").count(), 0)
    }
  } finally { await page.evaluate(() => window.removeFlow()) }
}

// Run inside the clean packed consumer. Join every mounted chart to the
// same deliberately different aggregation, without changing its own styling.
export async function installCrossHighlightCheck() {
  const { linkCharts, mountChart } = await import("@semiotic-experiment/static-host")
  const host = document.createElement("div")
  document.body.append(host)
  const sets = { equal: [7, "A"], subset: [7], superset: [7, "A", "B"], mixed: ["A", "B"], separate: ["7"] }
  const reference = mountChart(host, {
    version: 3, chart: "bar", plot: { width: 300, height: 135 },
    rows: Object.keys(sets).map(id => ({ id, category: id, value: sets[id].length })),
  }, { renderer: "svg", animation: false })
  await reference.ready
  // Two keys share A, and the first key owns more than one reading.
  // The key named "equal" shares its name with an ordinary mark.
  let omitted = false
  const overlapping = await linkCharts("overlap", {
    totals: { chart: reference, members: row => omitted && row.id !== "separate" ? [] : sets[row.id], legend: {
      container: host, title: "Overlapping sets",
      entries: [{ label: "equal", fill: "blue" }, { label: "mixed", fill: "orange" }],
      series: ({ id }) => id === "equal" || id === "subset" ? "equal" : id === "mixed" ? id : undefined,
    } },
  })
  try {
    const [first, second] = host.querySelectorAll('[role="toolbar"] button')
    overlapping.pin({ view: "totals", id: "separate" })
    first.click()
    second.click()
    const state = overlapping.state()
    if (state.members.length !== 3 || !state.matches.some(m => m.id === "superset" && m.relation === "shared") ||
        state.legendMatches.some(m => m.relation !== "part-of") || state.matches.some(m => m.id === "separate"))
      throw Error("Overlapping legend keys expanded beyond their distinct source records")
    overlapping.setStyles({ "part-of": { stroke: "#005bad" } })
    if (getComputedStyle(first).textDecorationColor !== "rgb(0, 91, 173)") throw Error("Legend lost the custom relation style")
    overlapping.preview({ view: "totals", id: "separate" })
    if (overlapping.state().members.length !== 4) throw Error("A mark preview hid the locked records")
    overlapping.preview(null)
    overlapping.suspend()
    await overlapping.refresh()
    if (overlapping.state().members.length !== 3) throw Error("Refresh lost locked records")
    omitted = true
    await overlapping.refresh()
    if (overlapping.state() || first.getAttribute("aria-pressed") !== "true")
      throw Error("An empty locked key must not display an unrelated pin")
    omitted = false
    await overlapping.refresh()
    if (overlapping.state()?.members.length !== 3) throw Error("Keys did not recover when the filter cleared")
    overlapping.clearLegends()
    if (overlapping.state()?.members[0] !== "7") throw Error("Clearing the legend lost the previous mark pin")
    omitted = true
    await overlapping.refresh()
    first.focus()
    if (overlapping.state()) throw Error("Focusing an empty key restored an unrelated pin")
    first.blur()
    if (overlapping.state()?.members[0] !== "7") throw Error("Leaving an empty key lost the previous mark pin")
    second.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse" }))
    if (overlapping.state()) throw Error("Hovering an empty key restored an unrelated pin")
    second.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }))
    if (overlapping.state()?.members[0] !== "7") throw Error("Leaving an empty key lost the previous mark pin")
  } finally { overlapping.dispose() }
  const checked = new Set()
  const automatic = new Set()
  const feeds = await import("@semiotic-experiment/chart-feeds")
  const plot = { width: 320, height: 170 }
  const x = { start: 0, step: 2, bins: 2 }
  const records = await feeds.mountHistogram(host, { x, idField: "key", xField: "x" }, { animation: false })
  // These native fixtures contain untraced totals, group-local sample IDs or
  // anonymous counts. Supply record IDs through their dedicated input paths.
  const inputs = ["a", "b"].map(sourceId => ({ sourceId, value: 1 }))
  const trace = { unit: "events", aggregate: "count", revision: 1, inputs }
  const cell = { series: ["One"], rows: [{ id: "Day", values: [2] }],
    barTraces: [{ ...trace, category: "Day", series: "One" }] }
  const data = inputs.map(({ sourceId }, i) => ({ id: sourceId, x: i, y: i }))
  const counts = { data, x, xField: "x", idField: "id" }
  const identified = {
    BarChart: () => mountChart(host, { version: 3, chart: "bar", plot,
      rows: [{ id: "Day", category: "Day", value: 2, barTrace: trace }] }, { animation: false }),
    GroupedBarChart: () => feeds.mountGroupedBar(host, { plot, data: cell }),
    StackedBarChart: () => feeds.mountStackedBar(host, { plot, data: cell }),
    Histogram: () => feeds.mountHistogram(host, counts, { animation: false }),
    Heatmap: () => feeds.mountHeatmap(host, { ...counts, y: x, yField: "y", aggregation: "count" }, { animation: false }),
  }
  for (const type of ["Dot", "Swarm", "Box", "Violin"]) {
    identified[type + "Plot"] = () => feeds["mount" + type](host, { plot,
      data: { groups: [{ id: "One", samples: [{ id: "a", value: 1 }, { id: "b", value: 3 }] }] } })
  }
  window.checkCrossHighlights = async (component, chart, element, page) => {
    const require = (ok, reason) => { if (!ok) throw Error(component + " · " + reason) }
    const row = page.table.rows.find(({ shape }) => shape && (shape.kind === "rect"
      ? shape.width > 0 && shape.height > 0 : shape.radius > 0))
    require(row, "fixture needs a drawn target")
    if (["Histogram", "Heatmap", "WaterfallChart", "Treemap"].includes(component)) {
      const reading = chart.highlightSurface().readMarks()
      const byId = new Map(Array.from(reading.rows, mark => [mark.id, mark]))
      for (const expected of page.table.rows) {
        if (!expected.shape) continue
        const mark = byId.get(expected.id)
        const values = ({ rowIndex, cells, shape, details }) => JSON.stringify({ rowIndex, cells,
          box: [shape.x, shape.y, shape.width, shape.height], details }, (key, value) =>
          value && typeof value === "object" && !Array.isArray(value)
            ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value)
        require(mark && values(mark) === values(expected), "Committed reading differs from semantic row " + expected.id)
      }
    }
    if (!automatic.has(component) && component !== "TileMap") {
      const target = identified[component] ? await identified[component]() : chart
      try {
        await target.ready
        await verifyAutomatic(target, target === chart ? page : await target.semanticScene())
      } finally { if (target !== chart) target.dispose() }
    }
    async function verifyAutomatic(target, scene) {
      const retained = target.contributorFrame()
      const visible = new Set(scene.table.rows.filter(({ shape }) => shape && (shape.kind === "rect"
        ? shape.width > 0 && shape.height > 0 : shape.radius > 0)).map(r => r.id))
      const sample = retained.marks.find(m => visible.has(m.id) && m.members.length)
      require(sample, "Missing source IDs for the displayed marks")
      const record = sample.members[0]
      if (component === "DependencyForestChart") {
        const node = retained.marks.find(m => m.id === JSON.stringify(["node", ["A"]]))
        require(node?.members.join() === "ab,ca", "Lost incoming or outgoing edge")
      }
      if (component === "FlowMap")
        require(retained.marks.length > 1 && retained.marks.every(m => m.members.join() === "seam"), "Lost a clipped route")
      if (component === "ResolutionAtlasChart" || component === "BoundaryLoomChart")
        for (const { id, members } of retained.marks) {
          const [role, key] = JSON.parse(id)
          const expected = role === "member" || role === "membership" ? key.at(-1) : key[0]
          require(members.length === 1 && members[0] === expected, "Threshold changed source ID")
        }
      if (component === "DifferenceChart") require(sample.members.join() === "morning,evening", "Lost a span endpoint")
      if (component === "GaugeChart" || component === "DistanceCartogram")
        require(retained.marks.filter(m => /track|cost-ring/.test(m.id)).every(m => !m.members.length), "Linked a guide")
      records.reset([{ key: record, x: 1 }])
      const bin = records.contributorFrame().marks.find(m => m.members.length)
      const direct = await linkCharts("retained", { target: { chart: target }, reference: { chart: records } })
      try {
        direct.pin({ view: "target", id: sample.id })
        require(direct.state().matches.some(m => m.view === "reference" && m.relation === (sample.members.length > 1 ? "part-of" : "shared")),
          "Automatic source failed to reach its record")
        direct.preview({ view: "reference", id: bin.id })
        require(direct.state().matches.some(m => m.view === "target" && m.id === sample.id &&
          m.relation === (sample.members.length > 1 ? "part-of" : "shared")), "Automatic reverse match lost its sources")
        automatic.add(component)
      } finally { direct.dispose() }
    }
    const previous = chart.state()
    let calls = 0
    const group = await linkCharts("fixture", {
      reference: { chart: reference, members: row => sets[row.id] },
      target: { chart, members: target => { calls++; return row.id === target.id ? ["A", 7, 7] : [] },
        legend: { container: host, title: component, entries: [{ label: "Sample", fill: "#196783" }],
          series: target => target.id === row.id ? "Sample" : undefined } },
    })
    try {
      const reads = calls
      group.preview({ view: "target", id: row.id })
      const matches = group.state().matches.filter(mark => mark.view === "reference")
      require(matches.length === 4 && matches.map(m => m.relation).join() === "shared,part-of,part-of,overlap",
        "expected equality, both containment directions and overlap, excluding string 7")
      require(matches[2].shared === 2 && matches[2].total === 3 && matches[3].shared === 1, "wrong contributor counts")
      require(host.querySelectorAll("table [data-link-relation]").length === 4, "table lost the linked rows")
      const key = host.querySelector('[role="toolbar"] button')
      require(key?.dataset.linkRelation === "shared", "Legend missed the matching reading")
      group.preview(null)
      key.click()
      require(group.state()?.source.legend && group.state().matches.some(m => m.view === "reference" && m.relation === "shared"),
        "Legend failed to cross-highlight the reference view")
      group.clearLegends()
      require(group.state() === null && !key.hasAttribute("data-link-relation"), "Failed to clear the legend")
      group.preview({ view: "reference", id: "subset" })
      require(group.state().matches.some(mark => mark.view === "target" && mark.relation === "part-of" && mark.id === row.id),
        "reverse link lost the mark ID")
      const canvas = element.querySelector("[data-link-highlights]")
      require(canvas && getComputedStyle(canvas).pointerEvents === "none", "expected a transparent hit surface")
      const tip = canvas.parentElement.querySelector(':scope > [role="tooltip"]')
      require(!tip || canvas.compareDocumentPosition(tip) & Node.DOCUMENT_POSITION_FOLLOWING, "ink covers a tooltip")
      const pixels = () => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data
      require(pixels().some((v, i) => i % 4 === 3 && v), "no visible outline")
      group.setStyles(match => ({ stroke: match.relation === "part-of" ? "#ff00ff" : "#333", strokeWidth: 5, dash: [] }))
      const ink = pixels()
      require(ink.some((v, i) => i % 4 === 0 && v === 255 && ink[i + 1] === 0 && ink[i + 2] === 255),
        "custom styling did not reach the mark")
      require(chart.state() === previous && calls === reads, "highlighting changed chart state or rebuilt the index")
      group.preview(null)
      require(!element.querySelector("[data-link-highlights],[data-link-relation]"), "a cleared preview left ink")
      checked.add(component)
    } finally { group.dispose() }
    require(!host.querySelector('[role="toolbar"]'), "Legend left behind on disposal")
    const surface = chart.highlightSurface()
    surface.focusMark(row.id)
    const focused = chart.state().focused
    require(surface.element.contains(document.activeElement) && (focused?.sourceId ?? focused?.id) === row.id,
      "could not restore keyboard focus to " + row.id)
    require(JSON.stringify(chart.state().selected) === JSON.stringify(previous.selected), "restoring focus changed selection")
    if (["Histogram", "Heatmap", "WaterfallChart", "Treemap"].includes(component)) {
      const next = page.table.rows.find(r => r.id !== row.id && r.shape?.width > 0 && r.shape?.height > 0)
      require(next, "fixture needs a second drawn rectangle")
      surface.focusMark(next.id)
      require(chart.state().focused?.id === next.id && !chart.state().hovered, "repeated focus kept the old rectangle")
    }
    document.activeElement.blur()
  }
  window.finishCrossHighlights = () => {
    records.dispose()
    reference.dispose()
    host.remove()
    delete window.checkCrossHighlights
    delete window.finishCrossHighlights
    return { linked: [...checked].sort(), automatic: [...automatic].sort() }
  }
}

// A mark ID can survive while its contributors change. Preview the current
// membership but keep a pin on exactly the observations that were selected.
export async function checkLiveHighlights() {
  const { linkCharts } = await import("@semiotic-experiment/static-host")
  const { mountHistogram, mountGeoFrame } = await import("@semiotic-experiment/chart-feeds")
  const { mountScatterplot } = await import("@semiotic-experiment/scatter-host")
  const containers = Array.from({ length: 3 }, () => document.body.appendChild(document.createElement("div")))
  const data = [{ id: 7, x: 1, y: 3 }, { id: "7", x: 6, y: 2 }]
  const points = await mountScatterplot(containers[0], { idType: "u32", data: [data[0], { id: 8, x: 2, y: 7 }] }, { animation: false })
  const hist = await mountHistogram(containers[1], {
    data, idField: "id", xField: "x", x: { start: 0, step: 5, bins: 2 },
  }, { animation: false })
  const map = await mountGeoFrame(containers[2], { data: { lines: [{ id: "route", from: [-10, 0], to: [10, 0] }] } })
  const require = (ok, message) => { if (!ok) throw Error(message) }
  const wait = async predicate => {
    for (let i = 0; i < 60 && !predicate(); i++) await new Promise(requestAnimationFrame)
    require(predicate(), "Linked presentation did not settle")
  }
  let linked
  try {
    const { mountWaterfall } = await import("@semiotic-experiment/chart-feeds")
    for (const mount of [mountScatterplot, mountWaterfall]) {
      const owner = await mount(containers[0], { data: [{ key: "sale", x: 1, y: 2, value: 2 }],
        idField: "key" }, { animation: false })
      try {
        require(owner.contributorFrame().marks[0].members.join() === "sale", "Ignored record column")
        let refused = false
        try { await owner.push({ x: 2, y: 3, value: 3 }) } catch (error) { refused = /record ID/.test(error.message) }
        require(refused && owner.contributorFrame().marks.length === 1, "Generated a missing record ID")
      } finally { owner.dispose() }
    }
    let failed = false
    try { await linkCharts("ambiguous", { points: { chart: points } }) }
    catch (error) { failed = /contributors/.test(error.message) }
    require(failed, "Do not infer an undeclared join from labels or offsets")
    linked = await linkCharts("sources", {
      points: { chart: points, members: "id" }, bins: { chart: hist },
      routes: { chart: map, members: () => [7] },
    })
    const match = view => linked.state()?.matches.find(m => m.view === view)
    const filtered = await linkCharts("filtered", {
      points: { chart: points, members: row => row.id === 7 ? [7] : [] },
    })
    try {
      filtered.pin({ view: "points", id: 7 })
      filtered.preview({ view: "points", id: 8 })
      require(filtered.state()?.kind === "pin" && filtered.state().source.id === 7, "An excluded mark hid an active pin")
      for (const key of ["stroke", "halo"]) {
        let rejected = false
        try { filtered.setStyles({ shared: { [key]: "var(--brand)" } }) }
        catch (error) { rejected = /Invalid link style/.test(error.message) }
        require(rejected && filtered.state()?.source.id === 7, "Rejected Canvas " + key + " must preserve the last valid style")
      }
    } finally { filtered.dispose() }
    points.select(7)
    await wait(() => match("points")?.id === 7)
    require(match("bins")?.id === "bin:0" && match("routes")?.relation === "shared", "Numeric source identity lost")
    linked.preview({ view: "bins", id: "bin:1" })
    require(!match("points") && !match("routes"), "String ID leaked into the numeric group")
    linked.preview(null)
    hist.select("bin:0")
    require(linked.state().members.length === 1, "Initial pin should have a single contributor")
    const ink = () => containers[2].querySelector("[data-link-highlights]")?.toDataURL()
    const before = ink()
    map.pan(0, 15)
    await wait(() => ink() && ink() !== before)
    linked.preview({ view: "bins", id: "bin:1" })
    hist.push({ id: 8, x: 2, y: 7 })
    await wait(() => match("bins")?.id === "bin:1")
    linked.preview(null)
    require(match("bins")?.relation === "part-of" && match("bins").total === 2 && linked.state().members.length === 1,
      "A new arrival expanded the original pin")
    linked.preview({ view: "bins", id: "bin:0" })
    require(linked.state().members.length === 2, "Preview should follow the latest bin membership")
    linked.preview(null)
    hist.reset(data)
    await wait(() => !linked.state())
    linked.pin({ view: "points", id: 7 })
    await linked.refresh()
    require(match("bins")?.relation === "shared", "Explicit refresh did not recover a reused bin")
    linked.dispose()
    points.select(8)
    require(!containers.some(el => el.querySelector("[data-link-highlights],[data-link-relation]")), "Leaked link after disposal")
  } finally {
    linked?.dispose()
    map.dispose()
    points.dispose()
    hist.dispose()
    containers.forEach(el => el.remove())
  }
}
