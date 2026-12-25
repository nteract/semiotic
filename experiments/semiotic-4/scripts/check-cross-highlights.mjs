import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

export async function checkLinkedRevisions() {
  const { observeLinkedAnswers } = await import("@semiotic-experiment/communication")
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
    const sales = await mountStackedBar(host, { plot, data: matrix(true), legend: { interaction: "highlight" } }, { animation: false })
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
      const matches = () => linked.state().highlight?.matches.filter(mark => mark.view === "sales")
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
      require(linked.state().highlight?.members.length === 2 && !matches().some(mark => mark.id === fill.id),
        "The legend lost cancelling records or counted a fill")
      key("Web").click()
      require(linked.state().highlight?.members.length === 4 && linked.state().highlight.members.includes("c"),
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
    const chart = await mount(host, mount === mountWorkerScatter ? { ...request, version: 3 } : request,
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
      const questions = { bins: { kind: "overview" }, points: { kind: "lookup", id: "R1024" } }
      const before = await observeLinkedAnswers(group, questions, { pageSize: 512 })
      require(before.status === "answered" && before.answers.points.citations[0].cells[0] === 1024 && pages === 3,
        "Missing paged scatter witness")
      const selection = await chart.dispatch({ op: "select", id: "R0", expectedRevision: chart.committedRevision })
      await chart.presented?.(selection.revision)
      require(group.state().highlight?.source.id === "R0" && reads === data.length, "Selection rebuilt scatter membership")
      require(!before.isCurrent(), "A cached mark index concealed a new selection revision")
      const pending = observeLinkedAnswers(group, { points: questions.points })
      hist.push(data[2])
      require((await pending).status === "stale-source", "An unqueried sibling changed during the lookup")
      for (let i = 0; i < 60 && !group.state().highlight; i++) await new Promise(requestAnimationFrame)
      require(group.state().highlight?.matches.some(m => m.view === "bins" && m.total === 3) && reads === data.length,
        "A sibling change should reuse unchanged scatter readings")
      group.pin({ view: "points", id: "R1024" })
      chart.animation.setPaused(true)
      const replacement = await chart.setData([{ id: "R1024", x: 2, y: 9 }])
      require(chart.state().generation === 0 && group.state().highlight?.source.id === "R1024", "A paused replacement changed visible marks")
      const paused = await observeLinkedAnswers(group, questions)
      require(paused.status === "stale-source" && !paused.answers, "Cited an unpresented replacement")
      chart.animation.setPaused(false)
      await chart.presented?.(replacement.revision)
      await group.refresh()
      require(chart.state().generation === 1 && !group.state().highlight, "A reused ID inherited the previous dataset's pin")
      const after = await observeLinkedAnswers(group, questions)
      require(after.status === "answered" && after.answers.points.source.generation === 1 &&
        after.answers.points.citations[0].cells[0] === 2, "Missing replacement citation")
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
      require(group.state().highlight?.matches[0]?.total === 1 && host.querySelector("[data-link-highlights]").toDataURL() === before,
        "Paused count chart lost its original geometry or contributors")
      // A second attachment starts while the owner is ahead of the drawing.
      mapped = await linkCharts("mapped", { counts: { chart, members: row => [row.cells[1]] } })
      mapped.pin({ view: "counts", id })
      require(mapped.state().highlight?.members[0] === 1, "A paused count row was read from pending data")
      mapped.dispose()
      require(host.querySelectorAll("[data-link-highlights]").length === 1 &&
        host.querySelector('[data-link-relation="shared"]')?.getAttribute("aria-description")?.includes("same 1 record"),
      "Removing one attachment removed the other group's table descriptions")
      chart.animation.setPaused(false)
      for (let i = 0; i < 60 && group.state().highlight?.matches[0]?.total !== 3; i++) await new Promise(requestAnimationFrame)
      require(group.state().highlight?.matches[0]?.total === 3 && group.state().highlight.members.length === 1,
        "Resuming must advance the displayed count and preserve the original pin")
    } finally { mapped?.dispose(); group?.dispose(); chart.dispose() }
  }

  const bar = (id, sourceId) => ({ id, category: id, value: 5,
    barTrace: { unit: "USD", revision: 9, aggregate: "sum", inputs: [{ sourceId, value: 5 }] } })
  const totals = mountChart(host, { version: 4, chart: "bar", plot, capacity: 2,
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
    require(regions.state().highlight?.matches[0]?.id === "North", "An unpresented bar changed the current pin")
    totals.animation.setPaused(false)
    await regions.refresh()
    require(regions.state().highlight?.matches[0]?.id === "West" && (await reader.read(totals)).trace(pin).single === "West",
      "A retained contributor did not follow the new bar after eviction")
    await totals.update({ theme: "semiotic-dark" })
    const frame = await totals.push([])
    frame.scene.rows[1].barTrace.inputs[0].sourceId = "edited"
    const reading = [...totals.highlightSurface().readMarks().rows][1]
    require(reading.details.barTrace.inputs[0].sourceId === "sale", "Restyle leaked a mutable contributor list")
    reading.details.barTrace.inputs[0].sourceId = "edited"
    require(totals.contributorFrame().marks[1].members[0] === "sale", "An edited reading changed the bar")
  } finally { regions?.dispose(); totals.dispose() }

  const chart = mountChart(host, { version: 4, chart: "line", rows: data.slice(0, 3), plot },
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
    await chart.update({ theme: "semiotic-dark" })
    await chart.push(data[3])
    interrupt = () => hist.push(data[2])
    await group.refresh()
    require(group.state().highlight?.matches.some(m => m.view === "bins" && m.total === 3) && before && ink() === before,
      "Refresh returned early or drew a pending frame over a paused line")
    chart.animation.setPaused(false)
    for (let i = 0; i < 60 && (!ink() || ink() === before); i++) await new Promise(requestAnimationFrame)
    require(ink() && ink() !== before && group.state().highlight, "The resumed line did not update its highlights")
    // A pin made during a sibling redraw must capture the pre-push bin.
    const refreshing = group.refresh()
    group.pin({ view: "bins", id: "bin:0" })
    hist.push(data[3])
    await refreshing
    require(group.state().highlight?.members.length === 3 && group.state().highlight.matches.some(m => m.view === "bins" && m.total === 4),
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
    const bars = mountChart(host, { chart: "bar", version: 4, plot: { width: 240, height: 100 },
      rows: [{ id: "A", category: "A", value: 1 }, { id: "B", category: "B", value: 2 }],
    }, { renderer: "svg", animation: false })
    const group = await linkCharts("classes", { sets: { chart: sets }, bars: { chart: bars, members: "id" } })
    const id = sets.contributorFrame().marks.find(mark => mark.members.includes("A")).id
    sets.select(id)
    sets.push({ id: "C", sets: ["Clay"] })
    await group.refresh()
    if (group.state().highlight?.members.join() !== "A" || !group.state().highlight.matches.some(m => m.view === "sets" && m.relation === "part-of"))
      throw Error("Changing a selected intersection to mixed dropped or expanded its pin")
    sets.select(null)
    if (group.state().highlight) throw Error("An explicit clear left a mixed pin")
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
  const reading = () => page.evaluate(() => window.recordLinks.state().highlight?.source.view)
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
    const id = await page.evaluate(() => window.recordLinks.state().highlight.source.id)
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

export async function checkLinkedFlow(page, { nodes, edges, plot }, mount = "mountSankey") {
  await page.evaluate(async ({ mount, ...request }) => {
    const { [mount]: open } = await import("@semiotic-experiment/chart-feeds")
    const { linkCharts, mountChart } = await import("@semiotic-experiment/static-host")
    const host = document.createElement("div")
    host.id = "linked-flow"
    document.body.append(host)
    const flow = await open(host, request)
    const totals = mountChart(host, { version: 4, chart: "bar", plot: request.plot,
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
  }, { nodes, edges, plot, mount })
  const host = page.locator("#linked-flow")
  const sankey = host.locator(mount === "mountSankey" ? "[data-sankey]" : "[data-process]")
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
  const { observeLinkedAnswers } = await import("@semiotic-experiment/communication")
  const { linkCharts, mountChart } = await import("@semiotic-experiment/static-host")
  const host = document.createElement("div")
  document.body.append(host)
  const sets = { equal: [7, "A"], subset: [7], superset: [7, "A", "B"], mixed: ["A", "B"], separate: ["7"] }
  const reference = mountChart(host, {
    version: 4, chart: "bar", plot: { width: 300, height: 135 },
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
    const state = overlapping.state().highlight
    if (state.members.length !== 3 || !state.matches.some(m => m.id === "superset" && m.relation === "shared") ||
        state.legendMatches.some(m => m.relation !== "part-of") || state.matches.some(m => m.id === "separate"))
      throw Error("Overlapping legend keys expanded beyond their distinct source records")
    overlapping.setStyles({ "part-of": { stroke: "#005bad" } })
    if (getComputedStyle(first).textDecorationColor !== "rgb(0, 91, 173)") throw Error("Legend lost the custom relation style")
    overlapping.preview({ view: "totals", id: "separate" })
    if (overlapping.state().highlight.members.length !== 4) throw Error("A mark preview hid the locked records")
    overlapping.preview(null)
    overlapping.suspend()
    await overlapping.refresh()
    if (overlapping.state().highlight.members.length !== 3) throw Error("Refresh lost locked records")
    omitted = true
    await overlapping.refresh()
    if (overlapping.state().highlight || first.getAttribute("aria-pressed") !== "true")
      throw Error("An empty locked key must not display an unrelated pin")
    omitted = false
    await overlapping.refresh()
    if (overlapping.state().highlight?.members.length !== 3) throw Error("Keys did not recover when the filter cleared")
    overlapping.clearLegends()
    if (overlapping.state().highlight?.members[0] !== "7") throw Error("Clearing the legend lost the previous mark pin")
    omitted = true
    await overlapping.refresh()
    first.focus()
    if (overlapping.state().highlight) throw Error("Focusing an empty key restored an unrelated pin")
    first.blur()
    if (overlapping.state().highlight?.members[0] !== "7") throw Error("Leaving an empty key lost the previous mark pin")
    second.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse" }))
    if (overlapping.state().highlight) throw Error("Hovering an empty key restored an unrelated pin")
    second.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }))
    if (overlapping.state().highlight?.members[0] !== "7") throw Error("Leaving an empty key lost the previous mark pin")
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
    BarChart: () => mountChart(host, { version: 4, chart: "bar", plot,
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
        require(direct.state().highlight.matches.some(m => m.view === "reference" && m.relation === (sample.members.length > 1 ? "part-of" : "shared")),
          "Automatic source failed to reach its record")
        direct.preview({ view: "reference", id: bin.id })
        require(direct.state().highlight.matches.some(m => m.view === "target" && m.id === sample.id &&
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
      const result = await observeLinkedAnswers(group, {
        target: { kind: "lookup", id: row.id }, reference: { kind: "lookup", id: "equal" },
      })
      require(result.status === "answered" && result.answers.target.citations[0].id === row.id &&
        JSON.stringify(result.answers.target.citations[0].cells) === JSON.stringify(row.cells) &&
        JSON.stringify(result.members("target", row.id)) === JSON.stringify(["A", 7]), "Wrong linked citation")
      group.preview({ view: "target", id: row.id })
      const matches = group.state().highlight.matches.filter(mark => mark.view === "reference")
      require(matches.length === 4 && matches.map(m => m.relation).join() === "shared,part-of,part-of,overlap",
        "expected equality, both containment directions and overlap, excluding string 7")
      require(matches[2].shared === 2 && matches[2].total === 3 && matches[3].shared === 1, "wrong contributor counts")
      require(host.querySelectorAll("table [data-link-relation]").length === 4, "table lost the linked rows")
      const key = host.querySelector('[role="toolbar"] button')
      require(key?.dataset.linkRelation === "shared", "Legend missed the matching reading")
      group.preview(null)
      key.click()
      require(group.state().highlight?.source.legend && group.state().highlight.matches.some(m => m.view === "reference" && m.relation === "shared"),
        "Legend failed to cross-highlight the reference view")
      group.clearLegends()
      require(group.state().highlight === null && !key.hasAttribute("data-link-relation"), "Failed to clear the legend")
      group.preview({ view: "reference", id: "subset" })
      require(group.state().highlight.matches.some(mark => mark.view === "target" && mark.relation === "part-of" && mark.id === row.id),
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
      require(result.isCurrent(), "Preview, styling or legend locks retired a source answer")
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
    const match = view => linked.state().highlight?.matches.find(m => m.view === view)
    const filtered = await linkCharts("filtered", {
      points: { chart: points, members: row => row.id === 7 ? [7] : [] },
    })
    try {
      filtered.pin({ view: "points", id: 7 })
      filtered.preview({ view: "points", id: 8 })
      require(filtered.state().highlight?.kind === "pin" && filtered.state().highlight.source.id === 7, "An excluded mark hid an active pin")
      for (const key of ["stroke", "halo"]) {
        let rejected = false
        try { filtered.setStyles({ shared: { [key]: "var(--brand)" } }) }
        catch (error) { rejected = /Invalid link style/.test(error.message) }
        require(rejected && filtered.state().highlight?.source.id === 7, "Rejected Canvas " + key + " must preserve the last valid style")
      }
    } finally { filtered.dispose() }
    points.select(7)
    await wait(() => match("points")?.id === 7)
    require(match("bins")?.id === "bin:0" && match("routes")?.relation === "shared", "Numeric source identity lost")
    linked.preview({ view: "bins", id: "bin:1" })
    require(!match("points") && !match("routes"), "String ID leaked into the numeric group")
    linked.preview(null)
    hist.select("bin:0")
    require(linked.state().highlight.members.length === 1, "Initial pin should have a single contributor")
    const ink = () => containers[2].querySelector("[data-link-highlights]")?.toDataURL()
    const before = ink()
    map.pan(0, 15)
    await wait(() => ink() && ink() !== before)
    linked.preview({ view: "bins", id: "bin:1" })
    hist.push({ id: 8, x: 2, y: 7 })
    await wait(() => match("bins")?.id === "bin:1")
    linked.preview(null)
    require(match("bins")?.relation === "part-of" && match("bins").total === 2 && linked.state().highlight.members.length === 1,
      "A new arrival expanded the original pin")
    linked.preview({ view: "bins", id: "bin:0" })
    require(linked.state().highlight.members.length === 2, "Preview should follow the latest bin membership")
    linked.preview(null)
    hist.reset(data)
    await wait(() => !linked.state().highlight)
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

/**
 * Linked brushes. A brush on the axis of any linked view names the records
 * behind the marks inside it, and every view washes out the marks the brushes
 * leave out. The views are a line and a bar on the static host, a live
 * scatterplot and a histogram from chart-feeds, joined on twelve record IDs.
 */
export async function checkLinkedBrushes(page) {
  const ids = (...numbers) => numbers.map(n => "r" + n)
  const idle = { highlight: null, brushed: null, brushing: false, passing: null }
  const part = "In the brush", of = (shared, total = 3) => part + " · " + shared + " of " + total + " records"
  const named = rows => rows.map(([id]) => id).sort()
  await page.evaluate(async () => {
    const { linkCharts, mountChart } = await import("@semiotic-experiment/static-host")
    const { mountScatterplot } = await import("@semiotic-experiment/scatter-host")
    const feeds = await import("@semiotic-experiment/chart-feeds")
    const linked = await import("@semiotic-experiment/chart-feeds/linked")
    const root = document.body.appendChild(document.createElement("div"))
    root.id = "linked-brushes"
    const stand = name => {
      const host = root.appendChild(document.createElement("div"))
      host.id = "brushed-" + name
      host.style.position = "relative"
      return host
    }
    // y is a permutation of x, so a span along one never names the records of the same span along the other.
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: "r" + i, x: i, y: i * 5 % 12 }))
    const plot = { width: 300, height: 160 }
    const trend = mountChart(stand("trend"), { version: 4, chart: "line", plot, rows, axes: { x: { brush: true } } }, { animation: false })
    const totals = mountChart(stand("totals"), { version: 4, chart: "bar", plot,
      rows: rows.map(({ id, y }) => ({ id, category: id, value: y })), axes: { y: { brush: true } } }, { animation: false })
    const dots = await mountScatterplot(stand("dots"), { plot, idField: "id", data: rows,
      axes: { x: { brush: true }, y: { brush: true } }, animation: false })
    const bins = await feeds.mountHistogram(stand("bins"), { plot, data: rows, idField: "id", xField: "x",
      x: { start: 0, step: 3, bins: 4 }, axes: { x: { brush: true } } }, { animation: false })
    const marks = await feeds.mountPlot(stand("marks"), { title: "Marks", plot, data: rows, id: "id", x: "x", y: "y",
      axes: { x: { brush: true }, y: { brush: true } } })
    await Promise.all([trend.ready, totals.ready])
    const charts = { trend, totals, dots, bins }, names = Object.keys(charts)
    const views = { trend: { chart: trend, members: "id" }, totals: { chart: totals, members: "id" },
      dots: { chart: dots, members: "id" }, bins: { chart: bins } }
    const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame) }
    const layer = name => root.querySelector("#brushed-" + name + " [data-link-highlights]")
    let links, heard = []
    window.linkedBrushes = {
      async link(options = {}) {
        links?.dispose()
        heard = []
        links = await linkCharts("brushes", views, { ...options, onChange: state => heard.push(state) })
        await settle()
        return this.read()
      },
      async brush(extents) {
        for (const [name, extent] of Object.entries(extents)) charts[name].brush(extent)
        await settle()
        return this.read()
      },
      read() {
        return {
          state: links.state(), heard: heard.splice(0),
          // How many marks of each view are washed out, or null where nothing is.
          veiled: Object.fromEntries(names.map(name => [name, layer(name)?.dataset.linkVeiled === undefined ? null : Number(layer(name).dataset.linkVeiled)])),
          // The table rows each view describes as inside the brushes.
          rows: Object.fromEntries(names.map(name => [name, Array.from(root.querySelectorAll("#brushed-" + name + " [data-link-relation=brushed]"),
            node => [node.closest("tr").dataset.sourceId ?? node.textContent, node.getAttribute("aria-description")])])),
          own: Object.fromEntries(names.map(name => [name, charts[name].state().brushed])),
          dragging: Object.fromEntries(names.map(name => [name, charts[name].state().brushing])),
        }
      },
      /** Where the brush of a view lies on the page, once it is scrolled into sight. */
      box(name) {
        const group = root.querySelector("#brushed-" + name + " [data-chart-brush]")
        group.scrollIntoView({ block: "center" })
        const { left, top, width, height } = group.getBoundingClientRect()
        return { left, top, width, height, dims: group.dataset.chartBrush }
      },
      pin(origin) { links.pin(origin) },
      /** Give the views this much room, and say how wide the page then draws the line's plot. */
      async resize(width) {
        root.style.width = width
        await settle()
        return root.querySelector("#brushed-trend [data-brush-frame]").getBoundingClientRect().width
      },
      /** How much of a view's wash is the stated red. */
      red(name) {
        const canvas = layer(name), { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height)
        let count = 0
        for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60 && data[i + 3] > 200) count++
        return count
      },
      async refused(options) {
        try { (await linkCharts("refused", views, options)).dispose() } catch (error) { return error.constructor.name + ": " + error.message }
        return null
      },
      /** The same two chart-feeds views through each package's entry point. */
      async entries() {
        links?.dispose()
        links = undefined
        marks.brush({ x: [1.5, 6.5], y: [0.5, 10.5] })
        bins.brush({ x: [3, 9] })
        const seen = []
        for (const join of [linkCharts, linked.linkCharts]) {
          const pair = await join("brushes", { marks: { chart: marks, members: "id" }, bins: { chart: bins } }, { brush: "union" })
          await settle()
          seen.push(JSON.parse(JSON.stringify({ state: pair.state(), saved: pair.checkpoint(),
            veiled: [root.querySelector("#brushed-marks [data-link-highlights]")?.dataset.linkVeiled, layer("bins")?.dataset.linkVeiled] })))
          pair.dispose()
          // Names supplied by the caller must survive the JSON checkpoint round trip.
          const named = await join("brushes", { ["__proto__"]: { chart: bins } })
          const extent = named.state().brushed
          const saved = JSON.parse(JSON.stringify(named.checkpoint()))
          named.dispose()
          bins.brush(null)
          const restored = await join("brushes", { ["__proto__"]: { chart: bins } }, { resume: saved })
          if (!Object.hasOwn(extent, "__proto__") || JSON.stringify(restored.state().brushed) !== JSON.stringify(extent))
            throw Error("Lost a brush on a view named __proto__")
          restored.dispose()
        }
        return seen
      },
      dispose() {
        links?.dispose()
        const left = { layers: root.querySelectorAll("[data-link-highlights], [data-link-relation]").length, state: links?.state(),
          own: Object.fromEntries(names.map(name => [name, charts[name].state().brushed])) }
        for (const chart of [...Object.values(charts), marks]) chart.dispose()
        root.remove()
        delete window.linkedBrushes
        return left
      },
    }
  })
  const call = (method, ...args) => page.evaluate(([method, args]) => window.linkedBrushes[method](...args), [method, args])
  try {
    // Nothing is brushed: the link says so and washes nothing out.
    const first = await call("link")
    assert.deepEqual(first.state, idle)
    assert.deepEqual(first.veiled, { trend: null, totals: null, dots: null, bins: null })

    // One brush, set through the chart. Its records are found in every view, and the rest are washed out.
    const one = await call("brush", { trend: { x: [2, 5] } })
    assert.deepEqual(one.state, { highlight: null, brushed: { trend: { x: [2, 5] } }, brushing: false, passing: ids(2, 3, 4, 5) })
    assert.deepEqual(one.heard, [one.state], "a listener hears the brush once")
    assert.deepEqual(one.veiled, { trend: 8, totals: 8, dots: 8, bins: 3 })
    for (const name of ["trend", "totals", "dots"])
      assert.deepEqual(one.rows[name], ids(2, 3, 4, 5).map(id => [id, part]), name + " describes the brushed records")
    assert.deepEqual(one.rows.bins, [["bin:0", of(1)], ["bin:1", of(3)]], "a bin says how many of its records are in the brush")

    // A second brush, drawn with the pointer across two bins of the histogram.
    const box = await call("box", "bins")
    assert.equal(box.dims, "x")
    const at = value => box.left + box.width * value / 12, middle = box.top + box.height / 2
    await page.mouse.move(at(3.5), middle)
    const over = await call("read")
    assert.deepEqual([over.state.highlight?.source, over.state.passing], [{ view: "bins", id: "bin:1" }, ids(2, 3, 4, 5)], "the pointer reads a bar under another view's brush")
    await page.mouse.down()
    await page.mouse.move(at(8.5), middle, { steps: 6 })
    const during = await call("read")
    await page.mouse.up()
    // Wait for the browser to return hover to the mark after pointer capture.
    // Do not nudge the mouse. The bar must read at the release position.
    const tip = page.locator("#brushed-bins").getByRole("tooltip")
    await tip.waitFor({ state: "visible", timeout: 3000 })
    assert.equal(await tip.innerText(), "x [6, 9), Count 3")
    const rested = await call("brush", {})
    assert.deepEqual([rested.state.highlight?.source, rested.state.brushing], [{ view: "bins", id: "bin:2" }, false], "the bar under the pointer reads again once the drag ends")
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden", timeout: 3000 })
    const drawn = await call("brush", {})
    assert.deepEqual([during.state.brushing, during.dragging.bins, during.own.bins], [true, true, { x: [3, 9] }], "the link reports a drag while it lasts")
    assert.deepEqual([during.state.passing, during.state.highlight], [ids(3, 4, 5), null], "a drag reads no mark under the pointer")
    assert.deepEqual(during.veiled, { trend: 9, totals: 9, dots: 9, bins: 3 }, "the wash follows the drag")
    assert.deepEqual(during.rows.trend, [], "rows are described once the drag settles")
    assert.ok(during.heard.length > 0 && during.heard.every(state => state.brushing), "a listener hears the drag")
    assert.deepEqual(drawn.state, { highlight: null, brushed: { trend: { x: [2, 5] }, bins: { x: [3, 9] } }, brushing: false, passing: ids(3, 4, 5) })
    assert.deepEqual([rested.heard[0].brushing, rested.heard[0].brushed, drawn.heard.at(-1)], [false, drawn.state.brushed, drawn.state], "a listener hears where the drag came to rest")
    assert.deepEqual(drawn.veiled, { trend: 9, totals: 9, dots: 9, bins: 3 })
    assert.deepEqual(drawn.rows.bins, [["bin:1", of(3)]])
    assert.deepEqual(named(drawn.rows.dots), ids(3, 4, 5))

    // A real bar under the brush still reads, and its records are highlighted across the views over the wash.
    const reading = await hoverCanvasReading(page.locator("#brushed-bins"), /\[3, 6\)/)
    assert.equal(reading, "x [3, 6), Count 3")
    const hovered = await call("read")
    assert.deepEqual(hovered.state.highlight.source, { view: "bins", id: "bin:1" })
    assert.deepEqual([...hovered.state.highlight.members].sort(), ids(3, 4, 5))
    assert.deepEqual(hovered.state.highlight.matches.filter(match => match.view === "dots").map(match => match.id).sort(), ids(3, 4, 5))
    assert.deepEqual([hovered.state.brushed, hovered.state.passing, hovered.veiled], [drawn.state.brushed, drawn.state.passing, drawn.veiled],
      "a hover leaves the brushes as they were")
    await page.mouse.move(0, 0)
    assert.deepEqual((await call("brush", {})).state, drawn.state, "the brushes outlast the hover")

    // Escape on the brush's own slider clears it, and the link follows.
    await page.locator("#brushed-bins [data-brush-part=range]").focus()
    await page.keyboard.press("Escape")
    await page.evaluate(() => document.activeElement.blur())
    const cleared = await call("brush", {})
    assert.deepEqual(cleared.state, one.state)
    assert.deepEqual(cleared.own.bins, null)

    // How two brushes combine. The line holds r2 to r5 and the bars hold the four records valued 8 to 11.
    const both = { trend: { x: [2, 5] }, totals: { y: [7.5, 11] } }
    const modes = {
      intersect: { passing: ids(2, 4), veiled: { trend: 10, totals: 10, dots: 10, bins: 4 },
        rows: { trend: ids(2, 4), totals: ids(2, 4), dots: ids(2, 4) }, bins: [["bin:0", of(1)], ["bin:1", of(1)]] },
      union: { passing: ids(2, 3, 4, 5, 7, 9), veiled: { trend: 6, totals: 6, dots: 6, bins: 3 },
        rows: { trend: ids(2, 3, 4, 5, 7, 9), totals: ids(2, 3, 4, 5, 7, 9), dots: ids(2, 3, 4, 5, 7, 9) },
        bins: [["bin:0", of(1)], ["bin:1", of(3)], ["bin:2", of(1)], ["bin:3", of(1)]] },
      // Each view shows what the other views' brushes hold, so a view's own brush hides none of its marks.
      crossfilter: { passing: ids(2, 4), veiled: { trend: 8, totals: 8, dots: 10, bins: 4 },
        rows: { trend: ids(2, 4, 7, 9), totals: ids(2, 3, 4, 5), dots: ids(2, 4) }, bins: [["bin:0", of(1)], ["bin:1", of(1)]] },
    }
    await call("brush", both)
    for (const [mode, expected] of Object.entries(modes)) {
      const found = await call("link", mode === "intersect" ? {} : { brush: mode })
      assert.deepEqual(found.state, { highlight: null, brushed: both, brushing: false, passing: found.state.passing }, mode + " reports both brushes")
      assert.deepEqual([...found.state.passing].sort(), expected.passing, mode + " passes")
      assert.deepEqual(found.veiled, expected.veiled, mode + " washes out")
      for (const [name, rows] of Object.entries(expected.rows)) assert.deepEqual(named(found.rows[name]), rows, mode + " describes " + name)
      assert.deepEqual(found.rows.bins, expected.bins, mode + " describes the bins")
      if (mode === "intersect") assert.deepEqual(await call("link", { brush: "intersect" }), found, "intersect is the default")
    }
    // A page can draw a chart smaller than its plot. Brushes set at that size hold the same records.
    const full = await call("link")
    await call("brush", { trend: null, totals: null })
    const width = await call("resize", "220px")
    assert.ok(width > 100 && width < 250, "the narrow page draws the plot smaller: " + width)
    // Whole CSS pixels are reachable by a real mouse in all three engines.
    // Check the unsnapped data values against the scaled plot, independently
    // of the sliders and of Playwright's fractional-coordinate support.
    const lineBox = await call("box", "trend")
    const pixels = [0.21, 0.62].map(fraction => Math.round(lineBox.left + fraction * lineBox.width))
    const y = Math.round(lineBox.top + lineBox.height / 2)
    await page.mouse.move(pixels[0], y)
    await page.mouse.down()
    await page.mouse.move(pixels[1], y, { steps: 6 })
    await page.mouse.up()
    await page.mouse.move(0, 0)
    const dragged = await call("brush", {})
    const values = pixels.map(pixel => (pixel - lineBox.left) / lineBox.width * 11)
    for (const end of [0, 1]) assert.ok(Math.abs(dragged.own.trend.x[end] - values[end]) < 1e-6,
      "a scaled line maps pixel " + pixels[end] + " to " + values[end] + ", got " + dragged.own.trend.x[end])
    assert.deepEqual(dragged.state.passing, ids(3, 4, 5, 6))
    await call("brush", { trend: null })
    const narrow = await call("brush", both)
    assert.deepEqual([narrow.state, narrow.veiled, narrow.rows], [full.state, full.veiled, full.rows], "a smaller drawing brushes the same records")
    assert.equal(await call("resize", ""), 300)
    assert.deepEqual((await call("brush", {})).state, full.state)

    // Told not to join them, the link leaves each brush to its own chart.
    const apart = await call("link", { brush: false })
    assert.deepEqual([apart.state, apart.own.trend, apart.own.totals], [idle, both.trend, both.totals])
    assert.deepEqual(apart.veiled, { trend: null, totals: null, dots: null, bins: null })
    const moved = await call("brush", { trend: { x: [1, 3] } })
    assert.deepEqual([moved.state, moved.heard, moved.own.trend, Object.values(moved.rows).flat()], [idle, [], { x: [1, 3] }, []])
    await call("pin", { view: "totals", id: "r4" })
    const pinned = await call("read")
    assert.deepEqual([pinned.state.highlight.source, pinned.state.brushed, pinned.veiled.trend], [{ view: "totals", id: "r4" }, null, null],
      "a link that joins no brushes still highlights")
    await call("pin", null)

    // The wash takes a stated color and strength.
    await call("brush", both)
    await call("link", { veil: { fill: "rgb(255, 0, 0)", opacity: 1 } })
    assert.ok(await call("red", "dots") > 0, "the stated wash covers the marks left out")
    await call("link")
    assert.equal(await call("red", "dots"), 0)
    assert.deepEqual([await call("refused", { brush: "all" }), await call("refused", { brush: true }), await call("refused", { veil: { opacity: 2 } })], [
      'TypeError: Expected brush to be "intersect", "union", "crossfilter" or false',
      'TypeError: Expected brush to be "intersect", "union", "crossfilter" or false',
      "TypeError: Expected a veil opacity from 0 to 1"])

    // chart-feeds links its own charts through its own entry point, to the same state.
    const [hosted, fed] = await call("entries")
    assert.deepEqual(fed, hosted, "both packages link the same views to the same state")
    assert.deepEqual([...fed.state.passing].sort(), ids(2, 3, 4, 5, 6, 7, 8))
    assert.deepEqual(Object.keys(fed.state.brushed), ["marks", "bins"])
    assert.deepEqual(fed.saved.brushed, fed.state.brushed)
  } finally {
    const left = await page.evaluate(() => window.linkedBrushes?.dispose())
    if (left) assert.equal(left.layers, 0, "a disposed link leaves no wash or description")
  }
}
