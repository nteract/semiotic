// A live chart keeps changing what it draws. A window grows, a ranking swaps
// its rows and a median moves to other records. Pointing at any of them has to
// mark the records it counts now, and a record left out has to say why.
import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [feeds, host, communication] = process.argv.slice(2)
assert.ok(communication, "Expected the installed chart-feeds, static-host and communication tarballs")
const scope = "@semiotic-experiment/"
const extras = [["static-host", host], ["communication", communication]]
  .map(([name, tarball]) => ({ name: scope + name, specifier: scope + name, tarball }))
const call = (id, route, at, ms) => ({ id, route, at, ms })
const first = [
  call("c1", "Search", 2, 40), call("c2", "Cart", 5, 90), call("c3", "Home", 12, 10), call("c4", "Search", 14, 60),
  call("c5", "Pay", 16, null), call("c6", "Home", 27, 30), call("c7", "Pay", 24, 20),
  // The window from 0 closed long ago, and nothing was ever drawn from 60.
  call("c8", "Cart", 3, 50), call("c9", "Search", 31, 20), call("c10", "Home", 33, 5),
]
const size = 10, lateness = 4

await withPackedBrowser(feeds, async ({ page, browserEngine }) => {
  await page.evaluate(async ({ scope, size, lateness }) => {
    const { linkCharts, mountChart, mountLine } = await import(scope + "static-host")
    const { explainTotalChange, rankTrace, readTrace, traceRecords, traceWindows } = await import(scope + "communication")
    const main = document.querySelector("main")
    const place = name => {
      const el = main.appendChild(document.createElement("section"))
      el.id = name
      return el
    }
    const plot = { width: 320, height: 130 }, still = { animation: false }
    const windows = (title, stat, extra) => ({ title, axes: { x: { label: "Time" }, y: { label: "ms" } }, plot, xField: "at", yField: "ms", eventTime: { lateness },
      aggregate: { size, stat, contributors: true, ...extra } })
    const views = {
      sums: mountLine(place("sums"), windows("Time per window", "sum"), still),
      peaks: mountLine(place("peaks"), windows("Slowest call", "max", { window: "hopping", size: 2 * size, hop: size }), still),
      top: mountChart(place("top"), { version: 4, chart: "bar", plot, rows: [] }, still),
      medians: mountChart(place("medians"), { version: 4, chart: "bar", plot, rows: [] }, still),
    }
    await Promise.all(Object.values(views).map(view => view.ready))
    let ledger = [], traces = {}, links
    const bars = trace => trace.groups.map(({ markId, value }) => ({ id: markId, category: markId, value }))
    // Read every trace from one ledger and the frames that are on screen now.
    async function read(revision) {
      const base = { value: "ms", unit: "ms", revision }
      const scene = async name => (await views[name].push([])).scene
      const live = { ...base, time: "at", lateness }
      traces = {
        sums: traceWindows(ledger, { ...live, scene: await scene("sums"), aggregate: "sum" }),
        peaks: traceWindows(ledger, { ...live, scene: await scene("peaks"), aggregate: "max" }),
        top: rankTrace(traceRecords(ledger, { ...base, by: "route" }), { limit: 2, rest: "Other" }),
        medians: traceRecords(ledger, { ...base, by: "route", aggregate: "median" }),
      }
      for (const name of ["top", "medians"]) await views[name].update({ version: 4, chart: "bar", plot, rows: bars(traces[name]) })
    }
    const recordsOf = name => id => readTrace(traces[name]).recordsOf(id)
    Object.assign(window, {
      views,
      async arrive(rows, revision, flush) {
        links?.suspend()
        ledger = [...ledger, ...rows]
        for (const name of ["sums", "peaks"]) {
          await views[name].push(rows)
          if (flush) await views[name].flush()
        }
        await read(revision)
        // The windows name their own records. Only the bars need a trace.
        links ??= window.links = await linkCharts("calls", { sums: { chart: views.sums }, peaks: { chart: views.peaks },
          top: { chart: views.top, members: "id", records: recordsOf("top") },
          medians: { chart: views.medians, members: "id", records: recordsOf("medians") } },
        { onError: error => { window.failed = error.message } })
        await links.refresh()
      },
      async replay(rows, revision) {
        window.before = traces.sums
        links.suspend()
        ledger = []
        await Promise.all([views.sums.clear(), views.peaks.clear()])
        await window.arrive(rows, revision, true)
      },
      changed: (left, right) => explainTotalChange({ before: window.before, after: traces.sums, left, right }),
      drawn: async name => (await views[name].semanticScene()).table.rows.map(row => [row.id, row.cells.findLast(cell => typeof cell === "number")]),
      follow: (name, id) => readTrace(traces[name]).follow(id),
      groups: name => traces[name].groups,
      linked() {
        const state = links.state().highlight, found = {}
        for (const { view, id, relation, shared, total } of state?.matches ?? []) (found[view] ??= {})[id] = [relation, shared, total]
        return state && { members: [...state.members].sort(), found }
      },
    })
  }, { scope, size, lateness })

  // Worked out from the calls alone. `out` are the calls no window counted.
  function behind(calls, out) {
    const counted = calls.filter(row => row.ms !== null), views = { sums: {}, peaks: {}, top: {}, medians: {} }
    const add = (view, mark, id) => (views[view][mark] ??= []).push(id)
    for (const { id, at } of counted) if (!out.includes(id)) {
      const start = Math.floor(at / size) * size
      add("sums", "window:" + start, id)
      for (const from of [start - size, start]) add("peaks", "window:" + from, id)
    }
    const total = route => counted.filter(row => row.route === route).reduce((sum, row) => sum + row.ms, 0)
    const routes = [...new Set(counted.map(row => row.route))].sort((a, b) => total(b) - total(a))
    for (const { id, route } of counted) {
      add("top", routes.indexOf(route) < 2 ? route : "Other", id)
      add("medians", route, id)
    }
    return views
  }
  function expected(marks, members) {
    const found = {}
    for (const [view, rows] of Object.entries(marks)) for (const [mark, ids] of Object.entries(rows)) {
      const shared = ids.filter(id => members.includes(id)).length
      if (!shared) continue
      const whole = shared === ids.length, all = shared === members.length;
      (found[view] ??= {})[mark] = [whole && all ? "shared" : whole || all ? "part-of" : "overlap", shared, ids.length]
    }
    return { members: [...members].sort(), found }
  }
  const median = values => (values.sort((a, b) => a - b), (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2)
  async function matches(calls, out) {
    assert.equal(await page.evaluate(() => window.failed), undefined)
    const ms = new Map(calls.map(row => [row.id, row.ms])), marks = behind(calls, out)
    for (const [view, rows] of Object.entries(marks)) {
      const drawn = Object.fromEntries(await page.evaluate(view => window.drawn(view), view))
      assert.deepEqual(Object.keys(drawn).sort(), Object.keys(rows).sort(), view)
      for (const [mark, ids] of Object.entries(rows)) {
        const values = ids.map(id => ms.get(id))
        assert.equal(drawn[mark], view === "peaks" ? Math.max(...values) : view === "medians" ? median(values) : values.reduce((a, b) => a + b, 0), view + " " + mark)
      }
    }
    return marks
  }
  async function hovers(marks, cases) {
    for (const [view, reading, mark] of cases) {
      const members = marks[view][mark]
      assert.ok(members, view + " draws " + mark)
      await hoverCanvasReading(page.locator("#" + view), reading)
      const { found } = expected(marks, members)
      assert.deepEqual(await page.evaluate(() => window.linked()), expected(marks, members), view + " " + reading)
      for (const [name, rows] of Object.entries(found)) if (name !== view)
        assert.equal(await page.locator("#" + name + " [data-link-relation]").count(), Object.keys(rows).length, view + " outlines " + name)
      await page.keyboard.press("Escape")
      await page.mouse.move(0, 0)
      await page.waitForFunction(() => window.linked() === null || !window.links.state().highlight.kind.startsWith("preview"))
    }
  }
  const reasons = (name, ids) => page.evaluate(({ name, ids }) => ids.map(id => window.follow(name, id).reason ?? "counted"), { name, ids })

  // One call has no time, one came late and two are still held.
  await page.evaluate(rows => window.arrive(rows, 0), first)
  let marks = await matches(first, ["c8", "c9", "c10"])
  assert.deepEqual(await reasons("sums", ["c1", "c5", "c8", "c9", "c10"]), ["counted", "missingValue", "late", "held", "held"])
  assert.deepEqual((await page.evaluate(() => window.groups("top"))).map(row => [row.markId, row.rank]), [["Cart", 1], ["Search", 2], ["Other", undefined]])
  await hovers(marks, [
    ["sums", /window:10\b/, "window:10"],
    ["peaks", /window:10\b/, "window:10"],
    ["top", /Other/, "Other"],
    ["medians", /Search/, "Search"],
  ])
  const twice = await page.evaluate(() => window.follow("peaks", "c4"))
  assert.deepEqual([twice.groups.map(row => row.markId), twice.group], [["window:0", "window:10"], undefined])

  // Pin a window, then let more calls in. It gains the held ones only when they
  // are released. Home passes both leaders, and the pin still means its calls.
  await page.evaluate(() => window.links.pin({ view: "sums", id: "window:20" }))
  assert.deepEqual(await page.evaluate(() => window.linked()), expected(marks, ["c6", "c7"]))
  const next = [call("c11", "Home", 36, 200), call("c12", "Pay", 29, 15), call("c13", "Cart", 47, 5), call("c14", "Home", 52, 1)]
  await page.evaluate(rows => window.arrive(rows, 1), next)
  const calls = [...first, ...next]
  marks = await matches(calls, ["c8", "c12", "c14"])
  assert.deepEqual(await page.evaluate(() => window.linked()), expected(marks, ["c6", "c7"]))
  assert.deepEqual((await page.evaluate(() => window.groups("top"))).map(row => [row.markId, row.rank, row.of]), [["Home", 1, 4], ["Cart", 2, 4], ["Other", undefined, undefined]])
  await page.evaluate(() => window.links.pin(null))
  await hovers(marks, [
    ["sums", /window:30\b/, "window:30"],
    ["top", /Home/, "Home"],
    ["top", /Other/, "Other"],
    ["medians", /Cart/, "Cart"],
  ])
  assert.deepEqual(await reasons("peaks", ["c12", "c14"]), ["late", "held"])
  // A median names the calls that decide it.
  const witnesses = await page.evaluate(() => ["c6", "c7"].map(id => window.follow("medians", id).group.witnessIds))
  assert.deepEqual(witnesses, [["c3"], ["c7", "c12"]])

  // The correction puts the late calls in their place and lets the held one go.
  const corrected = [...calls].sort((a, b) => a.at - b.at)
  await page.evaluate(rows => window.replay(rows, 2), corrected)
  marks = await matches(corrected, [])
  assert.deepEqual(await reasons("sums", ["c5", "c8", "c12", "c14"]), ["missingValue", "counted", "counted", "counted"])
  await hovers(marks, [["sums", /window:0\b/, "window:0"], ["peaks", /window:20\b/, "window:20"]])
  const change = await page.evaluate(() => window.changed("window:0", "window:20"))
  assert.deepEqual([change.shift, change.changes.map(row => [row.sourceId, row.before.omission, row.shift])], [35, [["c8", "late", 50], ["c12", "late", -15]]])

  // A duplicate is refused, and the windows keep the records they had.
  const refused = await page.evaluate(async () => {
    try { await window.views.sums.push([{ id: "c1", at: 60, ms: 1 }]) } catch (error) { return error.message + " " + (error.code ?? "") }
  })
  assert.match(refused ?? "", /duplicateId/)
  await matches(corrected, [])
  await page.evaluate(() => {
    window.links.dispose()
    for (const chart of Object.values(window.views)) chart.dispose()
  })
  assert.equal(await page.locator("[data-link-highlights],[data-link-relation]").count(), 0)
  console.log(browserEngine + " followed 14 calls through 2 windowed lines, a live ranking and a bar chart of medians, across 2 pushes and a correction.")
}, scope + "chart-feeds", extras)
