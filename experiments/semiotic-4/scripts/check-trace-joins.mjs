// A chart often draws totals: a lane between two towns, a leaf of a tree, a
// slice. Pointing at one record has to mark the totals it is part of, and
// pointing at a total has to mark its records, also after a correction.
import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [feeds, host, communication] = process.argv.slice(2)
assert.ok(communication, "Expected the installed chart-feeds, static-host and communication tarballs")
const scope = "@semiotic-experiment/"
const extras = [["static-host", host], ["communication", communication]]
  .map(([name, tarball]) => ({ name: scope + name, specifier: scope + name, tarball }))
const trip = (id, from, to, day, tons) => ({ id, from, to, day, tons })
const trips = [
  trip("t1", "Mill", "Shop", "Mon", 4), trip("t2", "Mill", "Shop", "Tue", 3), trip("t3", "Mill", "Port", "Mon", 6),
  trip("t4", "Barn", "Shop", "Tue", 5), trip("t5", "Barn", "Port", "Wed", null), trip("t6", "Barn", "Port", "Wed", 2),
]
const lane = (from, to) => JSON.stringify([from, to])

await withPackedBrowser(feeds, async ({ page, browserEngine }) => {
  await page.evaluate(async ({ trips, scope }) => {
    const charts = await import(scope + "chart-feeds")
    const { linkCharts, loadContinuity, mountChart } = await import(scope + "static-host")
    const { joinTraces, readTrace, traceRecords } = await import(scope + "communication")
    const main = document.querySelector("main")
    const place = name => {
      const el = main.appendChild(document.createElement("section"))
      el.id = name
      return el
    }
    const plot = { width: 300, height: 130 }
    // One ledger, three groupings. The slices and the tree are drawn from the lanes.
    const read = (trips, revision) => {
      const measure = { value: "tons", unit: "tons", revision }
      const lanes = traceRecords(trips, { by: ["from", "to"], ...measure })
      const again = traceRecords(lanes.groups, { ...measure, id: "markId", by: row => row.keys[0], value: "value" })
      return { lanes, days: traceRecords(trips, { by: "day", ...measure }), senders: joinTraces(again, lanes) }
    }
    const requests = ({ lanes, days, senders }, trips) => {
      const towns = [...new Set(lanes.groups.flatMap(row => row.keys))]
      const edges = lanes.groups.map(({ markId: id, keys: [source, target], value }) => ({ id, source, target, value }))
      const from = senders.groups.map(row => row.markId)
      return {
        trips: { groups: [{ id: "Trips", samples: trips.filter(row => row.tons !== null).map(({ id, tons: value }) => ({ id, value })) }] },
        flow: { nodes: towns.map(id => ({ id, label: id, layer: Number(!from.includes(id)) })), edges },
        // These links have no ID of their own. The view names them the way the trace does.
        map: { nodes: towns.map(id => ({ id })), edges: edges.map(({ id: _, ...edge }) => edge) },
        tree: [{ id: "All" }, ...from.map(id => ({ id, parent: "All" })),
          ...lanes.groups.map(({ markId: id, keys: [parent], value }) => ({ id, parent, value }))],
        slices: { rows: senders.groups.map(({ markId: id, value }) => ({ id, value })) },
        days: days.groups.map(({ markId: id, value }) => ({ id, category: id, value }))
      }
    }
    let ledger = read(trips, 0), data = requests(ledger, trips)
    const recordsOf = name => id => readTrace(ledger[name]).recordsOf(id)
    const views = {
      trips: await charts.mountSwarm(place("trips"), { plot, title: "Trips", data: data.trips }, { animation: false }),
      flow: await charts.mountSankey(place("flow"), { plot, title: "Lanes", ...data.flow, animation: false }),
      map: await charts.mountNetwork(place("map"), { plot, title: "Map", data: data.map }),
      tree: await charts.mountTree(place("tree"), { plot, title: "Senders", nodes: data.tree, animation: false }),
      slices: await charts.mountPie(place("slices"), { plot, title: "Share", data: data.slices }, { animation: false }),
      days: mountChart(place("days"), { version: 4, chart: "bar", plot, rows: data.days }, { animation: false })
    }
    await views.days.ready
    const links = await linkCharts("trips", {
      trips: { chart: views.trips },
      flow: { chart: views.flow, records: recordsOf("lanes") },
      map: { chart: views.map, records: recordsOf("lanes") },
      tree: { chart: views.tree, records: recordsOf("lanes") },
      slices: { chart: views.slices, records: recordsOf("senders") },
      days: { chart: views.days, members: "id", records: recordsOf("days") }
    }, { onError: error => { window.failed = error.message } })
    const drawn = async name => Object.fromEntries((await views[name].semanticScene()).table.rows
      .map(row => [row.id, row.cells.findLast(cell => typeof cell === "number")]))
    const reading = await loadContinuity("trips")
    Object.assign(window, {
      drawn, links, views, linked: () => {
        const state = links.state().highlight
        const found = {}
        for (const { view, id, relation, shared, total } of state?.matches ?? []) (found[view] ??= {})[id] = [relation, shared, total]
        return state && { members: [...state.members].sort(), found }
      },
      async correct(trips, revision) {
        links.suspend()
        ledger = read(trips, revision)
        await draw(requests(ledger, trips))
        await links.refresh()
      },
      async draw(trips) { await draw(requests(read(trips, 9), trips)) },
      // The lower-level reader takes the same mapping.
      async follow(name, id, pin) {
        const trace = name === "slices" ? "senders" : "lanes"
        const frame = await reading.read(views[name], { records: recordsOf(trace) })
        window.pinned = pin ? window.pinned : frame.pin(id)
        const found = frame.trace(window.pinned)
        return { members: [...window.pinned.members], single: found.single, exact: found.exact, matches: found.matches.map(m => m.id) }
      },
      answer: id => ["lanes", "senders", "days"].map(name => readTrace(ledger[name]).follow(id))
    })
    async function draw(next) {
      views.trips.push(next.trips)
      await views.flow.reset(next.flow)
      await views.map.reset(next.map)
      await views.tree.reset(next.tree)
      views.slices.push(next.slices)
      await views.days.update({ version: 4, chart: "bar", plot, rows: next.days })
    }
  }, { trips, scope })
  const linked = () => page.evaluate(() => window.linked())
  const settled = async why => assert.equal(await page.evaluate(() => window.failed), undefined, why)

  // The records behind every mark, worked out from the trips alone.
  function behind(trips) {
    const counted = trips.filter(row => row.tons !== null), views = { trips: {}, flow: {}, map: {}, tree: {}, slices: {}, days: {} }
    const add = (view, mark, id) => (views[view][mark] ??= []).push(id)
    for (const { id, from, to, day } of counted) {
      add("trips", JSON.stringify(["sample", ["Trips", id]]), id)
      for (const view of ["flow", "map"]) for (const mark of ["link:" + lane(from, to), "node:" + from, "node:" + to]) add(view, mark, id)
      for (const mark of ["All", from, lane(from, to)]) add("tree", mark, id)
      add("slices", JSON.stringify(["slice", [from]]), id)
      add("days", day, id)
    }
    return views
  }
  function expected(trips, members) {
    const found = {}
    for (const [view, marks] of Object.entries(behind(trips))) for (const [mark, ids] of Object.entries(marks)) {
      const shared = ids.filter(id => members.includes(id)).length
      if (!shared) continue
      const whole = shared === ids.length, all = shared === members.length;
      (found[view] ??= {})[mark] = [whole && all ? "shared" : whole || all ? "part-of" : "overlap", shared, ids.length]
    }
    return { members: [...members].sort(), found }
  }
  // Each total on screen is the sum of the records said to be behind it.
  async function adds(trips) {
    const tons = new Map(trips.map(row => [row.id, row.tons])), marks = behind(trips)
    for (const view of ["flow", "slices", "days"]) {
      const drawn = await page.evaluate(view => window.drawn(view), view)
      for (const [mark, ids] of Object.entries(marks[view])) if (!mark.startsWith("node:"))
        assert.equal(drawn[mark], ids.reduce((sum, id) => sum + tons.get(id), 0), view + " " + mark)
    }
  }
  async function hovers(trips, cases) {
    for (const [view, reading, members] of cases) {
      const chart = page.locator("#" + view)
      await hoverCanvasReading(chart, reading)
      assert.deepEqual(await linked(), expected(trips, members), view + " " + reading)
      // The totals are outlined on their own charts, not only reported.
      const { found } = expected(trips, members)
      for (const [name, marks] of Object.entries(found)) if (name !== view)
        assert.equal(await page.locator("#" + name + " [data-link-relation]").count(), Object.keys(marks).length, view + " outlines " + name)
      await page.keyboard.press("Escape")
      await page.mouse.move(0, 0)
      await page.waitForFunction(() => window.linked() === null || !window.links.state().highlight.kind.startsWith("preview"))
    }
  }
  await hovers(trips, [
    // A link is named by its ends once, not by the ID that repeats them.
    ["flow", /^Barn → Port · 2$/, ["t6"]],
    ["map", /^Mill → Shop · 7$/, ["t1", "t2"]],
    ["tree", /^Barn/, ["t4", "t6"]],
    ["slices", /^Mill/, ["t1", "t2", "t3"]],
    ["days", /^Tue/, ["t2", "t4"]],
    ["trips", /t3/, ["t3"]],
  ])
  await settled("before the correction")
  await adds(trips)
  const [inLane, inSender, inDay] = await page.evaluate(() => window.answer("t5"))
  assert.deepEqual([inLane.reason, inSender.reason, inDay.reason], ["missingValue", "missingValue", "missingValue"])
  assert.deepEqual(inSender.via, [lane("Barn", "Port")])
  const pin = await page.evaluate(() => window.follow("tree", "Barn"))
  assert.deepEqual([pin.members, pin.exact], [["t4", "t6"], true])
  assert.equal((await page.evaluate(() => window.follow("slices", null, true))).single, JSON.stringify(["slice", ["Barn"]]))

  // One trip moves to another lane and day, one gets its missing amount, and a
  // new one opens a lane. The pinned slice gains a trip. The pin does not.
  await page.evaluate(id => window.links.pin({ view: "slices", id }), JSON.stringify(["slice", ["Barn"]]))
  assert.deepEqual(await linked(), expected(trips, ["t4", "t6"]))
  const corrected = [
    trip("t1", "Mill", "Port", "Wed", 5), trips[1], trips[2], trips[3], trip("t5", "Barn", "Port", "Wed", 1), trips[5],
    trip("t7", "Dock", "Port", "Tue", 2),
  ]
  await page.evaluate(trips => window.correct(trips, 1), corrected)
  await settled("after the correction")
  await adds(corrected)
  assert.deepEqual(await linked(), expected(corrected, ["t4", "t6"]))
  await page.evaluate(() => window.links.pin(null))
  await hovers(corrected, [
    ["flow", /^Dock → Port · 2$/, ["t7"]],
    ["map", /^Barn → Port · 3$/, ["t5", "t6"]],
    ["slices", /^Barn/, ["t4", "t5", "t6"]],
    ["days", /^Wed/, ["t1", "t5", "t6"]],
  ])
  const [moved] = await page.evaluate(() => window.answer("t1"))
  assert.deepEqual([moved.status, moved.value, moved.unit, moved.revision, moved.group.markId], ["counted", 5, "tons", 1, lane("Mill", "Port")])
  const followed = await page.evaluate(() => window.follow("slices", null, true))
  assert.deepEqual([followed.members, followed.single, followed.exact], [["t4", "t6"], null, false])

  // New lanes drawn against the old ledger have no records to give. They are
  // refused, not linked to the wrong trips, until the ledger catches up.
  const late = [...corrected, trip("t8", "Dock", "Shop", "Mon", 3)]
  await page.evaluate(trips => window.draw(trips), late)
  await page.waitForFunction(() => window.failed !== undefined)
  assert.match(await page.evaluate(() => window.failed), /The trace at revision 1 has no row \["Dock","Shop"\]/)
  await page.evaluate(async trips => {
    await window.correct(trips, 2)
    window.failed = undefined
    window.links.pin({ view: "days", id: "Mon" })
  }, late)
  assert.deepEqual(await linked(), expected(late, ["t3", "t8"]))
  await page.evaluate(() => {
    window.links.dispose()
    for (const chart of Object.values(window.views)) chart.dispose()
  })
  assert.equal(await page.locator("[data-link-highlights],[data-link-relation]").count(), 0)

  // Every other chart that labels links by ID leaves out one that repeats the ends.
  for (const [mount, edge, request] of [
    ["mountBoundaryLoom", { weight: 4 }, { data: { nodes: ["Mill", "Shop"], thresholds: [2] } }],
    ["mountProcess", { value: 4, startTime: 1, endTime: 3 }, { nodes: [{ id: "Mill" }, { id: "Shop" }] }],
  ]) for (const [id, name] of [[lane("Mill", "Shop"), "Mill → Shop"], ["bread", "bread · Mill → Shop"]]) {
    const labels = await page.evaluate(async ({ pkg, mount, request, edge }) => {
      const feeds = await import(pkg)
      const target = request.data ?? request
      target.edges = [edge]
      const chart = await feeds[mount](document.querySelector("main"), request)
      const labels = (await chart.semanticScene()).table.rows.map(row => row.cells[0])
      chart.dispose()
      return labels
    }, { pkg: scope + "chart-feeds", mount, request, edge: { ...edge, id, source: "Mill", target: "Shop" } })
    assert.ok(labels.some(label => label === name || label.startsWith(name + " · edge-column")), mount + ": " + labels.join(" | "))
  }
  console.log(browserEngine + " followed 8 records through 6 linked charts, 3 traces and 2 corrections.")
}, scope + "chart-feeds", extras)
