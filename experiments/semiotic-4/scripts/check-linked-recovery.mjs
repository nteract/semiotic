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
      const bars = keep(await mountGroupedBar(root, { plot, legendInteraction: "highlight",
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
      await bars.reset(totals(series, fresh, 2))
      await refuses(() => linkCharts(log.stream, views, { resume: retired }), /scope/)
      linked = await linkCharts(log.stream, views)
      check(!linked.state() && !linked.checkpoint().locks.length, "New stream inherited a lock")
      trend.select("ne")
      check(trend.state().selected.cells.includes("108") && linked.state()?.members[0] === "ne", "Cannot select in new stream")
      return snapshot
    } finally { dispose() }
  }
  const saved = await open()
  const snapshot = await open(saved)

  // Stage the same replacement from the HTTP snapshot. Even a refusal from
  // the final chart must leave the source cursor, focus and links usable.
  const host = document.createElement("section")
  document.body.append(host)
  const dashboard = createLinkedDashboard(host)
  const changes = []
  function replace(next, invalid = false, resume) {
    return dashboard.replace(next?.stream ?? scope, async (root, keep) => {
      const trend = keep(mountLine(root, { animation: false, plot, units: { y: { currency: "USD" } } }))
      const log = await createLineReplay(trend, scope)
      if (next) await log.resync(next)
      else await log.apply({ stream: scope, op: "push", offset: 1,
        rows: edges.map(({ id, value }, x) => ({ id, x, y: value })) })
      const transfers = next ? next.rows.map(({ id, source, target, y }) => ({ id, source, target, value: y })) : edges
      const flow = keep(await mountSankey(root, { plot, nodes, edges: transfers }))
      const bars = keep(await mountGroupedBar(root, { plot, legendInteraction: "highlight",
        data: totals(["North", "South", "East"], transfers, next ? 2 : 1) }))
      check(!root.isConnected, "A staged view entered the document")
      const circle = keep(await mountChord(root, { plot, edges: transfers, nodes: invalid ? [...nodes, nodes[0]] : nodes }))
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
    await refuses(() => replace(snapshot, true), /invalid or duplicate/)
    await refuses(() => replace(snapshot, false, before), /scope/)
    same(first.links.checkpoint(), before, "Failed replacement changed a pin or lock")
    same(first.views.trend.log.checkpoint(), cursor, "Failed replacement advanced the cursor")
    check(changes.length === count && host.childElementCount === 1 && document.activeElement === key,
      "Failed replacement published a change or stole focus")
    key.click()
    check(!first.links.checkpoint().locks.length, "Old controls stopped working")
    const retry = replace(snapshot)
    await refuses(() => replace(snapshot), /pending/)
    const fresh = await retry
    check(!key.isConnected && !fresh.links.state() && changes.at(-1) === null, "Retry retained an old choice")
    same(fresh.views.trend.log.checkpoint(), { stream: snapshot.stream, offset: 0, selected: null }, "Wrong new cursor")
    await refuses(() => first.links.checkpoint(), /refresh/)
    fresh.views.trend.chart.select("ne")
    check(fresh.views.trend.chart.state().selected.cells.includes("USD 108.00") &&
      fresh.links.state().matches.some(m => m.view === "flow" && m.id === "link:ne"), "Retry lost corrected links")
    const delivery = { stream: snapshot.stream, offset: 1, op: "replace", rows: snapshot.rows }
    const { log } = fresh.views.trend
    check(await log.apply(delivery) === "accepted" && await log.apply(delivery) === "duplicate", "Retry replayed a correction twice")
    same(log.checkpoint(), { stream: snapshot.stream, offset: 1, selected: "ne" }, "Retry lost the new selection")
    const pending = replace(snapshot)
    dashboard.dispose()
    await refuses(() => pending, /disposed/i)
    check(!host.childElementCount, "Late build republished after disposal")
  } finally {
    dashboard.dispose()
    host.remove()
  }
}
