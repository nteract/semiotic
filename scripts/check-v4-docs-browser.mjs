import { verifyTables } from "./lib/check-v4-tables.mjs"
import { verifyRuntime, verifyAdapterGallery } from "./lib/check-v4-runtime.mjs"
import assert from "node:assert/strict"
import { verifyDistributions, verifyLinkedOrders, verifySessionSheet, verifyTransactions } from "./lib/check-v4-transactions.mjs"
import { verifyGrid } from "./lib/check-v4-grid.mjs"
import { verifyEncodings } from "./lib/check-v4-encodings.mjs"
import { verifyCustomCharts } from "./lib/check-v4-custom-charts.mjs"
import { verifyRecords } from "./lib/check-v4-records.mjs"
import { verifyReportCard } from "./lib/v4-docs-report-browser.mjs"
import { verifyShifts } from "./lib/check-v4-shifts.mjs"
import { verifyMatrix } from "./lib/check-v4-matrix.mjs"
import { verifyMetaphors } from "./lib/check-v4-metaphors.mjs"
import { verifyStacks } from "./lib/check-v4-stacks.mjs"
import { verifyEvidence } from "./lib/check-v4-evidence.mjs"
import { verifyLedgers } from "./lib/check-v4-ledgers.mjs"
import { verifyReaderStudy } from "./lib/check-v4-reader-study.mjs"
import { verifyLiveReading } from "./lib/check-v4-live-reading.mjs"
import { verifyMotion } from "./lib/check-v4-motion.mjs"
import { verifyGeo } from "./lib/check-v4-geo.mjs"
import { verifyFerries } from "./lib/check-v4-ferries.mjs"
import { verifyHierarchy } from "./lib/check-v4-hierarchy.mjs"
import { verifyChartChoice } from "./lib/check-v4-chart-choice.mjs"
import { chromium } from "playwright"
import { expect } from "@playwright/test"
import { paintedPoint } from "../experiments/semiotic-4/scripts/network-painted-point.mjs"
import { hoverCanvasMark, hoverCanvasReading } from "../experiments/semiotic-4/scripts/canvas-mark-check.mjs"

const origin = process.argv[2] || "http://127.0.0.1:4185"
async function verifyPhoneWidths(page) {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const layout = await page.evaluate(() => ({
      document: document.body.scrollWidth,
      header: document.querySelector(".hb-bar").scrollWidth,
      viewport: innerWidth
    }))
    assert.ok(
      layout.header <= width && layout.document <= width + 1,
      `Overflow at ${page.url()}: ${JSON.stringify(layout)}`
    )
  }
}

async function verifyDecisions(page) {
  const original = page.viewportSize()
  await page.goto("/v4/reference/intent")
  const demo = page.getByRole("region", { name: "Choose a view for the shop" })
  const status = demo.locator(".decision-status")
  const marks = demo.locator("circle[data-source-id]")
  const button = name => demo.getByRole("button", { name, exact: true })
  const pin = demo.getByRole("checkbox", { name: "Keep Day 6 visible" })
  const tooltip = demo.getByRole("tooltip")
  async function hover(expected) {
    const point = demo.locator('circle[data-source-id="Day 1"]')
    await point.evaluate(node => node.scrollIntoView({ block: "center" }))
    await point.hover()
    await expect(tooltip).toHaveText(expected)
    const [a,b] = await Promise.all([point.boundingBox(), tooltip.boundingBox()])
    assert.ok(b.x >= a.x + a.width - 1 || b.x + b.width <= a.x + 1 ||
      b.y >= a.y + a.height - 1 || b.y + b.height <= a.y + 1)
    assert.ok(b.x >= 0 && b.x + b.width <= page.viewportSize().width + 1)
    await page.mouse.move(1, 1)
    await expect(tooltip).toBeHidden()
  }
  await expect(status).toContainText("Worst score gap now · 3 points")
  await expect(status).toContainText("After one answer · 1 point")
  await expect(marks).toHaveCount(8)
  await hover(/Day 1.*Day: 1.*Sales: 11/)
  await button("No").focus()
  await page.keyboard.press("Enter")
  await expect(status).toContainText("Scatterplot")
  await expect(marks).toHaveCount(7)
  await hover(/Day 1[\s\S]*Visits: 55[\s\S]*Sales: 11/)
  const container = demo.locator(".v4-quickstart-plot")
  const oldWidth = await container.evaluate(el => el.querySelector("svg").getBoundingClientRect().width)
  await page.setViewportSize({ width: 780, height: 850 })
  await expect.poll(() => container.evaluate((el, before) => {
    const width = el.querySelector("svg")?.getBoundingClientRect().width
    return !!width && width !== before && width <= el.clientWidth
  }, oldWidth)).toBe(true)
  await hover(/Day 1[\s\S]*Visits: 55[\s\S]*Sales: 11/)
  await button("Yes").click()
  await expect(status).toContainText("Connected scatterplot")
  await expect(status).toContainText("Worst score gap now · 0 points")
  await hover(/Day 1.*Visits: 55.*Sales: 11/)
  await pin.check()
  await expect(status).toContainText("Only the line retains Day 6")
  await expect(marks).toHaveCount(8)
  await hover(/Day 1.*Day: 1.*Sales: 11/)
  await button("Start over").click()
  await button("Yes").click()
  await expect(status).toContainText("Worst score gap now · 0 points")
  await verifyPhoneWidths(page)
  await page.setViewportSize(original)
}

async function verifyContinuity(page) {
  const original = page.viewportSize()
  await page.goto("/v4/reference/continuity")
  const demo = page.getByRole("region", { name: "Follow support tickets" })
  const status = demo.locator(":scope > [role=status]")
  const panels = demo.locator("figure")
  const bar = panels.nth(0).locator('rect[data-source-id="bin:1"]')
  const cell = panels.nth(1).locator('rect[data-source-id="bin:1"]')
  const dot = panels.nth(2).locator('circle[data-source-id="A"]')
  async function hover(mark, expected) {
    await mark.evaluate(node => node.scrollIntoView({ block: "center" }))
    await mark.hover()
    const tip = demo.getByRole("tooltip")
    await expect(tip).toHaveText(expected)
    const [a, b] = await Promise.all([mark.boundingBox(), tip.boundingBox()])
    assert.ok(b.x >= a.x + a.width - 1 || b.x + b.width <= a.x + 1 ||
      b.y >= a.y + a.height - 1 || b.y + b.height <= a.y + 1)
    assert.ok(b.x >= 0 && b.x + b.width <= page.viewportSize().width + 1)
    await page.mouse.move(0, 0)
    await expect(tip).toBeHidden()
  }
  await expect(status).toContainText("3 of 3 pinned records")
  await hover(bar, /wait .*Count 3/)
  await hover(cell, /South.*AM.*Count 1/)
  await hover(dot, /A .*Minutes: 11/)
  await demo.getByRole("button", { name: "Add ticket E" }).click()
  await expect(status).toContainText("E enters")
  await expect(bar).toHaveAttribute("stroke", "#c34600")
  await page.setViewportSize({ width: 760, height: 820 })
  await hover(bar, /wait .*Count 4/)
  await hover(cell, /South.*AM.*Count 1/)
  await hover(dot, /A .*Minutes: 11/)
  await demo.getByRole("button", { name: "Add ticket F" }).click()
  await expect(status).toContainText("Mixed only · B")
  await demo.getByRole("button", { name: "Combine views" }).click()
  await expect(status).toContainText("Recovered by intersection · B")
  await expect(status).toContainText("[10, 20) AND South · AM")
  await expect(status).toContainText("Combined filter · 3 of 3")
  await demo.getByRole("button", { name: "Add ticket G" }).click()
  await expect(status).toContainText("Outside both views · A")
  await expect(status).toContainText("Every available mark containing B also contains G.")
  await expect(status).toContainText("Combined filter · 1 of 3")
  await expect(status).toContainText("3 of 3 pinned tickets recovered")
  await demo.getByRole("button", { name: "Start over" }).click()
  await expect(status).toContainText("3 of 3 pinned records")
  await panels.first().locator('[tabindex="0"]').first().focus()
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  await expect(demo.getByText("Pinned D", { exact: true })).toBeVisible()
  await expect(status).toContainText("1 of 1 pinned")
  await bar.click()
  await expect(status).toContainText("3 of 3 pinned records")
  await verifyPhoneWidths(page)
  await page.setViewportSize(original)
}

async function verifyLineCurves(page) {
  await page.goto("/charts/line-chart")
  const demo = page.getByRole("region", { name: "Bike station example" })
  const curve = demo.getByRole("combobox", { name: "Curve" })
  await expect(curve).toBeEnabled()
  await expect(curve).toHaveValue("stepAfter")
  await hoverCanvasReading(demo, /Delivery.*18/)
  await page.mouse.move(0, 0)
  await expect(demo.getByRole("tooltip")).toBeHidden()
  await curve.selectOption("step")
  await expect(demo.getByText(/jump happens at minute 5/)).toBeVisible()
  await demo.getByRole("link", { name: "Open SVG reference" }).click()
  const path = demo.locator('[data-layer="line"]')
  await expect(path).toHaveAttribute("d", /^M[^HV]+H[^HV]+V/)
  await curve.selectOption("stepBefore")
  await expect(path).toHaveAttribute("d", /^M[^HV]+V[^HV]+H/)
  await curve.selectOption("linear")
  await expect(path).toHaveAttribute("d", /^M[^L]+L[^L]+L[^L]+L/)
  await curve.selectOption("monotoneX")
  await demo.getByRole("checkbox", { name: "Compare with Park" }).check()
  await expect(demo.locator('[data-layer="area"]')).toHaveAttribute("d", /C.*Z$/)
  await expect(demo.locator('[data-layer="direct-label"] text')).toHaveText(["Station", "Park"])
  await demo.getByRole("checkbox", { name: "Compare with Park" }).uncheck()
  await curve.selectOption("linear")
  const missing = demo.getByRole("checkbox", { name: "Missing delivery count" })
  await missing.check()
  await expect(demo.locator("circle[data-source-id]")).toHaveCount(3)
  await expect(demo.getByRole("row").filter({ hasText: "Delivery" })).toHaveCount(1)
  await expect(path).toHaveAttribute("d", /^M[^L]+L[^L]+$/)
  await missing.uncheck()
  await demo.locator('circle[data-source-id="Delivery"]').hover()
  await expect(demo.getByRole("tooltip")).toContainText(/Delivery.*18/)
  await page.mouse.move(0, 0)
  await expect(demo.getByRole("tooltip")).toBeHidden()
}

async function verifyConnectedScatter(page) {
  await page.goto("/charts/connected-scatterplot")
  const demo = page.getByRole("region", { name: "Shop inventory example" })
  const cue = demo.locator('[data-annotation-id="path-direction"]')
  await expect(cue).toHaveAttribute("aria-label", "Latest step from Tuesday to Wednesday")
  await expect(cue.locator("path")).toHaveAttribute("fill", "#ffffff")
  await expect(cue.locator("path")).toHaveAttribute("d", /^M(?:[^L]+L){6}[^Z]+Z$/)
  await demo.getByRole("button", { name: "Hide direction" }).click()
  await expect(cue).toHaveCount(0)
  await demo.getByRole("button", { name: "Reverse order" }).click()
  await expect(demo.getByText(/Stock rose by 24 units/)).toBeVisible()
  await expect(cue).toHaveCount(0)
  await demo.getByRole("button", { name: "Show direction" }).click()
  await expect(cue).toHaveAttribute("aria-label", "Latest step from Tuesday to Monday")
  await demo.getByRole("button", { name: "Restore order" }).click()
  await expect(demo.getByText(/Stock rose by 12 units/)).toBeVisible()
  await hoverCanvasReading(demo,/Wednesday/)
  await demo.getByRole("button", {name:"Push Thursday"}).click()
  await hoverCanvasReading(demo,/Thursday/)
  await expect(cue).toHaveAttribute("aria-label", "Latest step from Wednesday to Thursday")
  await expect(demo.getByRole("row").filter({hasText:"Monday"})).toHaveCount(0)
  await demo.getByRole("link", {name: "Open SVG reference"}).click()
  const marks = demo.locator('circle[data-source-id]')
  await expect(marks).toHaveCount(3)
  const points = await marks.evaluateAll(nodes => nodes.map(el => ({
    id: el.dataset.sourceId, x: Number(el.getAttribute("cx")), y: Number(el.getAttribute("cy")),
  })))
  assert.deepEqual(points.map(p => p.id), ["Monday", "Tuesday", "Wednesday"])
  const [mon, tue, wed] = points
  assert.ok(mon.x > tue.x && tue.x < wed.x)
  assert.notEqual((tue.x - mon.x) * (wed.y - mon.y), (tue.y - mon.y) * (wed.x - mon.x))
  const segments = demo.locator('[data-layer="line"]')
  const strokes = () => segments.evaluateAll(paths => paths.map(path => ({
    coordinates: path.getAttribute("d").match(/-?\d+(?:\.\d+)?/g).map(Number),
    color: path.getAttribute("stroke"), width: Number(path.getAttribute("stroke-width"))
  })))
  const initial = await strokes()
  assert.deepEqual(initial, [
    { coordinates: [mon.x, mon.y, tue.x, tue.y], color: "#440154", width: 1 },
    { coordinates: [tue.x, tue.y, wed.x, wed.y], color: "#fde725", width: 5 }
  ])

  const mark = demo.locator('circle[data-source-id="Wednesday"]')
  const tip = demo.getByRole("tooltip")
  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.mouse.move(0, 0)
    await mark.hover()
    await expect(tip).toHaveText("Wednesday · Stock on hand: 30 · Orders filled: 26")
    await expect(cue).toHaveAttribute("aria-label", "Latest step from Tuesday to Wednesday")
    const arrow = await cue.boundingBox()
    assert.ok(arrow.width >= 13 && arrow.width <= 17, "filled arrow with stem after resize")
    const [point, box] = await Promise.all([mark.boundingBox(), tip.boundingBox()])
    assert.ok(box.x >= point.x + point.width - 1 || box.x + box.width <= point.x + 1 ||
      box.y >= point.y + point.height - 1 || box.y + box.height <= point.y + 1)
  }
  await mark.focus()
  await page.keyboard.press("Shift+ArrowRight")
  await expect(demo.locator('circle[data-source-id="Monday"]')).toBeFocused()
  await page.keyboard.press("ArrowRight")
  await expect(tip).toHaveText("Tuesday · Stock on hand: 18 · Orders filled: 30")
  await page.keyboard.press("Escape")
  await expect(tip).toBeHidden()
  await demo.getByRole("button", { name: "Push Thursday" }).click()
  await expect(demo.getByText("Monday left the window.")).toBeVisible()
  assert.deepEqual(await marks.evaluateAll(nodes => nodes.map(node => node.dataset.sourceId)), ["Tuesday", "Wednesday", "Thursday"])
  await expect.poll(strokes).not.toEqual(initial)
  assert.deepEqual((await strokes())[0].coordinates, [tue.x,tue.y,wed.x,wed.y])
  const retained = await marks.evaluateAll(nodes => nodes.slice(0, 2).map(el => ({
    id: el.dataset.sourceId, x: Number(el.getAttribute("cx")), y: Number(el.getAttribute("cy")),
  })))
  assert.deepEqual(retained, [tue, wed], "Evicting Monday must not move retained points inside the stated extents")
  await expect(cue).toHaveAttribute("aria-label", "Latest step from Wednesday to Thursday")
  await expect(demo.getByText(/Stock fell by 7 units/)).toBeVisible()
  await expect(demo.getByRole("row").filter({ hasText: "Thursday" })).toContainText("23")
  await expect(demo.getByRole("row").filter({ hasText: "Monday" })).toHaveCount(0)
  await page.setViewportSize({ width: 1320, height: 900 })
}

async function hoverDiagramMark(page, plot, type, id, live) {
  const mark = plot.locator(`[data-type="${type}"][data-id="${id}"]`)
  const hit = await paintedPoint(mark)
  assert.ok(hit, `No painted point found on ${id}`)
  await page.mouse.move(hit.x, hit.y)
  const tip = plot.getByRole("tooltip")
  if (live) {
    const fraction = await mark.evaluate((node, hit) => {
      const root=node.ownerSVGElement, view=root.viewBox.baseVal
      const p=new DOMPoint(hit.x,hit.y).matrixTransform(root.getScreenCTM().inverse())
      return { x:(p.x-view.x)/view.width,y:(p.y-view.y)/view.height }
    },hit)
    const surface=live.locator("canvas"), expected=await tip.innerText()
    await surface.scrollIntoViewIfNeeded()
    const box=await surface.boundingBox()
    await live.page().mouse.move(box.x+fraction.x*box.width,box.y+fraction.y*box.height)
    await expect(live.getByRole("tooltip")).toHaveText(expected)
    await live.page().keyboard.press("Escape")
    await expect(live.getByRole("tooltip")).toBeHidden()
  }
  return tip
}

async function verifyShipmentComparison(page) {
  const summary = page.getByText("Compare the same shipments in two charts", {
    exact: true
  })
  const demo = page.getByRole("region", { name: "Shipment comparison" })
  await expect(demo).toHaveCount(0)
  await summary.click()
  const sankey = demo.getByRole("figure", { name: "Circular Sankey" })
  const chord = demo.getByRole("figure", { name: "Chord diagram" })
  const totals = demo.getByRole("status", { name: "Location totals" })
  await expect(totals).toHaveText("Depot received 2 crates and sent 13.")
  for (const plot of [sankey, chord]) {
    const tip = await hoverDiagramMark(page, plot, "node", "north")
    await expect(tip).toContainText(/North shop.*Incoming · 8.*Outgoing · 2/s)
    await expect(totals).toHaveText("North shop received 8 crates and sent 2.")
    for (const view of [sankey, chord]) {
      await expect(
        view.locator('[data-type="node"][data-id="north"]')
      ).toHaveAttribute("aria-pressed", "true")
    }
    const edge = await hoverDiagramMark(page, plot, "edge", "deliver-north")
    await expect(edge).toContainText(/Depot → North shop.*Value · 8/s)
    await page.keyboard.press("Escape")
    await expect(edge).toHaveCount(0)
  }
  await page.setViewportSize({ width: 320, height: 780 })
  await verifyPhoneWidths(page)
  for (const plot of [sankey, chord]) {
    const bounds = await plot
      .locator(".node-label")
      .evaluateAll((labels) =>
        labels.map((label) => label.getBoundingClientRect().toJSON())
      )
    assert.ok(
      bounds.every((a, i) =>
        bounds
          .slice(i + 1)
          .every(
            (b) =>
              a.right <= b.left ||
              b.right <= a.left ||
              a.bottom <= b.top ||
              b.bottom <= a.top
          )
      ),
      "Location labels should stay distinct on a phone"
    )
  }
  const phoneTip = await hoverDiagramMark(page, chord, "node", "returns")
  await expect(phoneTip).toContainText("Returns desk")
  const tipBox = await phoneTip.boundingBox()
  const box = await chord.locator(".hb-figure-plot").boundingBox()
  assert.ok(
    tipBox.x >= box.x &&
      tipBox.y >= box.y &&
      tipBox.x + tipBox.width <= box.x + box.width + 1 &&
      tipBox.y + tipBox.height <= box.y + box.height + 1
  )
  await page.setViewportSize({ width: 1320, height: 900 })
  await expect(phoneTip).toHaveCount(0)
  const depot = sankey.getByRole("button", { name: /^Depot\./ })
  await depot.focus()
  await page.keyboard.press("Enter")
  await expect(totals).toHaveText("Depot received 2 crates and sent 13.")
  await expect(sankey.getByRole("tooltip")).toContainText("Depot")
  await demo.getByRole("combobox", { name: "Location" }).selectOption("south")
  await expect(totals).toHaveText("South shop received 5 crates and sent 1.")
  await expect(depot).toHaveAttribute("aria-pressed", "false")
  await summary.click()
  await expect(demo).toHaveCount(0)
}

async function readBranches(figure) {
  return figure.evaluate((drawing) => {
    const nodes = Object.fromEntries(
      [...drawing.querySelectorAll('[data-type="node"]')].map((mark) => {
        const disk = mark.querySelector("circle")
        return [
          mark.dataset.id,
          [Number(disk.getAttribute("cx")), Number(disk.getAttribute("cy"))]
        ]
      })
    )
    let total = 0
    let straight = 0
    for (const path of drawing.querySelectorAll(".link-shape")) {
      const start = path.getPointAtLength(0)
      const end = path.getPointAtLength(path.getTotalLength())
      total += Math.abs(end.x - start.x)
      straight += path.getTotalLength()
    }
    return { nodes, total: Math.round(total * 1000) / 1000, straight }
  })
}

async function verifyBranchComparison(page) {
  const summary = page.getByText(
    "Shorten horizontal branch travel in trees and clusters",
    { exact: true }
  )
  const demo = page.getByRole("region", { name: "Branch layout comparison" })
  await expect(demo).toHaveCount(0)
  await summary.click()
  const before = demo.getByRole("figure", { name: "Midpoint placement" })
  const after = demo.getByRole("figure", { name: "Minimum horizontal travel" })
  const comparison = demo.getByRole("status", {
    name: "Branch travel comparison"
  })
  const chart = demo.getByRole("combobox", { name: "Chart", exact: true })
  const leaves = ["home", "books", "linen", "pans", "cups"]
  for (const kind of ["tree", "cluster"]) {
    await chart.selectOption(kind)
    await expect(comparison).toContainText(
      "289 px less horizontal travel (35%)."
    )
    await expect(before.locator("figcaption")).toContainText("833 px")
    await expect(after.locator("figcaption")).toContainText("544 px")
    const midpoint = await readBranches(before)
    const optimized = await readBranches(after)
    assert.equal(midpoint.total, 833)
    assert.equal(optimized.total, 544)
    assert.ok(
      Object.keys(midpoint.nodes).some(
        (id) => midpoint.nodes[id][0] !== optimized.nodes[id][0]
      )
    )
    for (const [id, [x, y]] of Object.entries(midpoint.nodes)) {
      if (leaves.includes(id)) assert.equal(optimized.nodes[id][0], x)
      assert.equal(optimized.nodes[id][1], y)
    }
    assert.equal(
      new Set(leaves.map((id) => optimized.nodes[id][1])).size === 1,
      kind === "cluster"
    )
    for (const view of [before, after]) {
      await expect(
        await hoverDiagramMark(page, view, "node", "books")
      ).toContainText(/Books.*Parent · Shop.*position · 164 px/s)
      const tip = await hoverDiagramMark(page, view, "edge", "parent/0/1")
      await expect(tip).toContainText(
        /Site → Home.*Horizontal travel · [\d.]+ px/s
      )
      await page.keyboard.press("Escape")
      await expect(tip).toHaveCount(0)
    }
  }
  const menu = demo.getByRole("combobox", { name: "Site menu" })
  await menu.selectOption("mixed")
  await expect(comparison).toContainText("68 px less horizontal travel")
  await expect(comparison).toContainText(
    "straight links are 8.4 px longer in total"
  )
  const mixedReference = await readBranches(before)
  const mixedOptimized = await readBranches(after)
  assert.equal(
    Math.round((mixedOptimized.straight - mixedReference.straight) * 10) / 10,
    8.4
  )
  await menu.selectOption("shallow")
  await expect(comparison).toContainText(
    "The midpoint already achieves the minimum."
  )
  assert.deepEqual(await readBranches(after), await readBranches(before))
  await verifyPhoneWidths(page)
  // Native selects size themselves from every option, including unselected ones.
  // Exercise the label wrapping with wider font metrics on every CI platform.
  const wideFont = await page.addStyleTag({
    content: ".hb-branch-controls { font-family: monospace; font-size: 1.25em }"
  })
  await expect(menu).toBeVisible()
  assert.ok(
    await menu.evaluate((select) => {
      const row = select.closest(".hb-branch-controls").getBoundingClientRect()
      const field = select.getBoundingClientRect()
      return field.left >= row.left - 1 && field.right <= row.right + 1
    }),
    "The site menu must fit its controls at larger text widths"
  )
  await verifyPhoneWidths(page)
  await wideFont.evaluate((style) => style.remove())
  for (const kind of ["tree", "cluster"]) {
    await chart.selectOption(kind)
    for (const name of ["mixed", "shallow", "uneven"]) {
      await menu.selectOption(name)
      for (const view of [before, after]) {
        const clipped = await view.evaluate((drawing) => {
          const bounds = drawing.querySelector("svg").getBoundingClientRect()
          return [...drawing.querySelectorAll(".node-label")]
            .filter((label) => {
              const rect = label.getBoundingClientRect()
              return (
                rect.left < bounds.left - 1 ||
                rect.right > bounds.right + 1 ||
                rect.top < bounds.top - 1 ||
                rect.bottom > bounds.bottom + 1
              )
            })
            .map((label) => label.textContent)
        })
        assert.deepEqual(
          clipped,
          [],
          "Phone labels must remain within the plot"
        )
      }
    }
  }
  const tip = await hoverDiagramMark(page, after, "edge", "parent/0/1")
  await expect(tip).toContainText("Site → Home")
  const tipBox = await tip.boundingBox()
  const plot = await after.locator(".hb-figure-plot").boundingBox()
  assert.ok(
    tipBox.x >= plot.x &&
      tipBox.y >= plot.y &&
      tipBox.x + tipBox.width <= plot.x + plot.width + 1 &&
      tipBox.y + tipBox.height <= plot.y + plot.height + 1
  )
  await page.setViewportSize({ width: 1320, height: 900 })
  await expect(tip).toHaveCount(0)
  const books = after.getByRole("img", { name: /^Books\./ })
  await books.focus()
  await expect(after.getByRole("tooltip")).toContainText("Parent · Shop")
  await page.keyboard.press("Escape")
  await expect(after.getByRole("tooltip")).toHaveCount(0)
  await summary.click()
  await expect(demo).toHaveCount(0)
}

function readFan(figure) {
  return figure.evaluate((drawing) => {
    const lines = [...drawing.querySelectorAll("[data-type=edge]")].map(
      (edge) => {
        const path = edge.querySelector(".link-shape")
        return {
          id: edge.dataset.id,
          width: Number(path.getAttribute("stroke-width")),
          start: path.getPointAtLength(0).y,
          end: path.getPointAtLength(path.getTotalLength()).y
        }
      }
    )
    let crossings = 0
    for (const [i, a] of lines.entries()) {
      for (const b of lines.slice(i + 1)) {
        if ((a.start - b.start) * (a.end - b.end) < 0) crossings++
      }
    }
    const nodes = [...drawing.querySelectorAll(".node-shape")].map((node) =>
      ["x", "y", "width", "height"].map((key) => node.getAttribute(key))
    )
    return {
      crossings,
      nodes,
      widths: lines.map(({ id, width }) => [id, width])
    }
  })
}

async function verifyPortComparison(page) {
  const summary = page.getByText("Uncross a fan of Sankey ribbons", {
    exact: true
  })
  const demo = page.getByRole("region", {
    name: "Sankey ribbon order comparison"
  })
  await expect(demo).toHaveCount(0)
  await summary.click()
  const before = demo.getByRole("figure", { name: "Input ribbon order" })
  const after = demo.getByRole("figure", { name: "Destination order" })
  await expect(before.locator("figcaption")).toContainText("6 crossings")
  await expect(after.locator("figcaption")).toContainText("0 crossings")
  const input = await readFan(before)
  const optimized = await readFan(after)
  assert.equal(input.crossings, 6)
  assert.equal(optimized.crossings, 0)
  assert.deepEqual(input.nodes, optimized.nodes)
  assert.deepEqual(input.widths, optimized.widths)
  assert.ok(new Set(input.widths.map(([, width]) => width)).size > 1)
  await verifyPhoneWidths(page)
  for (const view of [before, after]) {
    await expect(
      await hoverDiagramMark(page, view, "node", "dispatch")
    ).toContainText(/Dispatch.*Outgoing · [1-9]/s)
    const tip = await hoverDiagramMark(page, view, "edge", "to-south")
    await expect(tip).toContainText(/Dispatch → South.*Value · [1-9]/s)
    await page.keyboard.press("Escape")
    await expect(tip).toHaveCount(0)
  }
  const magnify = demo.getByRole("checkbox", {
    name: "Magnify the ribbons at Dispatch"
  })
  await magnify.check()
  for (const view of [before, after]) {
    await expect(view.locator('[data-id="north"]')).toHaveAttribute(
      "aria-hidden",
      "true"
    )
    const tip = await hoverDiagramMark(page, view, "edge", "to-north")
    await expect(tip).toContainText("Value · 7")
    const box = await view.locator(".hb-figure-plot").boundingBox()
    const t = await tip.boundingBox()
    assert.ok(
      t.x >= box.x &&
        t.y >= box.y &&
        t.x + t.width <= box.x + box.width + 1 &&
        t.y + t.height <= box.y + box.height + 1
    )
  }
  await magnify.uncheck()
  await expect(after.locator('[data-id="north"]')).toHaveAttribute(
    "tabindex",
    "0"
  )
  await expect(after.getByRole("tooltip")).toHaveCount(0)
  await page.setViewportSize({ width: 1320, height: 900 })
  await summary.click()
  await expect(demo).toHaveCount(0)
}

async function verifyReaderPriorities(page) {
  const summary = page.getByText("Say which reading matters most", {
    exact: true
  })
  const demo = page.getByRole("region", { name: "Reader priorities comparison" })
  await expect(demo).toHaveCount(0)
  // The checks before this one leave a phone-width page. Restore it after.
  const entry = page.viewportSize()
  await page.setViewportSize({ width: 1100, height: 800 })
  await summary.click()
  const groups = demo.getByRole("figure", { name: "Groups first" })
  const links = demo.getByRole("figure", { name: "Connections first" })
  // Each order gives its first need the lower cost.
  await expect(groups.locator("figcaption")).toContainText("1 link crossing")
  await expect(groups.locator("figcaption")).toContainText("442 px")
  await expect(links.locator("figcaption")).toContainText("0 link crossings")
  await expect(links.locator("figcaption")).toContainText("701 px")
  const report = (name) =>
    demo
      .getByRole("table", { name: name + ": what each reader need chose" })
      .locator("tbody tr")
      .evaluateAll((rows) =>
        rows.map((row) => [...row.children].map((cell) => cell.textContent.trim()))
      )
  assert.deepEqual(await report("Groups first"), [
    ["See groups", "Keep groups together 100", "Best of the drawings compared"],
    [
      "Trace connections",
      "Reduce link crossings 50, Keep links short 33",
      "Traded for the need above"
    ]
  ])
  assert.deepEqual(await report("Connections first"), [
    [
      "Trace connections",
      "Reduce link crossings 100, Keep links short 66",
      "Best of the drawings compared"
    ],
    ["See groups", "Keep groups together 50", "Traded for the need above"]
  ])
  // A department keeps one color in both drawings, and the legend names it.
  const legend = Object.fromEntries(
    await demo
      .getByRole("list", { name: "Departments" })
      .locator("li")
      .evaluateAll((items) =>
        items.map((item) => [
          item.textContent.trim(),
          getComputedStyle(item.querySelector("span")).backgroundColor
        ])
      )
  )
  assert.deepEqual(Object.keys(legend), ["Creators", "Production", "Delivery"])
  assert.equal(new Set(Object.values(legend)).size, 3)
  const fills = (figure) =>
    figure.locator('.mark[data-type="node"]').evaluateAll((marks) =>
      Object.fromEntries(
        marks.map((mark) => [
          mark.dataset.id,
          getComputedStyle(mark.querySelector("circle, path, rect")).fill
        ])
      )
    )
  const left = await fills(groups)
  assert.deepEqual(left, await fills(links))
  for (const [id, department] of [
    ["studio", "Creators"],
    ["press", "Production"],
    ["mail", "Delivery"]
  ])
    assert.equal(left[id], legend[department], id)
  for (const view of [groups, links]) {
    const tip = await hoverDiagramMark(page, view, "node", "press")
    await expect(tip).toBeVisible()
    await expect(tip).toHaveText("Press\nGroup · Production")
    const plot = await view.locator(".hb-figure-plot").boundingBox()
    const at = await tip.boundingBox()
    assert.ok(
      at.x >= plot.x &&
        at.x + at.width <= plot.x + plot.width + 1 &&
        at.y >= plot.y &&
        at.y + at.height <= plot.y + plot.height + 1,
      "The tooltip stays inside the plot"
    )
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(await hoverDiagramMark(page, view, "edge", "cover")).toHaveText(
      "Studio → Photo\nWork items · 9"
    )
    await page.mouse.move(plot.x + 2, plot.y + 2)
    await expect(tip).toBeHidden()
    await view.locator('.mark[data-type="node"][data-id="press"]').focus()
    await expect(tip).toHaveText("Press\nGroup · Production")
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
  }
  await verifyPhoneWidths(page)
  await page.setViewportSize(entry)
}

async function verifyFrames(page) {
  await page.getByRole("link", { name: "Explore charts by frame" }).click()
  await page.waitForURL("**/v4/frames")
  const reference = await browser.newPage({viewport: page.viewportSize()})
  const url = await page.getByRole("link", {name: "Open SVG reference"}).getAttribute("href")
  await reference.goto(new URL(url, page.url()).href)
  for (const [summary,name,node,edge] of [
    ["Compare the same shipments in two charts","Chord diagram","north","deliver-north"],
    ["Shorten horizontal branch travel in trees and clusters","Minimum horizontal travel","books","parent/0/1"],
    ["Uncross a fan of Sankey ribbons","Destination order","dispatch","to-south"],
    ["Say which reading matters most","Groups first","press","cover"]
  ]) {
    for (const p of [page,reference]) await p.getByText(summary,{exact:true}).click()
    const live=page.getByRole("figure",{name}), ref=reference.getByRole("figure",{name})
    await hoverDiagramMark(reference,ref,"node",node,live)
    await hoverDiagramMark(reference,ref,"edge",edge,live)
    const cursor=live.locator("[data-review-canvas]")
    await cursor.focus()
    await cursor.press("Home")
    await expect(live.getByRole("tooltip")).toBeVisible()
    await cursor.press("Escape")
    for (const p of [page,reference]) await p.getByText(summary,{exact:true}).click()
  }
  await reference.close()
  await page.goto("/v4/frames?renderer=svg")
  await verifyShipmentComparison(page)
  await verifyBranchComparison(page)
  await verifyPortComparison(page)
  await verifyReaderPriorities(page)
  await page.goto("/v4/frames")
  const frames = page.getByRole("group", { name: "Choose frames" })
  const results = page.getByRole("list", { name: "Matching chart examples" })
  const via = (slug) => results.locator('a[href="/charts/' + slug + '"]')
  const flows = frames.getByRole("checkbox", { name: "Flows", exact: true })
  await flows.focus()
  await page.keyboard.press("Space")
  await page.waitForURL("**/v4/frames?frame=flows")
  await expect(flows).toBeChecked()
  await page.getByText("What qualifies a layer?", { exact: true }).click()
  await expect(page.locator(".hb-frame-rules")).toContainText(
    /linked items, link direction, and amount transferred.*also satisfies Connections/is
  )
  await page.getByRole("link", { name: "Trace a weighted transfer" }).click()
  await page.waitForURL(
    "**/v4/frames?frame=connections&frame=flows&scope=layer"
  )
  await via("flow-map").waitFor()
  const sankey = via("process-sankey")
  await expect(sankey).toContainText(/transfers.*Connections.*Flows/is)
  await sankey.click()
  const chartFrames = page.getByRole("navigation", { name: "Chart frames" })
  await chartFrames.getByRole("link", { name: "Flows", exact: true }).waitFor()
  await page.goBack()
  await sankey.waitFor()
  const sameLayer = page.getByRole("radio", { name: "Together on one layer" })
  await expect(sameLayer).toBeChecked()
  await page
    .getByRole("link", { name: "Follow motion into a distribution" })
    .click()
  await via("galton-board-chart").waitFor()
  await expect(via("galton-board-chart")).toContainText(
    /falling beads.*Simulation.*landing bins.*Distributions/is
  )
  await sameLayer.click()
  await page.waitForURL(
    "**/v4/frames?frame=dynamics&frame=distributions&scope=layer"
  )
  await expect(sameLayer).toBeChecked()
  await expect(via("galton-board-chart")).toHaveCount(0)
  await page.reload()
  await expect(sameLayer).toBeChecked()
  await expect(via("galton-board-chart")).toHaveCount(0)
  await page.getByRole("button", { name: "Clear frames" }).click()
  await page.waitForURL("**/v4/frames")
  await expect(results.getByRole("link")).toHaveCount(55)
  await frames.getByRole("checkbox", { name: "Sequences", exact: true }).click()
  await frames.getByRole("checkbox", { name: "Distributions", exact: true }).click()
  await sameLayer.click()
  await expect(results.locator('a[href="/charts/histogram#time-bins"]')).toContainText("time bins")
  await page.getByRole("button", { name: "Clear frames" }).click()
  // Groups is available on categorical heatmap cells; Distributions is available on numeric bins.
  // These are two configurations of one chart. They cannot satisfy one combined query.
  await frames.getByRole("checkbox", { name: "Groups", exact: true }).click()
  await frames.getByRole("checkbox", { name: "Distributions", exact: true }).click()
  await expect(results.locator('a[href^="/charts/heatmap"]')).toHaveCount(0)
  await page.getByRole("button", { name: "Clear frames" }).click()
  await verifyPhoneWidths(page)
  await page.getByText("Semiotic 3 frame components", { exact: true }).click()
  await page
    .getByRole("link", { name: "StreamNetworkFrame", exact: true })
    .click()
  await page.waitForURL("**/frames/network-frame")
  await page
    .getByRole("navigation", { name: "Related v4 frames" })
    .getByRole("link", { name: "Connections" })
    .click()
  await page.waitForURL("**/v4/frames?frame=connections")
  await expect(
    frames.getByRole("checkbox", { name: "Connections", exact: true })
  ).toBeChecked()
  await page
    .getByRole("link", { name: "Read the frame rules and proofs" })
    .click()
  await page
    .getByRole("heading", {
      name: "Frame membership and proof rules",
      exact: true
    })
    .waitFor()
  await page.getByRole("link", { name: "What the frame combinations cover" }).click()
  await page.getByRole("heading", { name: "An example for every pair" }).waitFor()
  await page.getByRole("link", { name: "grouped treemap rectangles" }).click()
  await page.waitForURL("**/frame-combinations#a-grouped-treemap-already-runs-in-rust")
  await page.getByRole("link", { name: "Explore the ballot ledger" }).click()
  await page.waitForURL("**/examples/ballot-transfer-ledger")
  await page.setViewportSize({ width: 1320, height: 900 })
  await page.goto("/")
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    baseURL: origin,
    viewport: { width: 1320, height: 900 }
  })
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await verifyRuntime(page)
  await verifyAdapterGallery(page)
  await verifyTables(page)
  await verifyChartChoice(page)
  await verifyHierarchy(page)
  await verifyFerries(page)
  await verifyStacks(page)
  await verifyMetaphors(page)
  await verifyCustomCharts(page)
  await verifyEncodings(page)
  await verifyGrid(page)
  await verifyRecords(page)
  await verifyShifts(page)
  await verifyMatrix(page)
  await verifyReportCard(page)
  await verifyMotion(page)
  await verifyEvidence(page)
  await verifyGeo(page)
  await verifyDecisions(page)
  await verifyContinuity(page)
  await verifyLiveReading(page)
  await verifyReaderStudy(page)
  await verifyLineCurves(page)
  await verifyConnectedScatter(page)
  await verifyTransactions(page)
  await verifyDistributions(page)
  await verifyLinkedOrders(page)
  await verifySessionSheet(browser)
  await verifyLedgers(page)
  await page.goto("/")
  await page.getByRole("heading", { name: /the chart handbook/i }).waitFor()
  await page.getByRole("link", { name: /Use the preview outside the browser/ }).click()
  await expect(page.getByRole("link", { name: "Download the standalone scatterplot" })).toHaveAttribute(
    "href", /^https:\/\/github\.com\/nteract\/semiotic\/releases\/download\/semiotic4-preview-[0-9a-f]{40}\/semiotic4-snapshot\.html$/,
  )
  await page.goto("/features/linked-charts")
  const linkedNotice = page.getByRole("complementary", { name: "Version support" })
  await expect(linkedNotice).toContainText("createLinkedSelection()")
  await linkedNotice.getByRole("link", { name: "Read the v4 guide" }).click()
  await page.getByRole("heading", { name: "Bin-snapping brushes" }).waitFor()
  for (const [oldSlug, canonical] of [
    ["realtime-histogram", "histogram#time-bins"],
    ["realtime-heatmap", "heatmap#binned-counts"],
    ["realtime-line-chart", "line-chart#time-series"],
    ["realtime-waterfall-chart", "waterfall-chart#running-balance"],
    ["realtime-swarm-chart", "scatterplot#time-and-value"]
  ]) {
    const oldPath = "/charts/" + oldSlug
    await page.goto(oldPath)
    await page.waitForURL("**/charts/" + canonical)
    await expect(page.locator("#" + canonical.split("#")[1])).toBeInViewport()
    const archive = page.getByRole("link", { name: "Original v3 example" })
    await expect(archive).toHaveAttribute("href", "/v3" + oldPath)
    await archive.click()
    await page.waitForURL("**/v3" + oldPath)
    await expect(page.getByRole("heading", { level: 1 }).first()).toContainText(/realtime/i)
    await expect(page.locator(".hb-app")).toHaveCount(0)
    if (oldSlug === "realtime-histogram") {
      const logo = page.locator('.docs-top-bar a[href="/v3"] img')
      await expect.poll(() => logo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
      // Follow the original article’s next-chart link and stay inside the archive.
      await page.locator('a[href="/v3/charts/realtime-swarm-chart"]').last().click()
      await page.waitForURL("**/v3/charts/realtime-swarm-chart")
      await expect(page.getByRole("heading", { level: 1 }).first()).toContainText("RealtimeSwarmChart")
    }
  }
  for (const [slug, canonical, archiveTitle, nativeLabel, nativeHref] of [
    ["realtime-line-chart", "/playground/line-chart", "Realtime Line / Waterfall Playground",
      "Waterfall with initial data and pushes", "/v4-examples/chart-updates/index.html?chart=waterfall&x=time"],
    ["realtime-bar-chart", "/charts/histogram#time-bins", "Realtime Bar / Swarm Playground",
      "Time and value scatterplot playground", "/v4-examples/chart-updates/index.html?chart=scatterplot"],
    ["streaming-sankey", "/playground/sankey-diagram", "Streaming Sankey Playground",
      "Inspect the native Sankey layout", "/v4/frames#shipments"],
  ]) {
    const oldPath = "/playground/" + slug
    await page.goto(oldPath)
    await page.waitForURL("**" + canonical)
    const links = page.getByRole("navigation", { name: "Playground examples" })
    await expect(links.getByRole("link", { name: nativeLabel })).toHaveAttribute("href", nativeHref)
    await links.locator(`a[href="/v3${oldPath}"]`).click()
    await page.waitForURL("**/v3" + oldPath)
    await expect(page.getByRole("heading", { name: archiveTitle, exact: true })).toBeVisible()
  }
  await page.goto("/playground")
  await page.waitForURL("**/catalog/patterns?family=Playground")
  const playgrounds = page.locator(".hb-directory-list")
  await expect(playgrounds).not.toContainText(/realtime|streaming sankey/i)
  await expect(playgrounds.locator('a[href="/playground/sankey-diagram"]')).toHaveCount(1)
  await expect(page.getByRole("link", { name: "Compare initial data and pushed updates" })).toBeVisible()
  await page.goto("/v3/charts/process-sankey")
  const archivedSankeyLink = page.getByRole("link", { name: "SankeyDiagram", exact: true }).first()
  await expect(archivedSankeyLink).toHaveAttribute("href", "/v3/charts/sankey-diagram")
  await archivedSankeyLink.click()
  await page.waitForURL("**/v3/charts/sankey-diagram")
  await page.goto("/catalog/charts")
  for (const oldName of ["realtime histogram", "TemporalHistogram", "RealtimeTemporalHistogram"]) {
    await page.getByRole("searchbox", { name: "Filter by name" }).fill(oldName)
    await expect(page.locator(".hb-directory-list a")).toHaveCount(1)
    await expect(page.locator(".hb-directory-list a")).toHaveAttribute("href", "/charts/histogram")
  }
  await page.goto("/")
  await verifyFrames(page)
  await page.getByRole("link", { name: /Network Relationships, flows/ }).click()
  await page.waitForURL("**/catalog/charts?family=network")
  const filter = page.getByRole("searchbox", { name: "Filter by name" })
  await filter.fill("chord")
  await page
    .getByRole("link", { name: /Chord Diagram.*Partial in v4/i })
    .click()
  await page
    .getByRole("heading", { name: "ChordDiagram", exact: true })
    .first()
    .waitFor()
  assert.match(
    await page
      .getByRole("complementary", { name: "Version support" })
      .innerText(),
    /Partial in v4[\s\S]*Available in v4[\s\S]*Still in v3/
  )
  await page.goBack()
  assert.equal(await filter.inputValue(), "chord")
  await filter.fill("no such chart")
  await page.getByRole("button", { name: "Clear filters" }).click()
  await page.waitForURL("**/catalog/charts")
  // Every chart page has a v4 path, so the chart catalog offers no V3-only filter.
  const support = page.getByLabel("Filter by v4 support")
  assert.equal(await support.locator('option[value="planned"]').count(), 0)
  await support.selectOption("partial")
  const partial = page.locator(".hb-directory-list a")
  await partial.first().waitFor()
  await page.waitForURL("**/catalog/charts?status=partial")
  assert.ok((await partial.count()) > 0)
  assert.ok(
    (await partial.allTextContents()).every((text) => text.includes("Partial in v4"))
  )
  await page.keyboard.press("Control+k")
  const search = page.getByRole("dialog", { name: "Search documentation" })
  await search.getByRole("searchbox").fill("axis tick labels")
  await search.getByRole("searchbox").press("ArrowDown")
  await page.keyboard.press("Enter")
  await page.waitForURL("**/v4/reference/axis-labels")
  await page
    .getByRole("heading", { name: "Axis tick labels", exact: true })
    .waitFor()
  await page.goto("/v4/status")
  assert.match(
    await page.locator(".hb-deck").innerText(),
    /Of 56 chart types in this handbook, \d+ have a partial v4 implementation/
  )
  await page.goto("/charts/crucible-chart?runtime=javascript")
  await expect(page.getByRole("heading", { name: "Crucible Chart", exact: true })).toBeVisible()
  await expect(page.locator(".hb-legacy")).toHaveCount(0)
  await expect(page.locator(".rt-single tbody")).toContainText("bronze")
  await page.getByRole("button", { name: "Start over", exact: true }).click()
  await expect(page.locator(".rt-single tbody")).toContainText("copper")
  await page.getByRole("button", { name: "Show output", exact: true }).click()
  await expect(page.locator(".rt-single tbody")).toContainText("Lost")
  await page.goto("/catalog/examples")
  const image = page.locator(".hb-gallery-grid img").first()
  await image.scrollIntoViewIfNeeded()
  await page.waitForFunction(
    (el) => el.complete && el.naturalWidth > 0,
    await image.elementHandle()
  )
  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByRole("button", { name: "Open navigation" }).click()
  await page
    .getByRole("dialog", { name: "Navigation menu" })
    .getByRole("link", { name: "Quickstart" })
    .click()
  await page.getByRole("heading", { name: "Build your first chart" }).waitFor()
  assert.equal(await page.getByRole("dialog").count(), 0)
  await page.getByText("5 readings in view", { exact: true }).waitFor()
  const inspectReadings = page.getByRole("button", { name: "Inspect retained readings" })
  const observedReadings = page.getByRole("status", { name: "Render evidence" })
  await inspectReadings.click()
  await expect(observedReadings).toHaveText("5 retained, 5 plotted, 0 omitted.")
  await page.getByRole("button", { name: "Push next reading" }).click()
  await expect(observedReadings).toBeEmpty()
  await expect(page.getByText("6 readings in view", { exact: true })).toBeVisible()
  await hoverCanvasMark(page.locator(".v4-quickstart-plot canvas"), "08:50")
  const tip = page.getByRole("tooltip")
  await expect(tip).toContainText(/08:50.*Minutes after 08:00: 50.*Riders per 10 minutes: 23/s)
  await page.locator(".v4-quickstart-summary").hover()
  await expect(tip).toBeHidden()
  const pushReading = page.getByRole("button", { name: "Push next reading" })
  for (let i = 0; i < 3; i++) await pushReading.click()
  await expect(pushReading).toBeDisabled()
  await inspectReadings.click()
  await expect(observedReadings).toHaveText("6 retained, 5 plotted, 1 omitted. Missing coordinates for 09:20.")
  await expect(page.locator(".v4-quickstart-plot").getByRole("row").filter({ hasText: "09:20" })).toHaveCount(1)
  await expect(page.locator(".v4-quickstart-plot canvas")).toHaveAttribute("aria-label", /5 of 6 records plotted. 1 omitted/)
  await page.getByRole("button", { name: "Reset readings" }).click()
  await expect(page.getByText("5 readings in view", { exact: true })).toBeVisible()
  await verifyPhoneWidths(page)
  await page.goto("/features/axes")
  await page
    .getByRole("heading", { name: "Axes", exact: true })
    .first()
    .waitFor()
  await page.locator(".axis-font-size-example").waitFor({ state: "attached" })
  await verifyPhoneWidths(page)
  await page.goto("/blog/minards-march")
  await page
    .locator(".blog-article .stream-geo-frame")
    .first()
    .waitFor({ state: "attached" })
  await verifyPhoneWidths(page)
  await page.getByRole("button", { name: "Switch to dark theme" }).click()
  await page.reload()
  await page.getByRole("button", { name: "Switch to light theme" }).waitFor()
  await page.getByRole("button", { name: "Search docs" }).click()
  await page.keyboard.press("Escape")
  assert.equal(await page.getByRole("dialog").count(), 0)
  await page.goto("/v4/reference/annotations")
  const demoLink = page.getByRole("link", { name: "Try the streaming annotation example" })
  const [review] = await Promise.all([page.waitForEvent("popup"), demoLink.click()])
  await review.locator('[data-annotation-id="valve"] [data-annotation-label]').waitFor()
  await review.getByRole("button", { name: "Push readings through the label" }).click()
  await expect(review.locator("#message")).toContainText("The note moved")
  await review.close()
  assert.deepEqual(errors, [])
  console.log(
    "Handbook folders, frame and layer intersections, support filters, history, keyboard search, gallery, phone navigation, responsive archives and theme passed."
  )
} finally {
  await browser.close()
}
