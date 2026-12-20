import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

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
      flow: { chart: flow, members: row => request.edges.filter(edge =>
        row.id === "link:" + edge.id || row.id === "node:" + edge.source || row.id === "node:" + edge.target
      ).map(edge => edge.id) },
      totals: { chart: totals, members: () => request.edges.map(edge => edge.id) },
    })
    window.removeFlow = () => {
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
  const checked = new Set()
  window.checkCrossHighlights = async (component, chart, element, page) => {
    const require = (ok, reason) => { if (!ok) throw Error(component + " · " + reason) }
    const row = page.table.rows.find(({ shape }) => shape && (shape.kind === "rect"
      ? shape.width > 0 && shape.height > 0 : shape.radius > 0))
    require(row, "fixture needs a drawn target")
    const previous = chart.state()
    let calls = 0
    const group = await linkCharts("fixture", {
      reference: { chart: reference, members: row => sets[row.id] },
      target: { chart, members: target => { calls++; return row.id === target.id ? ["A", 7, 7] : [] } },
    })
    try {
      const reads = calls
      group.preview({ view: "target", id: row.id })
      const matches = group.state().matches.filter(mark => mark.view === "reference")
      require(matches.length === 4 && matches.map(m => m.relation).join() === "shared,part-of,part-of,overlap",
        "expected equality, both containment directions and overlap, excluding string 7")
      require(matches[2].shared === 2 && matches[2].total === 3 && matches[3].shared === 1, "wrong contributor counts")
      require(host.querySelectorAll("[data-link-relation]").length === 4, "table lost the linked rows")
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
  }
  window.finishCrossHighlights = () => {
    reference.dispose()
    host.remove()
    delete window.checkCrossHighlights
    delete window.finishCrossHighlights
    return [...checked].sort()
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
    let failed = false
    try { await linkCharts("ambiguous", { points: { chart: points } }) }
    catch (error) { failed = /contributors/.test(error.message) }
    require(failed, "Do not infer an undeclared join from labels or offsets")
    linked = await linkCharts("sources", {
      points: { chart: points, members: "id" }, bins: { chart: hist },
      routes: { chart: map, members: () => [7] },
    })
    const match = view => linked.state()?.matches.find(m => m.view === view)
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
