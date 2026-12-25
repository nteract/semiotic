import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

export async function checkDashboardPaths(page, name) {
  const host = page.locator("main")
  const long = "RégionNordOuestSansEspaces".repeat(3)
  for (const mount of ["mountGroupedBar", "mountStackedBar"]) {
    await page.evaluate(async ({ name, mount, long }) => {
      const host = document.querySelector("main")
      host.style.width = "310px"
      const entry = await import(name)
      window.owner = await entry[mount](host, {
        data: { series: [long, "Sud"], rows: [{ id: "Mai", values: [1234, 750] }] },
        plot: { width: 640, height: 190 }, legend: { interaction: "highlight" }, fitWidth: true
      }, { format: { value: value => "€" + value.toLocaleString("de-DE") } })
    }, { name, mount, long })
    const key = host.getByRole("button", { name: long, exact: true })
    await key.press("Space")
    const tip = host.locator('[role="tooltip"]')
    for (const width of [310, 560, 270]) {
      await host.evaluate((el, width) => { el.style.width = width + "px" }, width)
      await page.waitForFunction(width => {
        const svg = document.querySelector("main svg[data-furniture]")
        return svg && Math.abs(Number(svg.getAttribute("width")) - width) <= 2
      }, width, { timeout: 4000 })
      assert.equal(await key.getAttribute("aria-pressed"), "true")
      assert.ok(await host.evaluate(el => el.scrollWidth <= el.clientWidth))
      const point = await host.locator("canvas").evaluate(canvas => {
        const { marks, width, height, sourceRevision } = window.owner.snapshot()
        const m = marks.find(m => m.key[1] === "Sud")
        const rect = canvas.getBoundingClientRect()
        return { x: rect.left + (m.x + m.width / 2) * rect.width / width,
          y: rect.top + (m.y + m.height / 2) * rect.height / height, sourceRevision }
      })
      assert.equal(point.sourceRevision, 0)
      await page.mouse.move(point.x, point.y)
      await tip.waitFor({ state: "visible", timeout: 3000 })
      assert.match(await tip.textContent(), /Mai · Sud · €750/)
      const box = await tip.boundingBox(), bounds = await host.boundingBox()
      assert.ok(box.x >= bounds.x - 1 && box.x + box.width <= bounds.x + bounds.width + 1)
      await page.mouse.move(0, 0)
      await tip.waitFor({ state: "hidden", timeout: 3000 })
    }
    await host.locator("summary").first().click()
    assert.match(await host.locator("table").textContent(), /€1\.234/)
    assert.ok((await host.locator("svg[data-furniture]").textContent()).includes("€"))
    if (mount === "mountStackedBar") {
      await page.evaluate(() => window.owner.push({ normalize: true, series: ["Matin", "Sud"],
        rows: [{ id: "Mai", values: [31, 19] }] }))
      assert.match(await host.locator("table").textContent(), /Sud19/)
      assert.ok(!(await host.locator("table").textContent()).includes("€"))
    }
    await page.evaluate(() => window.owner.dispose())
  }
  for (const mount of ["mountArea", "mountDot", "mountBox", "mountViolin"]) {
    await page.evaluate(async ({ name, mount }) => {
      const api = await import(name)
      const data = mount === "mountArea"
        ? { series: ["Paid"], rows: [2, 5, 3].map((value, i) => ({ id: "Day " + i, values: [value] })) }
        : { groups: [{ id: "Paid", samples: [2, 5, 8].map((value, i) => ({ id: "sale" + i, value })) }] }
      window.currency = "€"
      window.owner = await api[mount](document.querySelector("main"),
        { data, legend: false, fitWidth: true, plot: { width: 630, height: 190 } },
        { format: { [mount === "mountArea" ? "y" : "value"]: value => window.currency + value } })
    }, { name, mount })
    const expected = mount === "mountViolin" ? /3 · samples, range €2 to €8/ : /€5/
    for (const width of [270, 510]) {
      await host.evaluate((el, width) => { el.style.width = width + "px" }, width)
      await page.waitForFunction(width =>
        Math.abs(Number(document.querySelector("main svg[data-furniture]").getAttribute("width")) - width) <= 2,
        width, { timeout: 4000 })
      const scene = await page.evaluate(() => window.owner.semanticScene())
      assert.equal(scene.sourceRevision, 0)
      assert.ok(scene.table.rows.some(r => typeof r.cells[1] === "number"))
      assert.match(await host.locator("svg[data-furniture]").textContent(), /€/)
      await hoverCanvasReading(host, expected)
      await page.mouse.move(0, 0)
      await host.getByRole("tooltip").waitFor({ state: "hidden" })
    }
    const table = await host.locator("table").textContent()
    if (mount === "mountViolin") assert.doesNotMatch(table, /€3/)
    else assert.match(table, /€5/)
    if (mount === "mountBox") assert.match(table, /€2 to €8/)
    // The adapter forwards a new formatter without replacing the data or solving again.
    await page.evaluate(() => { window.currency = "USD " })
    await hoverCanvasReading(host, mount === "mountViolin" ? /3 · samples, range USD 2 to USD 8/ : /USD 5/)
    await page.mouse.move(0, 0)
    await host.getByRole("tooltip").waitFor({ state: "hidden" })
    await page.evaluate(() => window.owner.update({ theme: undefined }))
    const refreshed = await host.locator("table").textContent()
    assert.doesNotMatch(refreshed, /€/)
    if (mount === "mountBox") assert.match(refreshed, /USD 2 to USD 8/)
    if (mount !== "mountViolin") assert.match(refreshed, /USD 5/)
    assert.equal(await page.evaluate(() => window.owner.semanticScene().sourceRevision), 0)
    await page.evaluate(() => window.owner.dispose())
  }
  await host.evaluate(el => { el.style.width = "" })
  await page.evaluate(checkContributors, name)
}

async function checkContributors(name) {
  const { linkCharts } = await import("@semiotic-experiment/static-host")
  const api = await import(name)
  const host = document.querySelector("main")
  const plot = { width: 300, height: 190 }
  const data = { groups: [{ id: "team", samples: [{ id: "a", value: 2 }, { id: "b", value: 3 }] }] }
  const tree = parent => [{ id: "root" }, { id: "branch", parent: "root" },
    { id: "a", parent: "branch", value: 2 }, { id: "b", parent, value: 3 }, { id: "c", parent: "root", value: 5 }]
  const charts = {}
  let link
  const check = (ok, detail) => { if (!ok) throw Error(detail) }
  try {
    for (const key of ["Box", "Violin", "Dot", "Swarm"]) charts[key] = await api["mount" + key](host, { plot, data })
    for (const key of ["Tree", "CirclePack", "Orbit", "Treemap"]) {
      charts[key] = await api["mount" + key](host, { nodes: tree("branch"), animation: false })
    }
    charts.Braid = await api.mountMotifBraid(host, { plot, data: [
      { id: "a", states: ["start", "left"] }, { id: "b", states: ["start", "right"] }
    ] })
    const members = (chart, id) => chart.contributorFrame().marks.find(m => m.id === id).members
    const median = charts.Box.contributorFrame().marks.find(m => m.id.includes("median")).id
    members(charts.Box, median).length = 0
    check(members(charts.Box, median).join() === "a,b", "Leaked contributor storage")
    link = await linkCharts("orders", Object.fromEntries(Object.entries(charts).map(([view, chart]) => [view, { chart }])))
    link.pin({ view: "Box", id: median })
    const match = (view, id) => link.state().highlight.matches.find(m => m.view === view && (id === undefined || m.id === id))?.relation
    for (const view of ["Tree", "CirclePack", "Orbit"]) {
      check(match(view, "branch") === "shared", view + " lost the shared subtree")
      check(match(view, "a") === "part-of" && !match(view, "c"), view + " linked the wrong leaves")
    }
    for (const view of ["Dot", "Swarm", "Treemap"]) check(match(view) === "part-of", "Expected individual contributors in " + view)
    check(match("Violin") === "shared", "Lost the density group")
    check(link.state().highlight.matches.some(m => m.view === "Braid" && m.relation === "shared"), "Lost shared trajectory prefixes")
    await charts.Tree.reset(tree("root"))
    await link.refresh()
    check(match("Tree", "branch") === "part-of" && match("Tree", "b") === "part-of", "Reparenting lost the pin")
    charts.Violin.push({ groups: [{ id: "team", samples: [{ id: "c", value: 3 }, { id: "b", value: 2 }] }] })
    await link.refresh()
    check(match("Violin") && match("Violin") !== "shared", "Group replacement kept stale members")
    link.dispose()
    link = undefined
    const tied = [0, 1, 2, 2, 4, 5, 99].map((value, i) => ({ id: String(i), value }))
    charts.Box.push({ groups: [{ id: "team", samples: tied }] })
    check(members(charts.Box, median).join() === "2,3", "Median must keep all tied ranks and exclude unrelated samples")
    const ids = role => charts.Box.contributorFrame().marks.find(m => m.id.includes(role)).members.join()
    check(ids("quartiles") === "1,2,3,4,5" && ids("outlier") === "6", "Lost interpolated ranks or outlier")
    charts.Dot.push({ groups: [...data.groups, { id: "second", samples: [{ id: "a", value: 4 }] }] })
    let refused = false
    try { charts.Dot.contributorFrame() } catch (e) { refused = e.message.includes("globally unique") }
    check(refused, "Group-local IDs must not be conflated")
  } finally {
    link?.dispose()
    for (const chart of Object.values(charts)) chart.dispose()
  }
}
