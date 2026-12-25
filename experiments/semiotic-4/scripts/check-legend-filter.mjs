// A legend that filters takes a series out of the drawing, and the chart is
// solved again from what is left. The entry stays in the legend with its
// color, the state is said in words, and what a reader hid survives new data.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountBubble, mountDifference, mountDot, mountGroupedBar, mountRadar } from "${pkg}"
      declare const host: HTMLElement
      const data = { series: ["Day", "Night"], rows: [{ id: "North", values: [12, 4] }] }
      const chart = await mountGroupedBar(host, { data, title: "Visits by clinic and shift", legend: { interaction: "filter" } })
      const hidden: string[] = chart.hide?.(["Night"]) ?? []
      const now: readonly string[] = chart.state().hidden
      chart.hide?.(null)
      chart.hide?.(new Set(hidden))
      void now
      const points = await mountBubble(host, { data: { rows: [{ id: "a", x: 1, y: 2, size: 3, category: "North" }] }, legend: { interaction: "filter" } })
      points.hide?.(["North"])
      // @ts-expect-error A difference chart needs both of its series.
      mountDifference(host, { data, legend: { interaction: "filter" } })
      // @ts-expect-error A dot plot has no series to take out.
      mountDot(host, { data: { groups: [{ id: "North", samples: [{ id: "a", value: 1 }] }] }, legend: { interaction: "filter" } })
      // @ts-expect-error A radar legend highlights only.
      mountRadar(host, { data, legend: { interaction: "filter" } })
      // @ts-expect-error The names are a list.
      chart.hide?.("Night")
      // @ts-expect-error What is hidden is read from state(), and set through hide.
      chart.state().hidden.push("Night")
      // @ts-expect-error The handle has no list of its own.
      void chart.hidden
      // @ts-expect-error The interaction is a member of the legend.
      mountGroupedBar(host, { data, legendInteraction: "filter" })
      mountGroupedBar(host, { data, legend: { interaction: "filter", draw: false } })
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }

  await page.evaluate(async pkg => {
    const feeds = await import(pkg)
    const main = document.querySelector("main")
    window.feeds = feeds
    // Evening is the largest series, so taking it out has to shorten the value axis.
    window.visits = (series = ["Day", "Evening", "Night"]) => ({ series, rows: [["North", 12, 30, 4, 2], ["South", 9, 11, 6, 3], ["East", 7, 5, 9, 1]]
      .map(([id, ...values]) => ({ id, values: values.slice(0, series.length) })) })
    window.stand = async (name, request, style = "") => {
      const host = document.createElement("div")
      host.style.cssText = "margin-bottom:24px;" + style
      main.append(host)
      return { host, chart: await feeds["mount" + name](host, request) }
    }
    window.entries = host => Array.from(host.querySelectorAll("[role=toolbar] button"), button =>
      [button.value, button.getAttribute("aria-pressed"), button.firstElementChild.style.backgroundColor, button.lastElementChild.style.textDecorationLine])
    window.entry = (host, name) => host.querySelector("[role=toolbar] button[value=\"" + name + "\"]")
    window.said = host => host.querySelector("[data-reading]").textContent
    /** The color painted at the middle of the mark a reading names. */
    window.inked = (host, chart, label) => {
      const row = chart.semanticScene().table.rows.find(row => row.cells[0] === label)
      if (!row) return null
      const canvas = host.querySelector("canvas"), { shape } = row, scale = canvas.width / canvas.getBoundingClientRect().width
      const x = shape.kind === "rect" ? shape.x + shape.width / 2 : shape.x, y = shape.kind === "rect" ? shape.y + shape.height / 2 : shape.y
      const [r, g, b] = canvas.getContext("2d").getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data
      return "rgb(" + r + ", " + g + ", " + b + ")"
    }
  }, pkg)

  const day = "rgb(38, 117, 130)", evening = "rgb(166, 83, 37)", night = "rgb(85, 118, 64)"
  const bars = await page.evaluate(async () => {
    const { host, chart } = await window.stand("GroupedBar", { data: window.visits(), title: "Visits by clinic and shift", legend: { interaction: "filter" } })
    const toolbar = host.querySelector("[role=toolbar]")
    const top = () => chart.snapshot().scales.find(scale => scale.id === "value").domain[1]
    const table = () => host.querySelectorAll("details tbody tr").length
    let heard = 0
    chart.subscribe(() => { heard++ })
    const seen = { toolbar: [toolbar.getAttribute("aria-label"), toolbar.getAttribute("aria-description"), toolbar.querySelectorAll("[tabindex=\"0\"]").length],
      before: [window.entries(host), top(), chart.snapshot().marks.length, host.querySelector("p").textContent, table(), chart.state().hidden, chart.snapshot().sourceRevision,
        chart.semanticScene().evidence.scope, window.inked(host, chart, "North · Night")] }
    const whole = chart.snapshot().marks
    // The selected bar goes with its series.
    const chosen = chart.semanticScene().table.rows.find(row => row.cells[0] === "South · Evening").id
    chart.select(chosen)
    seen.selected = chart.state().selected?.id === chosen
    window.entry(host, "Evening").click()
    seen.hidden = [window.entries(host), top(), chart.snapshot().marks.length, host.querySelector("p").textContent, table(), chart.state().hidden, chart.snapshot().sourceRevision,
      chart.semanticScene().evidence.scope, window.inked(host, chart, "North · Night"), window.said(host), chart.state().selected, heard > 0,
      chart.snapshot().data.series, chart.semanticScene().table.rows.some(row => row.cells[0].endsWith("Evening"))]
    // Colors belong to names. The one that comes back first takes its own, not the first that is free.
    window.entry(host, "Day").click()
    seen.two = [chart.state().hidden, window.said(host), window.inked(host, chart, "North · Night")]
    window.entry(host, "Evening").click()
    seen.returned = [window.entries(host), window.said(host), window.inked(host, chart, "North · Evening"), window.inked(host, chart, "North · Night")]
    // A drawing is never left empty: turning the last series shows them all.
    window.entry(host, "Evening").click()
    window.entry(host, "Night").click()
    seen.last = [chart.state().hidden, window.said(host), JSON.stringify(chart.snapshot().marks) === JSON.stringify(whole)]
    // The handle hides exactly what it is told, and passes over a name the data does not have.
    seen.calls = [chart.hide(["Night", "Weekend"]), chart.hide(new Set(["Day"])), chart.state().hidden, chart.hide(null), chart.hide([]), chart.snapshot().marks.length]
    const revision = chart.snapshot().sourceRevision
    chart.hide([])
    seen.idle = chart.snapshot().sourceRevision === revision
    const refused = []
    for (const bad of [["Day", "Evening", "Night"], "Night", 4]) try { chart.hide(bad); refused.push("accepted") } catch (error) { refused.push(error.name + ": " + error.message) }
    seen.refused = [refused, chart.state().hidden]
    // What a reader hid survives new data. A name that left is forgotten, and a new one arrives shown.
    chart.hide(["Night"])
    chart.reset(window.visits(["Day", "Evening", "Night", "Weekend"]))
    seen.more = [window.entries(host), chart.state().hidden, chart.snapshot().marks.length, host.querySelector("p").textContent]
    chart.reset(window.visits(["Day", "Weekend"]))
    seen.fewer = [window.entries(host), chart.state().hidden, chart.snapshot().marks.length, host.querySelector("p").textContent]
    chart.hide(["Day"])
    chart.reset(window.visits(["Day"]))
    seen.alone = [window.entries(host), chart.state().hidden, chart.snapshot().marks.length]
    window.bars = { host, chart }
    return seen
  })
  const shown = [["Day", "true", day, "none"], ["Evening", "true", evening, "none"], ["Night", "true", night, "none"]]
  assert.deepEqual(bars.toolbar, ["Show or hide a series in Visits by clinic and shift", "Enter or Space shows or hides a series. Escape shows every series.", 1])
  assert.deepEqual(bars.before, [shown, 30, 9, "9 marks · 9 readings", 9, [], 0, "solver mark readings", night])
  assert.equal(bars.selected, true)
  assert.deepEqual(bars.hidden, [[shown[0], ["Evening", "false", "transparent", "line-through"], shown[2]], 12, 6, "6 marks · 6 readings · 1 of 3 series hidden", 6, ["Evening"], 1,
    "solver mark readings, 1 of 3 series hidden in the legend", night, "Evening hidden. 2 of 3 series shown", null, true, ["Day", "Evening", "Night"], false])
  assert.deepEqual(bars.two, [["Evening", "Day"], "Day hidden. 1 of 3 series shown", night])
  assert.deepEqual(bars.returned, [[["Day", "false", "transparent", "line-through"], shown[1], shown[2]], "Evening shown. 2 of 3 series shown", evening, night])
  assert.deepEqual(bars.last, [[], "All 3 series shown", true])
  assert.deepEqual(bars.calls, [["Night"], ["Day"], ["Day"], [], [], 9])
  assert.equal(bars.idle, true)
  assert.deepEqual(bars.refused, [["RangeError: At least one series stays shown", "TypeError: Expected a list of series names", "TypeError: Expected a list of series names"], []])
  const weekend = bars.more[0][3][2]
  assert.deepEqual(bars.more, [[shown[0], shown[1], ["Night", "false", "transparent", "line-through"], ["Weekend", "true", weekend, "none"]], ["Night"], 9,
    "9 marks · 9 readings · 1 of 4 series hidden"])
  assert.ok(weekend.startsWith("rgb(") && ![day, evening, night].includes(weekend), "A new series takes a color of its own")
  assert.deepEqual(bars.fewer, [[shown[0], ["Weekend", "true", weekend, "none"]], [], 6, "6 marks · 6 readings"])
  assert.deepEqual(bars.alone, [[shown[0]], [], 3])

  // The same legend from the keyboard: one tab stop, arrows between entries, and focus stays where it was.
  await page.evaluate(() => window.bars.chart.reset(window.visits()))
  await page.locator("main [role=toolbar] button[value=Day]").focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  const keyed = [await page.evaluate(() => [document.activeElement.value, window.bars.chart.state().hidden, window.said(window.bars.host)])]
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Space")
  keyed.push(await page.evaluate(() => [document.activeElement.value, window.bars.chart.state().hidden]))
  await page.keyboard.press("Escape")
  keyed.push(await page.evaluate(() => [document.activeElement.value, window.bars.chart.state().hidden, window.said(window.bars.host)]))
  assert.deepEqual(keyed, [["Evening", ["Evening"], "Evening hidden. 2 of 3 series shown"], ["Night", ["Evening", "Night"]], ["Night", [], "All 3 series shown"]])

  // Every chart that filters: take one entry out, then bring it back to exactly the drawing there was.
  const each = await page.evaluate(async () => {
    const parts = { rows: [{ id: "Day", value: 28 }, { id: "Evening", value: 24 }, { id: "Night", value: 19 }] }
    const points = [["a", 1, 2, "Day"], ["b", 2, 9, "Evening"], ["c", 3, 4, "Day"], ["d", 8, 1, "Night"], ["e", 5, 5, "Evening"]]
    const charts = {
      GroupedBar: window.visits(), StackedBar: window.visits(), Bump: window.visits(), Area: window.visits(), StackedArea: window.visits(),
      MultiAxisLine: window.visits(), Likert: window.visits(), Swimlane: window.visits(), Pie: parts, Donut: parts, Funnel: parts,
      Bubble: { rows: points.map(([id, x, y, category]) => ({ id, x, y, size: x + y, category })) },
      Quadrant: { rows: points.map(([id, x, y, category]) => ({ id, x, y, category })), threshold: [4, 4] },
      ScatterplotMatrix: { series: ["x", "y", "z"], rows: points.map(([id, x, y, category]) => ({ id, values: [x, y, x * y], category })) }
    }
    const seen = {}
    for (const [name, data] of Object.entries(charts)) {
      const { host, chart } = await window.stand(name, { data, title: name, legend: { interaction: "filter" }, plot: { width: 220, height: 130 } })
      // The matrix is a composition: its marks are read from one of its panels.
      const drawn = () => name === "ScatterplotMatrix" ? chart.cell("x", "y").snapshot().marks : chart.snapshot().marks
      const marks = () => JSON.stringify(drawn()), whole = marks(), count = drawn().length
      const colors = window.entries(host).map(entry => entry[2])
      window.entry(host, "Evening").click()
      const part = drawn().length, pressed = window.entries(host).map(entry => entry[1]).join()
      // Down to one series, every chart still draws.
      window.entry(host, "Day").click()
      const one = [chart.state().hidden.join(), drawn().length > 0, window.said(host)]
      window.entry(host, "Day").click()
      window.entry(host, "Evening").click()
      seen[name] = [part < count, pressed, ...one, marks() === whole, window.entries(host).map(entry => entry[2]).join() === colors.join(), chart.state().hidden.length]
      chart.dispose()
      host.remove()
    }
    return seen
  })
  for (const [name, result] of Object.entries(each))
    assert.deepEqual(result, [true, "true,false,true", "Evening,Day", true, "Day hidden. 1 of 3 series shown", true, true, 0], name)

  // Points keep their rows. The drawing, the table and what a linked chart is told hold the ones that are shown.
  const points = await page.evaluate(async () => {
    const rows = [["a", 1, 2, "North"], ["b", 2, 9, "South"], ["c", 3, 4, "North"], ["d", 8, 1, "East"]].map(([id, x, y, category]) => ({ id, x, y, size: x + y, category }))
    const { host, chart } = await window.stand("Bubble", { data: { rows }, title: "Clinics by region", legend: { interaction: "filter" } })
    const seen = {}
    chart.hide(["North"])
    seen.hidden = [chart.snapshot().marks.map(mark => mark.id), chart.snapshot().rows.length, chart.contributorFrame().marks.map(mark => mark.id),
      host.querySelectorAll("details tbody tr").length, host.querySelector("p").textContent, chart.semanticScene().evidence.scope]
    // Rows that arrive in a hidden category stay out, and the count says so.
    chart.push([...rows, { id: "e", x: 4, y: 4, size: 2, category: "North" }, { id: "f", x: 6, y: 3, size: 5, category: "West" }])
    seen.pushed = [chart.snapshot().marks.map(mark => mark.id), window.entries(host).map(entry => entry[0] + ":" + entry[1]), chart.state().hidden, host.querySelector("p").textContent]
    chart.hide(null)
    seen.all = chart.snapshot().marks.length
    chart.dispose()
    try { chart.hide([]) } catch (error) { seen.disposed = error.message }
    // A disposed chart still answers state(), with what it last held.
    seen.after = chart.state().hidden
    host.remove()
    return seen
  })
  assert.deepEqual(points, {
    hidden: [["b", "d"], 4, ["b", "d"], 2, "2 points · 1 of 3 series hidden", "source rows, 1 of 3 series hidden in the legend"],
    pushed: [["b", "d", "f"], ["North:false", "South:true", "East:true", "West:true"], ["North"], "3 points · 1 of 4 series hidden"],
    all: 6, disposed: "Chart is disposed", after: []
  })

  // Where a chart cannot take a series out it says so at the mount, and a legend that highlights is what it was.
  const others = await page.evaluate(async () => {
    const seen = { refused: [] }
    const dots = { groups: [{ id: "North", samples: [{ id: "a", value: 1 }] }] }
    for (const [name, request] of [
      ["Difference", { data: window.visits(["Day", "Night"]), legend: { interaction: "filter" } }],
      ["Dot", { data: dots, legend: { interaction: "filter" } }],
      ["GroupedBar", { data: window.visits(), legend: { interaction: "isolate" } }],
      ["GroupedBar", { data: { ...window.visits(), barTraces: [] }, legend: { interaction: "filter" } }],
      ["Bubble", { data: { rows: [] }, legend: { interaction: "isolate" } }],
      ["Radar", { data: window.visits(), legend: { interaction: "filter" } }]
    ]) {
      const host = document.createElement("div")
      document.querySelector("main").append(host)
      try { await window.feeds["mount" + name](host, request); seen.refused.push("accepted") } catch (error) { seen.refused.push(error.message) }
      seen.left = (seen.left ?? 0) + host.children.length
      host.remove()
    }
    const plain = await window.stand("GroupedBar", { data: window.visits(), title: "Visits by clinic and shift", legend: { interaction: "highlight" } })
    seen.highlight = [plain.host.querySelector("[role=toolbar]").getAttribute("aria-label"), plain.chart.state().hidden, typeof plain.chart.hide, "hide" in plain.chart]
    plain.chart.dispose()
    plain.host.remove()
    // Without a drawn legend there are no buttons, and the handle still hides.
    const bare = await window.stand("StackedBar", { data: window.visits(), title: "Visits by clinic and shift", legend: { interaction: "filter", draw: false } })
    seen.bare = [bare.host.querySelector("[role=toolbar]"), bare.chart.hide(["Day"]), bare.chart.snapshot().marks.length]
    bare.chart.dispose()
    bare.host.remove()
    // A theme recolors the entries, and a hidden one comes back in the theme's color for its place.
    const dark = await window.stand("GroupedBar", { data: window.visits(), title: "Visits by clinic and shift", legend: { interaction: "filter" }, theme: "semiotic-dark" },
      "background:#101418;color:#dce2e8")
    const themed = window.entries(dark.host).map(entry => entry[2])
    dark.chart.hide(["Day", "Evening"])
    dark.chart.hide(["Day"])
    seen.themed = [themed.length, new Set(themed).size, window.entries(dark.host).map(entry => entry[2]).join() === ["transparent", themed[1], themed[2]].join(),
      window.inked(dark.host, dark.chart, "North · Evening") === themed[1]]
    dark.chart.dispose()
    dark.host.remove()
    // A chart that fits its width is solved again at each width from the series that are shown.
    const narrow = await window.stand("StackedBar", { data: window.visits(), title: "Visits by clinic and shift", legend: { interaction: "filter" }, fitWidth: true,
      plot: { width: 420, height: 160 } }, "width:260px")
    narrow.chart.hide(["Evening"])
    const before = narrow.chart.snapshot().width
    narrow.host.style.width = "380px"
    await new Promise(done => setTimeout(done, 120))
    seen.fitted = [narrow.chart.state().hidden, narrow.chart.snapshot().marks.length, narrow.chart.snapshot().width > before]
    narrow.chart.dispose()
    narrow.host.remove()
    return seen
  })
  assert.deepEqual(others, {
    refused: ["A difference chart needs both of its series", "This chart's legend takes no interaction",
      "Expected legend.interaction as highlight or filter", "A filtered legend cannot hide traced bars",
      "Expected legend.interaction as highlight or filter", "This chart's legend highlights and does not filter"],
    left: 0,
    highlight: ["Highlight a series in Visits by clinic and shift", [], "undefined", false],
    bare: [null, ["Day"], 6], themed: [3, 3, true, true], fitted: [["Evening"], 6, true]
  })

  await page.evaluate(() => window.bars.chart.hide(["Evening"]))
  await auditMountedChart(page, "main")
  console.log(browserEngine + " took series out of fourteen charts through their legends and brought each back to the drawing there was, kept colors with names, shortened the axis to what is shown, said each change, kept what was hidden through new data and new widths, and checked keys, the handle, a theme, linked marks and refusals.")
}, pkg)
