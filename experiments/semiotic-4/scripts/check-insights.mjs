// A finding is only useful if the recommended charts show it. Draw each plan
// from the example tables and read the finding back from what was drawn.
import assert from "node:assert/strict"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"
import { studies } from "../examples/insight-tables.mjs"

const [feeds, staticHost, scatter, communication] = process.argv.slice(2)
assert.ok(feeds && staticHost && scatter && communication,
  "Pass the chart-feeds, static-host, scatter-host and communication tarballs")
const scope = "@semiotic-experiment/"
const extras = [["static-host", staticHost], ["scatter-host", scatter], ["communication", communication]]
  .map(([name, tarball]) => ({ name: scope + name, specifier: scope + name, tarball }))
const skills = ["bars", "lines", "dots", "networks", "treemaps", "maps", "scatterplots"]
const plot = { width: 340, height: 220 }

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0)
const groups = (rows, key) => Object.entries(Object.groupBy(rows, row => row[key]))
const bar = (title, values) => ["mountChart", { version: 4, chart: "bar", plot, title,
  rows: values.map(([category, value]) => ({ id: category, category, value })) }]
const middle = values => {
  const v = [...values].sort((a, b) => a - b), n = v.length
  return (v[(n - 1) >> 1] + v[n >> 1]) / 2
}
const byItem = rows => groups(rows, "item").map(([name, members]) => [name, sum(members, "before"), sum(members, "after")])
const names = rows => [...new Set(rows.flatMap(row => [row.source, row.target]))]
const touching = (rows, name) => rows.filter(row => row.source === name || row.target === name)

// Requests an application would write from its own rows. None of them reads the finding.
const draw = {
  line: rows => ["mountLine", { plot, title: "Readings", data: rows.map(({ id, time: x, value: y }) => ({ id, x, y })) }],
  "series-lines": rows => ["mountLine", { plot, title: "Readings by series", series: [...new Set(rows.map(row => row.series))],
    data: rows.map(({ id, series, time: x, value: y }) => ({ id, series, x, y })) }],
  "gap-line": rows => ["mountLine", { plot, title: "Distance from highest to lowest", data: groups(rows, "time").map(([time, at]) => {
    const values = at.map(row => row.value)
    return { id: time, x: Number(time), y: Math.max(...values) - Math.min(...values) }
  }) }],
  swarm: rows => ["mountSwarm", { plot, title: "Readings by group", data: { groups: groups(rows, "group")
    .map(([id, members]) => ({ id, samples: members.map(({ id, value }) => ({ id, value })) })) } }],
  "mean-bars": rows => bar("Average", groups(rows, "group").map(([name, g]) => [name, sum(g, "value") / g.length])),
  "median-dots": rows => ["mountDot", { plot, title: "Median", data: { groups: groups(rows, "group")
    .map(([id, g]) => ({ id, samples: [{ id, value: middle(g.map(row => row.value)) }] })) } }],
  "paired-bars": rows => ["mountGroupedBar", { plot, title: "Before and after", data: { series: ["Before", "After"],
    rows: byItem(rows).map(([id, before, after]) => ({ id, values: [before, after] })) } }],
  "change-bars": rows => bar("Change", byItem(rows).map(([name, before, after]) => [name, after - before])),
  "growth-bars": rows => bar("Percent change", byItem(rows).map(([name, before, after]) => [name, 100 * (after - before) / before])),
  "total-bars": rows => bar("Total", [["Before", sum(rows, "before")], ["After", sum(rows, "after")]]),
  treemap: rows => ["mountTreemap", { plot, title: "Everything by branch", animation: false, nodes: rows.map(({ id, parent, value }) =>
    ({ id, ...(parent && { parent }), ...(value !== null && { value }) })),
    // A leaf's category is its parent.
    styleRules: rows.filter(row => row.parent === "All").map(({ id }, i) =>
      ({ when: { field: "category", eq: id }, style: { fill: `var(--semiotic-category-${i + 1})` } })) }],
  "node-link": rows => ["mountNetwork", { plot, title: "Connections", id: "id", label: "id",
    data: { nodes: names(rows).map(id => ({ id })), edges: rows } }],
  "volume-bars": rows => bar("Volume", names(rows).map(name => [name, sum(touching(rows, name), "value")])),
  "partner-bars": rows => bar("Partners", names(rows).map(name =>
    [name, names(touching(rows, name)).filter(other => other !== name).length])),
  "count-bars": rows => bar("Cases", rows.map(row => [row.region, row.count])),
  "rate-bars": rows => bar("Cases per person", rows.map(row => [row.region, row.count / row.base])),
  "base-bars": rows => bar("People", rows.map(row => [row.region, row.base])),
  choropleth: rows => {
    // Regions named by row and column are drawn as squares that touch.
    if (rows[0].neighbors) return ["mountChoropleth", { plot, title: "Cases per person", data: rows.map(({ region: id, count, base }) => {
      const [row, column] = id.split(","), x = column * 40 - 80, y = 60 - row * 30
      return { id, rings: [[[x, y], [x + 40, y], [x + 40, y - 30], [x, y - 30], [x, y]]], value: count / base }
    }) }]
    // Strips of one height, so widths carry the areas.
    let left = -75
    return ["mountChoropleth", { plot, title: "Cases per person", data: rows.map(({ region: id, count, base, area }) => {
      const right = left + 150 * area / sum(rows, "area")
      const ring = [[left, 0], [left, 40], [right, 40], [right, 0], [left, 0]]
      left = right
      return { id, rings: [ring], value: count / base }
    }) }]
  },
  scatter: rows => ["mountScatterplot", { plot, title: "Records", idField: "id", data: rows, capacity: 64, animation: false }],
  "colored-scatter": rows => ["mountPlot", { plot, title: "Records by group", id: "id", x: "x", y: "y", colorBy: "group", data: rows }]
}

const top = table => Object.entries(table).reduce((best, item) => item[1] > best[1] ? item : best)[0]
// A treemap lists its leaves. The example names each one after its branch.
const within = (leaves, branch) => Object.entries(leaves).filter(([id]) => id.startsWith(branch + " ")).reduce((total, [, n]) => total + n, 0)
const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), a + " is not " + b)
// Samples and regions are named by a [kind, path] pair. A region's path ends in its ring.
const source = id => {
  if (!id.startsWith("[")) return id
  const [kind, path] = JSON.parse(id)
  return kind === "region" ? path[0] : path.at(-1)
}
/** Which regions share an edge in the drawn map, and not only a corner. */
const touch = shapes => {
  const overlap = (a, b, at, size) => Math.min(a[at] + a[size], b[at] + b[size]) - Math.max(a[at], b[at])
  return (one, other) => {
    const across = overlap(shapes[one], shapes[other], "x", "width"), down = overlap(shapes[one], shapes[other], "y", "height")
    return one !== other && Math.min(across, down) > -1 && Math.max(across, down) > 5
  }
}
const lineOf = (drawn, rows, name) => rows.filter(row => row.series === name).map(row => drawn["series-lines"][row.id])
// `drawn` holds each chart's readings by view and mark, `shapes` its geometry.
const confirm = {
  step({ facts, ids }, { line }) {
    const v = Object.values(line), at = Object.keys(line).indexOf(ids[1])
    assert.equal(Math.min(...v.slice(at)) - Math.max(...v.slice(0, at)), facts.gap)
  },
  turn: ({ facts, ids }, { line }) => assert.deepEqual(ids.map(id => line[id]), [facts.from, ...facts.at, facts.to].map(p => p.value)),
  spike: ({ facts, ids }, { line }) => assert.deepEqual([top(line), line[ids[0]]], [ids[0], facts.at.value]),
  repeats({ facts, ids }, { line }) {
    const values = Object.values(line), marked = new Set(ids.map(id => line[id]))
    for (let i = 0; i < values.length; i += facts.every) {
      const turn = values.slice(i, i + facts.every)
      assert.deepEqual([turn.indexOf(Math.max(...turn)), turn.indexOf(Math.min(...turn))], [facts.peak - 1, facts.trough - 1])
      assert.ok(marked.has(Math.max(...turn)) && marked.has(Math.min(...turn)))
    }
  },
  "trade-places"({ facts }, drawn, shapes, labels, text, rows) {
    const [was, is] = [facts.was, facts.is].map(name => lineOf(drawn, rows, name))
    assert.deepEqual(was.map((n, i) => n > is[i]), was.map((_, i) => i + 1 < facts.from))
    for (const name of [facts.was, facts.is]) assert.ok(text.includes(name), "The legend names " + name)
  },
  "gap-changes": ({ facts }, { "gap-line": gaps }) => assert.deepEqual([gaps[facts.from.time], gaps[facts.to.time]], [facts.from.gap, facts.to.gap]),
  "against-the-rest"({ facts }, drawn, shapes, labels, text, rows) {
    for (const { series, change } of [facts, ...facts.others]) {
      const values = lineOf(drawn, rows, series)
      assert.equal(values.at(-1) - values[0], change)
      assert.equal(Math.sign(change), series === facts.series ? -1 : 1)
      assert.ok(text.includes(series), "The legend names " + series)
    }
  },
  "step-together"({ facts }, drawn, shapes, labels, text, rows) {
    for (const { series, direction, gap } of facts.steps) {
      const values = lineOf(drawn, rows, series).map(n => direction === "up" ? n : -n)
      assert.equal(Math.min(...values.slice(facts.at - 1)) - Math.max(...values.slice(0, facts.at - 1)), gap)
    }
  },
  "one-block"({ facts, ids }, { choropleth: rates }, shapes, labels, text, rows) {
    const inside = ids.map(id => rows.find(row => row.id === id).region), touches = touch(shapes.choropleth)
    const reached = new Set([inside[0]])
    for (const at of reached) for (const next of inside) if (touches(at, next)) reached.add(next)
    assert.equal(reached.size, inside.length, "The map draws one block")
    const outside = Object.keys(rates).filter(name => !inside.includes(name))
    near(Math.min(...inside.map(name => rates[name])) - Math.max(...outside.map(name => rates[name])), facts.gap)
  },
  "unlike-neighbors"({ facts }, { choropleth: rates }, shapes) {
    const name = facts.region.region, touches = touch(shapes.choropleth), all = Object.keys(rates)
    const around = all.filter(other => touches(name, other))
    assert.equal(around.length, facts.neighbors)
    near(Math.min(...around.map(other => Math.abs(rates[name] - rates[other]))), facts.gap)
    near(Math.max(...all.flatMap(a => all.filter(b => touches(a, b) && a !== name && b !== name).map(b => Math.abs(rates[a] - rates[b])))), facts.elsewhere)
    assert.notEqual(top(rates), name, "A ranking would not lead with it")
  },
  "sharpest-border"({ facts }, { choropleth: rates }, shapes) {
    const touches = touch(shapes.choropleth), [higher, lower] = [facts.higher.region, facts.lower.region]
    assert.ok(touches(higher, lower))
    near(rates[higher] - rates[lower], facts.gap)
    near(Math.max(...Object.keys(rates).flatMap(a => Object.keys(rates).filter(b => touches(a, b)).map(b => rates[a] - rates[b]))), facts.gap)
  },
  clusters: ({ facts, ids }, { swarm }) => {
    const v = ids.map(id => swarm[id])
    assert.deepEqual([v.filter(n => n <= facts.below).length, v.filter(n => n >= facts.above).length], facts.counts)
    assert.ok(facts.mean > facts.below && facts.mean < facts.above, "nobody is near this average")
  },
  "average-misleads"({ facts }, drawn) {
    for (const g of facts.groups) {
      near(drawn["mean-bars"][g.group], g.mean)
      near(drawn["median-dots"][g.group], g.median)
    }
    assert.notEqual(top(drawn["mean-bars"]), top(drawn["median-dots"]))
  },
  "growth-misleads": ({ facts }, drawn) => assert.deepEqual([top(drawn["change-bars"]), top(drawn["growth-bars"])], [facts.most.item, facts.fastest.item]),
  overtake({ facts }, { "paired-bars": bars }) {
    const side = name => Object.fromEntries(Object.entries(bars).filter(([id]) => id.includes(name)))
    assert.ok(top(side("Before")).includes(facts.was.item) && top(side("After")).includes(facts.is.item))
  },
  "total-misleads"({ facts }, drawn) {
    assert.ok(drawn["total-bars"].After > drawn["total-bars"].Before)
    assert.equal(Object.values(drawn["change-bars"]).filter(n => n < 0).length, facts.against)
  },
  "largest-leaf-elsewhere"({ facts }, { treemap }) {
    assert.equal(within(treemap, facts.branch), facts.value)
    assert.deepEqual([top(treemap), treemap[facts.leaf.id]], [facts.leaf.id, facts.leaf.value])
    assert.ok(within(treemap, facts.leaf.branch) < facts.value)
  },
  "one-leaf-carries": ({ facts }, { treemap }) => near(treemap[facts.leaf] / within(treemap, facts.branch), facts.share),
  "only-connector"({ facts }, drawn, shapes, labels) {
    // Follow only the links the chart lists, first with the node and then without it.
    const links = labels["node-link"].filter(label => label.includes(" → ")).map(label => label.split(" → "))
    const others = [...new Set(links.flat())].filter(name => name !== facts.node)
    const joined = open => others.flatMap((from, i) => {
      const reached = new Set([from])
      for (const at of reached) for (const link of links) if (link.includes(at))
        for (const next of link) if (open || next !== facts.node) reached.add(next)
      return others.slice(i + 1).filter(to => reached.has(to))
    }).length
    assert.deepEqual([joined(true), joined(true) - joined(false)], [facts.pairs, facts.pairsLost])
  },
  "busiest-not-best-connected": ({ facts }, drawn) => assert.deepEqual([top(drawn["volume-bars"]), top(drawn["partner-bars"])], [facts.busiest.node, facts.bestConnected.node]),
  "count-misleads": ({ facts }, drawn) => assert.deepEqual([top(drawn["count-bars"]), top(drawn["rate-bars"])], [facts.most.region, facts.highest.region]),
  "area-misleads"({ facts }, drawn, shapes) {
    const people = drawn["base-bars"], rates = drawn.choropleth, all = Object.values(people).reduce((a, b) => a + b)
    const overall = Object.keys(people).reduce((total, id) => total + people[id] * rates[id], 0) / all
    const high = Object.keys(people).filter(id => rates[id] > overall)
    const width = id => shapes.choropleth[id].width
    near(1 - high.reduce((total, id) => total + people[id], 0) / all, facts.baseShare)
    const area = high.reduce((total, id) => total + width(id), 0) / Object.keys(people).reduce((total, id) => total + width(id), 0)
    assert.ok(Math.abs(area - facts.areaShare) < 0.01, "The map draws " + area)
  },
  "groups-reverse"({ facts, ids }, drawn, shapes, labels, text) {
    assert.deepEqual(Object.keys(drawn["colored-scatter"]).sort(), [...ids].sort())
    for (const { group } of facts.groups) assert.ok(text.includes(group), "The legend names " + group)
    // Screen y grows downward, so a falling group moves the same way on both axes.
    const at = ids.map(id => shapes["colored-scatter"][id])
    assert.ok(at[0].x < at[2].x && at[0].y < at[2].y && at[3].x < at[5].x && at[3].y < at[5].y && at[5].y < at[0].y)
  },
  "one-record-decides": ({ ids }, { scatter }) => assert.equal(top(scatter), ids[0])
}

await withPackedBrowser(feeds, async ({ page, browserEngine }) => {
  await page.evaluate(async scope => {
    const [feeds, host, scatter, { suggestChartViews }] = await Promise.all(
      ["chart-feeds", "static-host", "scatter-host", "communication"].map(name => import(scope + name)))
    const main = document.querySelector("main")
    main.style.cssText = "display:flex;flex-wrap:wrap;width:1200px;gap:16px"
    window.ask = suggestChartViews
    window.clear = () => {
      for (const chart of window.charts ?? []) chart.dispose()
      window.charts = []
      main.replaceChildren()
    }
    window.show = async (name, request) => {
      const box = main.appendChild(document.createElement("div"))
      box.style.width = "360px"
      const mount = name === "mountScatterplot" ? scatter[name] : host[name] ?? feeds[name]
      const chart = await mount(box, request)
      window.charts.push(chart)
      await chart.ready
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      return (await chart.semanticScene()).table.rows.map(({ id, cells, shape }) => ({ id, cells, shape }))
    }
  }, scope)
  // Read the painted color in the middle of each mark.
  const colors = marks => page.evaluate(marks => {
    const canvas = document.querySelector("main canvas"), [width, height] = window.charts.at(-1).sizes.box
    return marks.map(({ x, y, width: w = 0, height: h = 0 }) => canvas.getContext("2d").getImageData(
      (x + w / 2) * canvas.width / width, (y + h / 2) * canvas.height / height, 1, 1).data.join())
  }, marks)
  /** The color of the line through each reading: the most opaque pixel close to it. */
  const strokes = marks => page.evaluate(marks => {
    const canvas = document.querySelector("main canvas"), [width, height] = window.charts.at(-1).sizes.box
    return marks.map(({ x, y }) => {
      const { data } = canvas.getContext("2d").getImageData(Math.round(x * canvas.width / width) - 3, Math.round(y * canvas.height / height) - 3, 7, 7)
      let best = 0
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > data[best + 3]) best = i
      return data.slice(best, best + 3).join()
    })
  }, marks)
  const usual = list => Object.entries(Object.groupBy(list, item => item)).sort((a, b) => b[1].length - a[1].length)[0][0]
  let charts = 0
  for (const { kind, finding, fields, rows } of studies) {
    const result = await page.evaluate(({ rows, fields, insight }) => window.ask({ rows, fields, insight }),
      { rows, fields, insight: { kind, source: "check", visits: [{ weights: { [finding]: 10 }, skills, budget: 3 }] } })
    const claim = result.claims.find(claim => claim.id === finding)
    const { views } = result.history[0].best.plan
    await page.evaluate(() => window.clear())
    const drawn = {}, shapes = {}, labels = {}
    for (const view of views) {
      assert.ok(draw[view], "Draw " + view)
      const readings = await page.evaluate(([name, request]) => window.show(name, request), draw[view](rows))
      assert.ok(readings.every(row => row.shape), view + " draws every reading")
      drawn[view] = Object.fromEntries(readings.map(row => [view === "paired-bars" ? row.id : source(row.id), row.cells.findLast(cell => typeof cell === "number")]))
      shapes[view] = Object.fromEntries(readings.map(row => [source(row.id), row.shape]))
      labels[view] = readings.map(row => String(row.cells[0]))
      charts++
      if (result.views.find(v => v.id === view).colorBy) {
        const group = ({ id }) => rows.find(row => row.id === source(id))[{ treemap: "parent", "series-lines": "series" }[view] ?? "group"]
        let paint = view === "series-lines" ? await strokes(readings.map(row => row.shape)) : await colors(readings.map(row => row.shape))
        // Lines cross, so a reading can sit under another series. Take the color most readings of a series have.
        if (view === "series-lines") paint = readings.map(row => usual(paint.filter((_, i) => group(readings[i]) === group(row))))
        const seen = new Set(paint.map((color, i) => group(readings[i]) + color))
        const count = new Set(readings.map(group)).size
        assert.ok(seen.size === count && new Set(paint).size === count, view + " gives each group its own color: " + paint)
      }
    }
    if (process.env.INSIGHT_SHOTS) await page.locator("main").screenshot({ path: `${process.env.INSIGHT_SHOTS}/${finding}.png` })
    const text = (await page.locator("main").innerText()).split(/\s+/)
    try { confirm[finding](claim, drawn, shapes, labels, text, rows) }
    catch (error) {
      error.message = finding + ": " + error.message + "\n" + JSON.stringify({ claim, drawn })
      throw error
    }
  }
  console.log(browserEngine + " read " + studies.length + " findings back from " + charts + " recommended charts.")
}, scope + "chart-feeds", extras)
