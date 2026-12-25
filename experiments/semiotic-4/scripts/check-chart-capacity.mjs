// A browser gives a page room for about a hundred WebAssembly instances. Charts share one
// instance per module, so the charts on a page are not counted against that: a second chart of
// a kind makes no new instance, a second group of linked charts makes none, and several hundred
// charts stand on one page at once.
// `--measure` prints what each kind makes and where the page stops, and asserts nothing.
//
//   node scripts/check-chart-capacity.mjs <chart-feeds tarball> <static-host tarball> <scatter-host tarball>
import assert from "node:assert/strict"
import { chartFeedRequest, composedCharts, furnishedCharts, recordCharts } from "./chart-feed-requests.mjs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const args = process.argv.slice(2)
const measure = args.includes("--measure")
const [feeds, staticHost, scatterHost] = args.filter(arg => !arg.startsWith("--"))
assert.ok(feeds && staticHost && scatterHost, "Pass the chart-feeds, static-host and scatter-host tarballs")
const specifiers = {
  feeds: "@semiotic-experiment/chart-feeds",
  linked: "@semiotic-experiment/chart-feeds/linked",
  static: "@semiotic-experiment/static-host",
  scatter: "@semiotic-experiment/scatter-host"
}
const points = [[0, 1], [1, 4], [2, 2], [3, 5], [4, 3]]
const bars = ["North", "South", "East", "West"].map((category, i) => ({ id: category, category, value: [40, 12, 25, 31][i] }))
const charts = [
  ...[...furnishedCharts, ...recordCharts, ...composedCharts].map(([kind, mount]) => ({ kind, from: "feeds", mount, request: chartFeedRequest(kind)[0] })),
  { kind: "line", from: "static", mount: "mountLine", request: { title: "Line", data: points.map(([x, y]) => ({ x, y })) } },
  { kind: "bar", from: "static", mount: "mountChart",
    request: { version: 4, chart: "bar", plot: { width: 300, height: 180 }, title: "Bar", data: bars } },
  { kind: "connected-scatterplot", from: "static", mount: "mountConnectedScatterplot",
    request: { title: "Path", data: points.map(([x, y], i) => ({ id: "p" + i, x, y })) } },
  { kind: "scatterplot", from: "scatter", mount: "mountScatterplot", request: { title: "Points", data: points.map(([x, y], i) => ({ id: "p" + i, x, y })) } },
  // A group of linked charts, from each package that links them: each keeps its own copy of the record index.
  { kind: "linked plot", from: "feeds", mount: "mountPlot", request: chartFeedRequest("plot")[0], link: "linked" },
  { kind: "linked bar", from: "feeds", mount: "mountGroupedBar", link: "static", request: { title: "Shifts", data: {
    series: ["Day", "Night"], rows: [{ id: "Shifts", values: [2, 1] }],
    barTraces: [["Day", ["a", "b"]], ["Night", ["c"]]].map(([series, ids]) => ({ category: "Shifts", series, unit: "orders",
      aggregate: "count", revision: 0, inputs: ids.map(sourceId => ({ sourceId, value: 1 })) })) } } }
]
// The page that is filled: charts drawn by a solver, by a layout, by a count, by a furnished plot,
// by the line and bar engine and by the scatterplot engine.
const crowd = ["bump", "treemap", "histogram", "plot", "network", "sankey", "heatmap", "choropleth", "line", "bar", "scatterplot", "linked bar"]
const many = 324

await withPackedBrowser(feeds, async ({ page }) => {
  const report = await page.evaluate(async ({ specifiers, charts, crowd, many, measure }) => {
    // Count every instance made from here on, however it is made.
    let made = 0
    const { instantiate, Instance } = WebAssembly
    WebAssembly.instantiate = async (...given) => { const result = await instantiate.apply(WebAssembly, given); made++; return result }
    WebAssembly.Instance = new Proxy(Instance, { construct(target, given) { made++; return new target(...given) } })
    const packages = {}
    for (const [name, specifier] of Object.entries(specifiers)) packages[name] = await import(specifier)
    const main = document.querySelector("main")
    const stand = () => {
      const host = document.createElement("div")
      host.style.cssText = "width:320px;height:220px"
      main.append(host)
      return host
    }
    let groups = 0
    const open = async ({ kind, from, mount, request, link }) => {
      const before = made, host = stand()
      let chart, group
      try {
        chart = await packages[from][mount](host, structuredClone(request))
        await chart.ready
        group = link && await packages[link].linkCharts("group " + groups++, { only: { chart } })
      } catch (error) {
        // Say which chart it was. The page loop reads the message to tell a full page from a broken request.
        throw Object.assign(new Error(kind + ": " + (error?.message ?? error)), { cause: error })
      }
      return { kind, chart, host, made: made - before, close() { group?.dispose(); chart.dispose(); host.remove() } }
    }
    const drawn = host => host.querySelector("canvas, svg") !== null
    // What one chart of each kind makes, and what the next one of that kind makes.
    const kinds = []
    for (const spec of charts) {
      const first = await open(spec), second = await open(spec)
      kinds.push({ kind: spec.kind, first: first.made, second: second.made, drawn: drawn(first.host) && drawn(second.host) })
      first.close(); second.close()
    }
    // Fill the page and keep every chart standing.
    const before = made, standing = []
    let stopped
    for (let i = 0; i < many && !stopped; i++) {
      const spec = charts.find(({ kind }) => kind === crowd[i % crowd.length])
      try { standing.push(await open(spec)) } catch (error) { stopped = { at: i, kind: spec.kind, message: String(error?.message ?? error) } }
      if (measure && i % 40 === 39) await new Promise(resolve => requestAnimationFrame(resolve))
    }
    const blank = [...new Set(standing.filter(({ host }) => !drawn(host)).map(({ kind }) => kind))]
    const page = { stood: standing.length, made: made - before, stopped, blank }
    // The last chart mounted still answers, and so does the first.
    const answers = standing.length ? [standing[0], standing.at(-1)].map(({ chart }) => typeof chart.state === "function" ? typeof chart.state() : "none") : []
    for (const chart of standing) chart.close()
    return { kinds, page, answers }
  }, { specifiers, charts, crowd, many, measure })

  if (measure) {
    for (const { kind, first, second, drawn } of report.kinds) {
      console.log(String(first).padStart(3), String(second).padStart(3), kind + (drawn ? "" : " (drew nothing)"))
    }
    console.log(JSON.stringify(report.page))
    return
  }
  for (const { kind, second, drawn } of report.kinds) {
    assert.ok(drawn, kind + " drew")
    assert.equal(second, 0, "a second " + kind + " makes no WebAssembly instance")
  }
  assert.equal(report.page.stopped, undefined, "the page took every chart")
  assert.equal(report.page.stood, many)
  assert.deepEqual(report.page.blank, [], "every chart on the full page drew")
  assert.equal(report.page.made, 0, "a full page makes no instance the first charts did not")
  assert.deepEqual(report.answers, ["object", "object"])
  console.log("Verified " + report.kinds.length + " chart kinds share their engines and " + many + " charts stand on one page")
}, specifiers.feeds, [
  { name: specifiers.feeds, specifier: specifiers.linked, tarball: feeds },
  { name: specifiers.static, specifier: specifiers.static, tarball: staticHost },
  { name: specifiers.scatter, specifier: specifiers.scatter, tarball: scatterHost }
])
