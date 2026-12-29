import assert from "node:assert/strict"
import { withInterruptedFeed } from "./interrupted-feed.mjs"

export async function checkLinkedRecovery(page, { nodes, edges, plot }) {
  const scope = "warehouse:1"
  const batch = (offset, op, data) => ({ stream: scope, offset, op,
    rows: data.map(({ id, source, target, value }, x) => ({ id, source, target, x, y: value })) })
  const first = batch(1, "push", edges)
  const corrected = batch(2, "replace", edges.map(e => e.id === "ne" ? { ...e, source: "South", value: 8 } : e))
  const snapshot = { stream: "warehouse:2", rows: corrected.rows.map(r => ({ ...r, y: r.y + 100 })) }
  const subsequent = [1, 2, 3].map(offset => ({ stream: snapshot.stream, offset, op: "replace",
    rows: snapshot.rows.map(row => ({ ...row, y: row.y + offset - 1 })) }))
  await withInterruptedFeed(first, corrected, async (url, requested) => {
    const peak = await page.evaluate(restart, { scope, nodes, edges, plot, url })
    assert.deepEqual(requested, ["/from/1", "/from/2", "/from/1", "/from/3", "/snapshot",
      "/restarted/2", "/restarted/2", "/restarted/3", "/restarted/3"])
    console.log("Four-view dashboard replacement peak", peak)
  }, snapshot, subsequent)
  await page.evaluate(checkGrid)
  await page.evaluate(restoreTypedIds)
  await page.evaluate(readAcrossReplacement)
  await page.evaluate(restoreDismissedMarks)
  await checkLinkedBrushRecovery(page)
}

async function checkGrid() {
  const { mountChart, createLinkedDashboard } = await import("@semiotic-experiment/static-host")
  const feeds = await import("@semiotic-experiment/chart-feeds/linked")
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const host = document.body.appendChild(document.createElement("div"))
  const panels = [{ id: "summary", label: "Total <orders>", fullWidth: true },
    { id: "east", label: "East" }, { id: "west", label: "West" }]
  for (const create of [createLinkedDashboard, feeds.createLinkedDashboard]) {
    const dashboard = create(host, { maxMountedCharts: 6 })
    let mounts = 0
    const draw = slot => {
      mounts++
      return { chart: mountChart(slot, {
        version: 4, chart: "bar", plot: { width: 200, height: 90 },
        rows: [{ id: "Tue", category: "Tuesday", value: 40 }],
      }, { renderer: "svg", animation: false }), members: "id" }
    }
    try {
      host.style.width = "700px"
      const { links, views } = await dashboard.replaceGrid("days", panels, draw, { minWidth: 310, gap: 14 })
      const root = host.firstChild
      const [total, east, west] = root.children
      check(total.firstChild.textContent === panels[0].label && !total.querySelector("orders"), "Caption must be plain text")
      check(total.offsetWidth === 700 && east.offsetWidth === 343 && east.offsetTop === west.offsetTop, "Grid width or gap")
      host.style.width = "275px"
      check(east.offsetWidth === 275 && west.offsetTop > east.offsetTop, "Failed to collapse grid")
      links.pin({ view: "east", id: "Tue" })
      views.east.chart.highlightSurface().focusMark("Tue")
      const focused = document.activeElement
      const previous = links.reading()
      check(east.contains(focused) && previous.isCurrent(), "Expected a focused, readable chart")
      const refuse = async (items, options, test, build = draw) => {
        let error
        try { await dashboard.replaceGrid("days", items, build, options) } catch (reason) { error = reason }
        check(test.test(error?.message), "Expected " + test + ", received " + error)
        check(host.firstChild === root && focused === document.activeElement && previous.isCurrent() &&
          links.checkpoint().pin?.source.id === "Tue", "Lost live grid on failed replacement")
      }
      await refuse([], {}, /at least one/)
      await refuse([panels[0], panels[0]], {}, /unique/)
      await refuse([{ id: "a", label: " " }], {}, /label/)
      await refuse(panels, { gap: -1 }, /gap/)
      await refuse(panels, { minWidth: Infinity }, /minWidth/)
      await refuse([...panels, { id: "north", label: "North" }], {}, /budget/)
      check(mounts === 3, "Invalid grid created mounts")
      let staged
      await refuse(panels, {}, /interrupted/, async (slot, item) => {
        if (item.id === "east") throw Error("interrupted")
        const result = draw(slot)
        staged = slot
        return result
      })
      check(!staged.querySelector("svg"), "Failed grid retained a staged chart")
      const next = await dashboard.replaceGrid("days", [panels[2], panels[0], panels[1]], async slot => draw(slot),
        { resume: links.checkpoint() })
      check(!previous.isCurrent() && next.links.checkpoint().pin?.source.id === "Tue", "Lost pin on reorder")
      check(next.views.east.chart.highlightSurface().markId(document.activeElement) === "Tue" &&
        document.activeElement.closest("figure").dataset.panel === "east" &&
        host.querySelector("figure").dataset.panel === "west", "Expected focus to follow the panel")
    } finally {
      dashboard.dispose()
    }
    check(!host.firstChild, "Disposed grid retained charts")
  }
  host.remove()
}

// The charts in a replacement can reuse every local counter and mark ID.
// Only the published group may still answer, including after a failed swap.
async function readAcrossReplacement() {
  const { mountChart } = await import("@semiotic-experiment/static-host")
  const { createLinkedDashboard } = await import("@semiotic-experiment/chart-feeds/linked")
  const { observeLinkedAnswers, verifyChartAnswer } = await import("@semiotic-experiment/communication")
  const host = document.body.appendChild(document.createElement("div"))
  const dashboard = createLinkedDashboard(host)
  const check = (ok, message) => { if (!ok) throw Error(message) }
  let config
  const show = (amount, resume) => dashboard.replace("orders", (root, keep) => {
    const mount = request => keep(mountChart(root, { version: 4, plot: { width: 300, height: 160 }, ...request },
      { renderer: "svg", animation: false }))
    config = {
      totals: { chart: mount({ chart: "bar", rows: [
        { id: "A", category: "A", value: amount }, { id: "B", category: "B", value: 7 }
      ] }), members: row => row.id === "A" ? [1, "1"] : ["other"] },
      days: { chart: mount({ chart: "line", rows: [
        { id: "first", x: 1, y: 3 }, { id: "last", x: 2, y: amount - 3 }
      ] }), members: row => row.id === "first" ? [1] : ["1"] },
    }
    return config
  }, { resume })
  const query = {
    totals: { kind: "compare", left: "A", right: "B", column: 1 },
    days: { kind: "lookup", id: "last" },
  }
  const read = group => observeLinkedAnswers(group.links, query, { pageSize: 1 })
  try {
    // Reuse the view object while the link awaits chart readiness. Both the
    // readings and the keyboard focus map must keep the registered mount.
    const mounting = show(5)
    await Promise.resolve()
    const totals = config.totals.chart
    config.totals.chart = config.days.chart
    const original = await mounting
    const first = await read(original)
    check(first.status === "answered" && first.answers.totals.comparison.difference === -2, "Missing first comparison")
    const ids = first.members("totals", "A")
    check(Object.isFrozen(ids) && ids[0] === 1 && ids[1] === "1", "Lost typed contributors")
    totals.highlightSurface().tableFocus.restore("A")
    original.links.pin({ view: "days", id: "last" })
    const saved = original.links.checkpoint()
    let refused = false
    try { await show(11, { ...saved, scope: "unrelated" }) } catch (e) { refused = /scope/.test(e.message) }
    check(refused && first.isCurrent(), "A rejected replacement retired the visible evidence")
    const next = await show(11, saved)
    check(!first.isCurrent() && !first.members("totals", "A"), "Replacement revived previous evidence")
    check(next.views.totals.chart.highlightSurface().tableFocus.read(document.activeElement) === "A", "Lost focus on total")
    const current = await read(next)
    check(current.status === "answered" && current.answers.totals.comparison.difference === 4 &&
      current.answers.days.citations[0].cells[1] === 8, "Correction did not reach both citations")
    const stamp = answer => JSON.stringify(answer.answers.days.source)
    check(stamp(first) === stamp(current), "Test needs repeated generation and revision")
    const reading = next.links.reading()
    const pages = await Promise.all([0, 1].map(offset => reading.page("days", offset, 1)))
    check(verifyChartAnswer(current.answers.days, pages, "days") &&
      !verifyChartAnswer(first.answers.days, pages, "days"), "Mismatched citations survived replay")
    const pending = read(next)
    next.links.suspend()
    await next.links.refresh()
    check((await pending).status === "stale-source" && !current.isCurrent(), "Read crossed suspension")
    const last = await read(next)
    dashboard.dispose()
    check(last.status === "answered" && !last.isCurrent() && !next.links.reading(), "Disposed dashboard still current")
  } finally {
    dashboard.dispose()
    host.remove()
  }
}

export async function checkLinkedBrushRecovery(page) {
  await page.evaluate(restoreLinkedBrushes)
}

// A checkpoint carries what each view's brushes hold. A replacement of the
// views restores them with the pin, and a refused one leaves them where they were.
async function restoreLinkedBrushes() {
  const { createLinkedDashboard, linkCharts, mountChart } = await import("@semiotic-experiment/static-host")
  const { mountScatterplot } = await import("@semiotic-experiment/scatter-host")
  const { mountHistogram } = await import("@semiotic-experiment/chart-feeds")
  const host = document.body.appendChild(document.createElement("div"))
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const same = (actual, expected, message) =>
    check(JSON.stringify(actual) === JSON.stringify(expected), message + ": " + JSON.stringify(actual))
  const refuses = async (run, pattern) => {
    let message
    try { await run() } catch (error) { message = error.message }
    check(message !== undefined && pattern.test(message), "Expected a refusal like " + pattern + ", got " + message)
  }
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame) }
  // A dashboard builds its views out of the page. A link joins the brushes of a line, bar or scatterplot once the page lays them out.
  const joined = async (links, count) => {
    for (let i = 0; i < 60 && Object.keys(links.state().brushed ?? {}).length !== count; i++) await new Promise(requestAnimationFrame)
  }
  const idle = { highlight: null, brushed: null, brushing: false, passing: null }
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: "r" + i, x: i, y: i * 5 % 12 }))
  const plot = { width: 300, height: 160 }
  const build = (data, brushes = true) => async (root, keep) => ({
    trend: { chart: keep(mountChart(root, { version: 4, chart: "line", plot, rows: data,
      ...(brushes && { axes: { x: { brush: true } } }) }, { animation: false })), members: "id" },
    dots: { chart: keep(await mountScatterplot(root, { plot, idField: "id", data,
      axes: { x: { brush: true }, y: { brush: true } }, animation: false })), members: "id" },
    bins: { chart: keep(await mountHistogram(root, { plot, data, idField: "id", xField: "x",
      x: { start: 0, step: 3, bins: 4 }, axes: { x: { brush: true } } }, { animation: false })) },
  })
  const veiled = () => Array.from(host.querySelectorAll("[data-link-veiled]"), node => Number(node.dataset.linkVeiled))
  const held = { trend: { x: [2, 5] }, dots: { x: [3.5, 8.5], y: [5.5, 10.5] } }
  const dashboard = createLinkedDashboard(host)
  try {
    const first = await dashboard.replace("brushes:1", build(rows))
    const { views, links } = first
    for (const [view, extent] of Object.entries(held)) views[view].chart.brush(extent)
    links.pin({ view: "bins", id: "bin:1" })
    await settle()
    // The line holds r2 to r5 and the points hold r4 and r6.
    same([links.state().brushed, links.state().passing, veiled()], [held, ["r4"], [11, 11, 4]], "Two brushes did not meet on one record")
    same([links.state().highlight.kind, links.state().highlight.source, [...links.state().highlight.members].sort()],
      ["pin", { view: "bins", id: "bin:1" }, ["r3", "r4", "r5"]], "A pin was lost under the brushes")
    const saved = JSON.parse(JSON.stringify(links.checkpoint()))
    same(saved, { version: 1, scope: "brushes:1", locks: [], brushed: held,
      pin: { source: { view: "bins", id: "bin:1" }, members: ["r3", "r4", "r5"] } }, "A checkpoint lost a brush")
    // Editing a returned checkpoint moves no brush.
    const loose = links.checkpoint()
    try { loose.brushed.trend.x[0] = 0 } catch { /* A frozen extent refuses the edit. */ }
    same([links.checkpoint(), views.trend.chart.state().brushed], [saved, held.trend], "Mutable brush escaped through a checkpoint")

    // A write across the views retires the wash until the views are read again.
    const extra = { id: "r12", x: 4.5, y: 9 }
    links.suspend()
    same([links.state(), veiled()], [idle, []], "A suspended link kept its wash")
    await refuses(() => links.checkpoint(), /refresh/)
    await Promise.all(Object.values(views).map(({ chart }) => chart.push(extra)))
    await links.refresh()
    same([links.state().brushed, [...links.state().passing].sort(), veiled()], [held, ["r12", "r4"], [11, 11, 4]],
      "A record that arrived inside both brushes did not pass")
    same(links.checkpoint(), saved, "New records changed a saved brush or pin")

    // Fresh mounts take the saved brushes, and the pin, before they are shown.
    const all = [...rows, extra]
    const next = await dashboard.replace("brushes:1", build(all), { resume: saved })
    check(host.querySelectorAll("[data-chart-brush]").length === 3, "The replaced views were left mounted")
    await refuses(() => views.trend.chart.brush(null), /disposed/)
    same(Object.fromEntries(Object.entries(next.views).map(([view, { chart }]) => [view, chart.state().brushed])),
      { ...held, bins: null }, "A fresh mount did not take its saved brush")
    await joined(next.links, 2)
    same([next.links.state().brushed, [...next.links.state().passing].sort(), veiled()], [held, ["r12", "r4"], [11, 11, 4]],
      "A replacement lost the brushes' records")
    same([next.links.state().highlight?.kind, next.links.state().highlight?.source], ["pin", saved.pin.source], "A replacement lost the pin")
    same(next.links.checkpoint(), saved, "A restored checkpoint did not save as it was")

    // A refused replacement leaves the mounts and their brushes live.
    await refuses(() => dashboard.replace("brushes:1", build(all, false), { resume: saved }), /brush/)
    await refuses(() => dashboard.replace("brushes:2", build(all), { resume: saved }), /scope/)
    for (const brushed of [{ gone: { x: [0, 1] } }, { trend: { x: [1] } }, { trend: "all" }, { trend: { x: ["2", "5"] } }])
      await refuses(() => linkCharts("brushes:1", next.views, { resume: { ...saved, brushed } }), /Invalid linked brush/)
    await refuses(() => linkCharts("brushes:1", next.views, { resume: { ...saved, brushed: [] } }), /Invalid linked brushes/)
    await settle()
    same([next.links.checkpoint(), next.links.state().brushed, veiled()], [saved, held, [11, 11, 4]], "A refused replacement changed the brushes")

    // The way brushes combine belongs to each link, so the same checkpoint restores under another.
    const wide = await dashboard.replace("brushes:1", build(all), { resume: saved, brush: "union" })
    await joined(wide.links, 2)
    same([wide.links.state().brushed, [...wide.links.state().passing].sort(), veiled()],
      [held, ["r12", "r2", "r3", "r4", "r5", "r6"], [7, 7, 3]], "A union did not restore")
    // A reader clears one brush and the link follows with what is left.
    wide.views.trend.chart.brush(null)
    await settle()
    same([wide.links.state().brushed, [...wide.links.state().passing].sort(), wide.links.checkpoint().brushed],
      [{ dots: held.dots }, ["r12", "r4", "r6"], { dots: held.dots }], "A cleared brush stayed in the link")
    wide.links.dispose()
    same([wide.links.state(), veiled(), wide.views.dots.chart.state().brushed], [idle, [], held.dots], "A disposed link kept a wash or took a chart's brush")
  } finally {
    dashboard.dispose()
    check(!host.querySelector("[data-link-highlights], [data-link-relation], [data-chart-brush]"), "Leaked a wash or a brush after disposal")
    host.remove()
  }
}

// Escape dismisses the reading. The next arrow should still move from the
// focused mark after replacement, even when the renderer changes.
async function restoreDismissedMarks() {
  const { createLinkedDashboard, mountChart } = await import("@semiotic-experiment/static-host")
  const { mountIntersections, mountWaterfall } = await import("@semiotic-experiment/chart-feeds")
  const host = document.body.appendChild(document.createElement("div"))
  const dashboard = createLinkedDashboard(host)
  const plot = { width: 300, height: 180 }
  const data = ["A", "B", "C"].map((id, i) => ({ id, category: id, value: i + 1 }))
  const show = renderer => dashboard.replace("keys", async (root, keep) => ({
    bars: { chart: keep(mountChart(root, { chart: "bar", version: 4, plot, rows: data }, { renderer, animation: false })), members: "id" },
    falls: { chart: keep(await mountWaterfall(root, { plot, idField: "id", data }, { renderer, animation: false })), members: "id" },
    sets: { chart: keep(await mountIntersections(root, { sets: ["Clay", "Print", "Glass"],
      data: ["Clay", "Print", "Glass"].map((label, i) => ({ id: data[i].id, sets: [label] })) })) }
  }))
  const press = key => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  try {
    for (const [view, from, to] of [
      ["sets", "svg", "svg"],
      ...["bars", "falls"].flatMap(view => [["svg", "svg"], ["svg", "canvas"], ["canvas", "svg"], ["canvas", "canvas"]]
        .map(pair => [view, ...pair]))
    ]) {
      let group = await show(from)
      const chart = () => group.views[view].chart
      const surface = () => chart().highlightSurface()
      const [, { id }, next] = (await chart().semanticScene()).table.rows
      surface().focusMark(id)
      const active = document.activeElement
      if (chart().state().focused?.id !== id) throw Error(view + " missing focus before Escape")
      press("Escape")
      if (document.activeElement !== active || chart().state().focused) throw Error(view + " failed to dismiss")
      for (let swap = 0; swap < 2; swap++) {
        group = await show(to)
        if (active.isConnected || surface().markId(document.activeElement) !== id ||
            chart().state().focused || group.links.state().highlight || host.querySelector('[role="tooltip"]:not([hidden])'))
          throw Error(view + " " + from + " to " + to + " lost focus or reopened a dismissed reading")
      }
      press("ArrowRight")
      if (chart().state().focused?.id !== next.id)
        throw Error(view + " " + from + " to " + to + " did not continue from the restored mark")
    }
  } finally {
    dashboard.dispose()
    host.remove()
  }
}

// Switch hosts, reorder handles, then reuse the displayed text as a string.
async function restoreTypedIds() {
  const { createLinkedDashboard } = await import("@semiotic-experiment/static-host")
  const { mountScatterplot, mountWorkerScatter } = await import("@semiotic-experiment/scatter-host")
  const host = document.body.appendChild(document.createElement("div"))
  const dashboard = createLinkedDashboard(host)
  const show = (ids, worker = false) => dashboard.replace("scatter", async (root, keep) => {
    const data = ids.map((id, x) => ({ id, x, y: x + 1 }))
    const spec = { plot: { width: 320, height: 160 }, idType: typeof ids[0] === "string" ? "string" : "u32", capacity: ids.length, data }
    const options = { animation: false }
    const chart = keep(worker ? mountWorkerScatter(root, { version: 3, ...spec }, options) :
      await mountScatterplot(root, spec, options))
    const legend = { container: root, title: "Comparison", series: () => "Sample",
      entries: [{ label: "Sample", fill: "#194583" }] }
    return { points: { chart, legend, members: "id" } }
  })
  try {
    let group = await show([7, 8])
    const chart = () => group.views.points.chart
    const surface = () => chart().highlightSurface()
    for (const worker of [true, false]) {
      for (const shiftKey of [false, true]) {
        surface().focusMark(7)
        group = await show([8, 7, 9], worker)
        if (document.activeElement !== surface().element || chart().state().focused?.sourceId !== 7 ||
            chart().state().selected) throw Error("Lost the numeric point or selected it")
        surface().element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey, bubbles: true }))
        for (let i = 0; i < 60 && !chart().state().selected; i++) await new Promise(requestAnimationFrame)
        if (chart().state().selected?.sourceId !== 9)
          throw Error("Scatter navigation ignored restored focus, worker=" + worker + ", shift=" + shiftKey)
      }
    }
    group = await show([8, 7, 9], true)
    surface().focusMark(7)
    // Replacing the painted surface can produce all three events with
    // no pointer motion. The reader is still using the keyboard.
    const plot = surface().element
    const canvas = plot.querySelector("canvas")
    const { left, top } = plot.getBoundingClientRect()
    const point = { clientX: left + 1, clientY: top + 1, bubbles: true }
    plot.dispatchEvent(new PointerEvent("pointerout", { ...point, relatedTarget: canvas }))
    canvas.dispatchEvent(new PointerEvent("pointerover", { ...point, relatedTarget: plot }))
    canvas.dispatchEvent(new PointerEvent("pointermove", point))
    if (chart().state().focused?.sourceId !== 7) throw Error("Stationary pointer displaced keyboard focus")
    canvas.dispatchEvent(new PointerEvent("pointermove", { ...point, clientX: left + 4 }))
    if (chart().state().focused) throw Error("Real motion did not resume pointer inspection")
    group = await show([8, 7, 9], true)
    if (chart().state().focused?.sourceId !== 7) throw Error("Pointer inspection lost the keyboard cursor")
    surface().tableFocus.restore(7)
    group = await show([7, 8])
    if (surface().tableFocus.read(document.activeElement) !== 7) throw Error("Restored an internal handle")
    group = await show(["7", "8"])
    if (document.activeElement !== host.firstElementChild) throw Error("Conflated string and numeric row keys")
    const key = () => host.querySelector('[role="toolbar"] button')
    key().focus()
    group = await show(["8", "7"])
    if (document.activeElement !== key() || group.links.checkpoint().locks.length)
      throw Error("External legend lost focus or acquired an unwanted lock")
    key().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    group = await show(["7", "8"])
    if (document.activeElement !== key() || group.links.state().highlight) throw Error("Restored a dismissed legend preview")
    surface().focusMark("7")
    group = await show(["8", "9"])
    if (document.activeElement !== host.firstElementChild || group.links.state().highlight)
      throw Error("A removed reading gave its focus or preview to another point")
  } finally {
    dashboard.dispose()
    host.remove()
  }
}

// Run in a clean browser consumer. Restart the log, charts and posting index
// together. A corrected sender must change a lock but not expand an old pin.
async function restart({ scope, nodes, edges, plot, url }) {
  const { mountLine, createLineReplay, linkCharts, createLinkedDashboard } = await import("@semiotic-experiment/static-host")
  const { mountChord, mountSankey, mountGroupedBar } = await import("@semiotic-experiment/chart-feeds")
  const check = (condition, why) => { if (!condition) throw Error(why) }
  const same = (actual, expected, why) => check(JSON.stringify(actual) === JSON.stringify(expected),
    why + ": " + JSON.stringify(actual))
  async function refuses(run, pattern) {
    try { await run() } catch (error) {
      if (pattern.test(error.message)) return
      throw error
    }
    throw Error("Expected " + pattern)
  }
  function totals(series, transfers, revision) {
    const groups = series.map(name => transfers.filter(e => e.source === name))
    return { series, rows: [{ id: "Sent", values: groups.map(g => g.length) }],
      barTraces: groups.map((group, i) => ({ category: "Sent", series: series[i], aggregate: "count",
        unit: "deliveries", revision, inputs: group.map(e => ({ sourceId: e.id, value: 1 })) })) }
  }
  async function open(saved) {
    const root = document.createElement("section")
    document.body.append(root)
    const charts = []
    let linked
    const keep = chart => { charts.push(chart); return chart }
    function dispose() {
      linked?.dispose()
      for (const chart of charts) chart.dispose()
      root.remove()
    }
    try {
      const trend = keep(mountLine(root, { animation: false, plot }))
      const log = await createLineReplay(trend, scope, saved?.log)
      const receive = async () => (await fetch(url + (log.offset + 1))).json()
      const deliveries = await receive()
      for (const delivery of deliveries) await log.apply(delivery)
      if (!saved) trend.select("ne")
      check(log.recovered && trend.state().selected?.id === "ne", "Unrecovered line selection")
      if (saved) check(log.offset === 2 && trend.state().selected.cells.includes("8"), "Lost the correction")
      const current = deliveries.at(-1).rows.map(({ id, source, target, y }) => ({ id, source, target, value: y }))
      const flow = keep(await mountSankey(root, { nodes, edges: current, plot }))
      const circle = keep(await mountChord(root, { nodes, edges: current, plot }))
      const series = saved ? ["South", "East", "North"] : ["North", "South", "East"]
      const bars = keep(await mountGroupedBar(root, { plot, legend: { interaction: "highlight" },
        data: totals(series, current, Number(Boolean(saved))) }))
      const views = { flow: { chart: flow }, circle: { chart: circle }, bars: { chart: bars },
        trend: { chart: trend, members: "id" } }
      const attach = resume => linkCharts(scope, views, { selection: false, resume })
      if (saved) {
        const { pin, locks } = saved.links
        await refuses(() => attach({ ...saved.links, scope: "other" }), /scope/)
        await refuses(() => attach({ ...saved.links, pin: { ...pin, members: ["ns", "ns"] } }), /pin/)
        await refuses(() => attach({ ...saved.links, locks: [...locks, locks[0]] }), /lock/)
        await refuses(() => attach({ ...saved.links, locks: [...locks, { view: "trend", id: "Absent" }] }), /legend/)
        check(!root.querySelector('[aria-pressed="true"][value]'), "Rejected restore changed a legend")
      }
      // A removed category cannot become a lock on a new series in its old slot.
      const resume = saved && { ...saved.links, locks: [...saved.links.locks, { view: "bars", id: "Retired" }] }
      const publications = []
      linked = await linkCharts(scope, views, { selection: false, resume,
        onChange: state => publications.push(state) })
      const button = label => [...root.querySelectorAll('[role="toolbar"] button')].find(b => b.value === label)
      if (!saved) {
        linked.pin({ view: "flow", id: "node:North" })
        button("North").click()
        button("East").click()
        linked.preview({ view: "flow", id: "link:sw" })
        const checkpoint = linked.checkpoint()
        same(checkpoint.pin.members, ["ns", "ne"], "Preview replaced original pin")
        same(checkpoint.locks.map(lock => lock.id), ["North", "East"], "Lost locks")
        const result = JSON.parse(JSON.stringify({ links: checkpoint, log: log.checkpoint() }))
        checkpoint.pin.members.pop()
        checkpoint.locks.length = 0
        same(linked.checkpoint(), result.links, "Mutable checkpoint escaped")
        let cut = false
        try { await receive() } catch { cut = true }
        check(cut, "Expected a broken connection")
        same(log.checkpoint(), result.log, "Partial delivery advanced the cursor")
        same(linked.checkpoint(), result.links, "Partial correction changed the dashboard")
        linked.suspend()
        await refuses(() => linked.checkpoint(), /refresh/)
        return result
      }
      check(publications.length === 1 && linked.state().highlight.kind === "pin", "Published a partial restart or stale preview")
      same(linked.checkpoint().locks, saved.links.locks, "An absent label was restored")
      for (const label of ["North", "East"]) check(button(label).getAttribute("aria-pressed") === "true", "Missing pressed key")
      same([...linked.state().highlight.members].sort(), ["ew", "ns"], "Locks retained the old sender")
      linked.clearLegends()
      same(linked.state().highlight.members, ["ns", "ne"], "Clearing restored locks repinned the changed node")
      const relation = (view, id) => linked.state().highlight.matches.find(m => m.view === view && m.id === id)?.relation
      check(relation("flow", "node:North") === "part-of" && relation("flow", "link:ne") === "part-of" &&
        relation("circle", "South") === "part-of" && relation("circle", "East") === "overlap" && relation("trend", "ne") === "part-of", "Wrong corrected relations")
      linked.suspend()
      await flow.reset({ nodes, edges })
      await circle.reset({ nodes, edges: [...edges, { id: "sn", source: "South", target: "North", value: 1 }] })
      await linked.refresh()
      check(!linked.state().highlight && linked.checkpoint().pin === null, "A reset must still retire the source pin")
      linked.pin({ view: "flow", id: "node:North" })
      same(circle.contributorFrame().marks.find(m => m.id === "North").members.sort(), ["ne", "ns", "sn"],
        "Lost directed transfer in a bundled chord")
      check(relation("flow", "node:North") === "shared" && relation("circle", "North") === "part-of",
        "Rebuild revived stale edge membership")

      // Expiry requires a different source namespace, even with identical IDs.
      button("North").click()
      const retired = linked.checkpoint()
      const response = await fetch(url + (log.offset + 1))
      check(response.status === 410, "Expected an expired prefix")
      const snapshot = await (await fetch(new URL((await response.json()).snapshot, url))).json()
      linked.suspend()
      const accepted = await log.resync(snapshot)
      linked.clearLegends()
      linked.dispose()
      same(accepted, { stream: "warehouse:2", offset: 0, selected: null }, "Snapshot revived a selection")
      check(!trend.state().selected && root.querySelector("[data-reading]").textContent.includes("New stream"),
        "Snapshot did not announce the fallback")
      const fresh = snapshot.rows.map(({ id, source, target, y }) => ({ id, source, target, value: y }))
      await flow.reset({ nodes, edges: fresh })
      await circle.reset({ nodes, edges: fresh })
      await bars.reset(totals(series, fresh, 2))
      await refuses(() => linkCharts(log.stream, views, { resume: retired }), /scope/)
      linked = await linkCharts(log.stream, views)
      check(!linked.state().highlight && !linked.checkpoint().locks.length, "New stream inherited a lock")
      trend.select("ne")
      check(trend.state().selected.cells.includes("108") && linked.state().highlight?.members[0] === "ne", "Cannot select in new stream")
      return snapshot
    } finally { dispose() }
  }
  const saved = await open()
  const snapshot = await open(saved)

  // Stage the same replacement from the HTTP snapshot. Even a refusal from
  // the final chart must leave the source cursor, focus and links usable.
  const host = document.createElement("section")
  const status = document.createElement("h2")
  status.tabIndex = -1
  status.textContent = "Transfers"
  document.body.append(status, host)
  await refuses(() => createLinkedDashboard(host, { maxMountedCharts: 0 }), /budget/)
  const dashboard = createLinkedDashboard(host, { maxMountedCharts: 8, focusFallback: status })
  const changes = []
  const peak = { mounts: 0, canvasBytes: 0 }
  function replace(next, { invalid, resume, cursor, deliveries, reverse, extra } = {}) {
    return dashboard.replace(next?.stream ?? scope, async (root, keep) => {
      const slots = host.childElementCount ? 4 : 8
      check(keep.remaining === slots, "A prior replacement stranded mounts")
      const trend = keep(mountLine(root, { animation: false, plot, units: { y: { currency: "USD" } } }))
      check(keep(trend) === trend && keep.remaining === slots - 1, "Repeated registration consumed another slot")
      const log = await createLineReplay(trend, cursor ? next.stream : scope, cursor)
      if (cursor) {
        for (const delivery of deliveries) await log.apply(delivery)
        check(log.recovered, "Did not replay to the saved cursor")
      } else if (next) await log.resync(next)
      else await log.apply({ stream: scope, op: "push", offset: 1,
        rows: edges.map(({ id, value }, x) => ({ id, x, y: value })) })
      const rows = deliveries?.at(-1).rows ?? next?.rows
      const transfers = rows ? rows.map(({ id, source, target, y }) => ({ id, source, target, value: y })) : edges
      const flow = keep(await mountSankey(root, { plot, nodes, edges: transfers }))
      const bars = keep(await mountGroupedBar(root, { plot, legend: { interaction: "highlight" },
        data: totals(reverse ? ["East", "South", "North"] : ["North", "South", "East"], transfers, next ? 2 : 1) }))
      check(!root.isConnected, "A staged view entered the document")
      const circle = keep(await mountChord(root, { plot, edges: transfers, nodes: invalid ? [...nodes, nodes[0]] : nodes }))
      check(keep.remaining === slots - 4, "Wrong combined chart budget")
      peak.mounts = Math.max(peak.mounts, 8 - keep.remaining)
      const canvases = [...host.querySelectorAll("canvas"), ...root.querySelectorAll("canvas")]
      peak.canvasBytes = Math.max(peak.canvasBytes, canvases.reduce((total, c) => total + c.width * c.height * 4, 0))
      if (extra) keep(extra)
      return { trend: { chart: trend, log, members: "id" }, flow: { chart: flow }, bars: { chart: bars }, circle: { chart: circle } }
    }, { resume, onChange: state => changes.push(state) })
  }
  try {
    const first = await replace()
    first.views.trend.chart.select("ne")
    const key = host.querySelector('[role="toolbar"] button[value="North"]')
    key.click()
    key.focus()
    const before = first.links.checkpoint()
    const cursor = first.views.trend.log.checkpoint()
    const count = changes.length
    check(before.pin?.source.id === "ne" && before.locks.length === 1 && cursor.offset === 1, "Missing initial choices")
    await refuses(() => replace(snapshot, { invalid: true }), /invalid or duplicate/)
    await refuses(() => replace(snapshot, { resume: before }), /scope/)
    let released = 0
    await refuses(() => replace(snapshot, { extra: { dispose() { released++ } } }), /budget/)
    check(released === 1, "Surplus chart was not released exactly once")
    same(first.links.checkpoint(), before, "Failed replacement changed a pin or lock")
    same(first.views.trend.log.checkpoint(), cursor, "Failed replacement advanced the cursor")
    check(changes.length === count && host.childElementCount === 1 && document.activeElement === key,
      "Failed replacement published a change or stole focus")
    key.click()
    check(!first.links.checkpoint().locks.length, "Old controls stopped working")
    const retry = replace(snapshot)
    await refuses(() => replace(snapshot), /pending/)
    const fresh = await retry
    check(document.activeElement === status, "Reused a focused key across different streams")
    check(!key.isConnected && !fresh.links.state().highlight && changes.at(-1).highlight === null, "Retry retained an old choice")
    same(fresh.views.trend.log.checkpoint(), { stream: snapshot.stream, offset: 0, selected: null }, "Wrong new cursor")
    await refuses(() => first.links.checkpoint(), /refresh/)
    fresh.views.trend.chart.select("ne")
    check(fresh.views.trend.chart.state().selected.cells.includes("USD 108.00") &&
      fresh.links.state().highlight.matches.some(m => m.view === "flow" && m.id === "link:ne"), "Retry lost corrected links")
    const delivery = { stream: snapshot.stream, offset: 1, op: "replace", rows: snapshot.rows }
    const { log } = fresh.views.trend
    check(await log.apply(delivery) === "accepted" && await log.apply(delivery) === "duplicate", "Retry replayed a correction twice")
    same(log.checkpoint(), { stream: snapshot.stream, offset: 1, selected: "ne" }, "Retry lost the new selection")
    let live = fresh
    const north = () => host.querySelector('[role="toolbar"] button[value="North"]')
    north().click()
    north().focus()
    let deliveries
    for (const offset of [2, 3]) {
      const cursor = live.views.trend.log.checkpoint()
      const resume = live.links.checkpoint()
      const active = document.activeElement
      const count = changes.length
      const receive = async () => (await fetch(new URL("/restarted/" + (cursor.offset + 1), url))).json()
      let cut = false
      try { await receive() } catch { cut = true }
      check(cut && document.activeElement === active, "Interrupted retry moved focus")
      same(live.views.trend.log.checkpoint(), cursor, "Broken response advanced the accepted stream")
      same(live.links.checkpoint(), resume, "Broken response changed the restored choices")
      deliveries = await receive()
      live = await replace(snapshot, { cursor, deliveries, resume, reverse: offset === 2 })
      check(changes.length === count + 1 && !active.isConnected, "Swap published intermediate highlights")
      same(live.links.checkpoint(), resume, "Lost a pin or lock on reconnect")
      same(live.views.trend.log.checkpoint(), { ...cursor, offset }, "Lost selection on reconnect")
      check(live.views.trend.chart.state().selected.cells.includes("USD " + (107 + offset) + ".00"),
        "Did not present the correction")
      if (offset === 2) {
        check(document.activeElement === north() && north().getAttribute("aria-pressed") === "true",
          "Focused the wrong reordered legend key")
        check(live.views.trend.chart.focusMark("ns"), "Cannot focus another reading")
      } else {
        check(live.views.trend.chart.state().focused?.id === "ns" &&
          live.views.trend.chart.highlightSurface().element.contains(document.activeElement), "Lost focused reading")
      }
    }
    const savedGroup = { deliveries, cursor: live.views.trend.log.checkpoint(), resume: live.links.checkpoint() }
    live.views.flow.chart.highlightSurface().focusMark("node:South")
    live = await replace(snapshot, savedGroup)
    check(live.views.flow.chart.state().focused?.id === "node:South", "Lost network canvas focus")
    const table = () => live.views.flow.chart.highlightSurface().tableFocus
    table().restore("node:North")
    live = await replace(snapshot, savedGroup)
    check(table().read(document.activeElement) === "node:North", "Lost the focused table row")
    const continuing = replace(snapshot, savedGroup)
    status.focus()
    await continuing
    check(document.activeElement === status, "Stole focus while preparing a replacement")
    check(peak.mounts === 8 && peak.canvasBytes > 0, "Missing replacement footprint")
    const pending = replace(snapshot)
    dashboard.dispose()
    await refuses(() => pending, /disposed/i)
    check(!host.childElementCount, "Late build republished after disposal")
    return peak
  } finally {
    dashboard.dispose()
    host.remove()
    status.remove()
  }
}
