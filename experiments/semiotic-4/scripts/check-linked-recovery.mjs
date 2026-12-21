import assert from "node:assert/strict"
import { withInterruptedFeed } from "./interrupted-feed.mjs"

export async function checkLinkedRecovery(page, { nodes, edges, plot }) {
  const scope = "warehouse:1"
  const batch = (offset, op, data) => ({ stream: scope, offset, op,
    rows: data.map(({ id, source, target, value }, x) => ({ id, source, target, x, y: value })) })
  const first = batch(1, "push", edges)
  const corrected = batch(2, "replace", edges.map(e => e.id === "ne" ? { ...e, source: "South", value: 8 } : e))
  const snapshot = { stream: "warehouse:2", rows: corrected.rows.map(r => ({ ...r, y: r.y + 100 })) }
  await withInterruptedFeed(first, corrected, async (url, requested) => {
    await page.evaluate(restart, { scope, nodes, edges, plot, url })
    assert.deepEqual(requested, ["/from/1", "/from/2", "/from/1", "/from/3", "/snapshot"])
  }, snapshot)
}

// Run in a clean browser consumer. Restart the log, charts and posting index
// together. A corrected sender must change a lock but not expand an old pin.
async function restart({ scope, nodes, edges, plot, url }) {
  const { mountLine, createLineReplay, linkCharts } = await import("@semiotic-experiment/static-host")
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
      function totals(transfers, revision) {
        const groups = series.map(name => transfers.filter(e => e.source === name))
        return { series, rows: [{ id: "Sent", values: groups.map(g => g.length) }],
          barTraces: groups.map((group, i) => ({ category: "Sent", series: series[i], aggregate: "count",
            unit: "deliveries", revision, inputs: group.map(e => ({ sourceId: e.id, value: 1 })) })) }
      }
      const bars = keep(await mountGroupedBar(root, { plot, legendInteraction: "highlight",
        data: totals(current, Number(Boolean(saved))) }))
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
      check(publications.length === 1 && linked.state().kind === "pin", "Published a partial restart or stale preview")
      same(linked.checkpoint().locks, saved.links.locks, "An absent label was restored")
      for (const label of ["North", "East"]) check(button(label).getAttribute("aria-pressed") === "true", "Missing pressed key")
      same([...linked.state().members].sort(), ["ew", "ns"], "Locks retained the old sender")
      linked.clearLegends()
      same(linked.state().members, ["ns", "ne"], "Clearing restored locks repinned the changed node")
      const relation = (view, id) => linked.state().matches.find(m => m.view === view && m.id === id)?.relation
      check(relation("flow", "node:North") === "part-of" && relation("flow", "link:ne") === "part-of" &&
        relation("circle", "South") === "part-of" && relation("circle", "East") === "overlap" && relation("trend", "ne") === "part-of", "Wrong corrected relations")
      linked.suspend()
      await flow.reset({ nodes, edges })
      await circle.reset({ nodes, edges: [...edges, { id: "sn", source: "South", target: "North", value: 1 }] })
      await linked.refresh()
      check(!linked.state() && linked.checkpoint().pin === null, "A reset must still retire the source pin")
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
      await bars.reset(totals(fresh, 2))
      await refuses(() => linkCharts(log.stream, views, { resume: retired }), /scope/)
      linked = await linkCharts(log.stream, views)
      check(!linked.state() && !linked.checkpoint().locks.length, "New stream inherited a lock")
      trend.select("ne")
      check(trend.state().selected.cells.includes("108") && linked.state()?.members[0] === "ne", "Cannot select in new stream")
    } finally { dispose() }
  }
  const saved = await open()
  await open(saved)
}
