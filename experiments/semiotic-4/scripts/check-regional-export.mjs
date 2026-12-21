import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cp, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { regionalLead, regionalOrders } from "../examples/regional-orders.mjs"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"
import { serve } from "./serve-consumer.mjs"

const totals = [
  [["South", 154], ["North", 150]],
  [["North", 155], ["South", 147]]
]

function snapshot(prepareV3Bars, binary, index) {
  const expected = totals[index]
  const props = { data: regionalOrders(Boolean(index), true), orientation: "horizontal", sort: "desc",
    categoryAccessor: "region", valueAccessor: "amount", categoryLabel: "Region", valueLabel: "Total (USD)", title: "Regional totals" }
  const options = { plot: { width: 360, height: 180 }, aggregate: "sum", trace: { unit: "USD", revision: 1, publishContributors: true } }
  const prepared = prepareV3Bars("BarChart", props, options)
  assert.equal(prepared.trace.inputs.find(row => row.sourceId === "Pending").omission, "missingValue")
  assert.equal(prepared.trace.inputs.find(row => row.sourceId === "Refund").markId, index ? "South" : "North")
  const [category, value] = expected[1]
  const annotations = [...regionalLead(prepared.request.rows),
    { type: "label", id: "control", category, value, label: "Second", dx: -86, dy: -12 },
    { type: "label", id: "missing", pointId: "West", label: "Absent" }]
  const { request } = prepareV3Bars("BarChart", { ...props, annotations }, options)
  const native = command => JSON.parse(execFileSync(binary, [command], { input: JSON.stringify(request) }))
  const fallback = native("frame")
  const { evidence, semanticScene, svg } = native("evidence")
  assert.deepEqual(semanticScene.table.rows.map(row => row.cells), expected)
  for (const [i, row] of semanticScene.table.rows.entries()) {
    const inputs = props.data.filter(order => order.amount !== null && order.region === row.id)
      .map(order => ({ sourceId: order.id, value: order.amount }))
    assert.deepEqual(row.details.barTrace, { revision: 1, unit: "USD", aggregate: "sum", inputs })
    assert.deepEqual(fallback.scene.rows[i].barTrace, row.details.barTrace)
  }
  assert.doesNotMatch(svg, /Pending/)
  assert.equal(evidence.annotationCount, 2)
  assert.equal(svg, fallback.svg)
  assert.doesNotMatch(svg, /Absent/)
  assert.deepEqual(fallback.scene.annotations.map(({ label, pointId }) => [label, pointId]),
    [[index ? "Lead $8" : "Lead $4", expected[0][0]], ["Second", undefined]])
  return { request, fallback, revision: prepared.trace.revision }
}

async function checkServer(page, corrected) {
  const root = page.locator("#svg [data-static-fallback]")
  const image = root.locator("img")
  assert.equal(await image.getAttribute("alt"), "Regional totals. Lead $8. Second")
  const src = await image.getAttribute("src")
  assert.equal(decodeURIComponent(src.slice(src.indexOf(",") + 1)), corrected.svg)
  assert.ok(await image.evaluate(img => img.complete && img.naturalWidth > 0))
  assert.deepEqual(await root.locator("tbody tr td:first-child").allTextContents(), ["North", "South"])
  // Inspect the actual exported elements, independent of the placement metadata.
  const notes = await image.evaluate((_, svg) => {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    return Array.from(doc.querySelectorAll("[data-annotation-id]"), g => {
      const box = g.querySelector("rect")
      return [g.querySelector("text").textContent, +box.getAttribute("x"), +box.getAttribute("y")]
    })
  }, corrected.svg)
  assert.deepEqual(notes, [["Lead $8", 274.5, 33.5], ["Second", corrected.scene.bars[1].width - 85.5, 123.5]])
}

async function checkLive(page, renderer, index, scene) {
  const root = page.locator("#" + renderer + " [data-static-live]")
  const [[id, value], [other]] = totals[index]
  const lead = index ? "Lead $8" : "Lead $4"
  await root.getByText(lead, { exact: true }).first().waitFor()
  await root.scrollIntoViewIfNeeded()
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.deepEqual(await root.locator("tbody tr td:first-child button").allTextContents(), [id, other])
  const live = await page.evaluate(async name => {
    const chart = window[name + "Chart"]
    const page = await chart.semanticScene()
    return { rows: page.table.rows.map(row => [row.id, row.details.barTrace]),
      contributors: chart.contributorFrame(), revision: page.sourceRevision }
  }, renderer)
  assert.deepEqual(live.rows, scene.rows.map(row => [row.id, row.barTrace]))
  assert.deepEqual(live.contributors, { sourceRevision: live.revision,
    marks: scene.rows.map(row => ({ id: row.id, members: row.barTrace.inputs.map(input => input.sourceId) })) })
  if (renderer === "svg") {
    const marks = await root.locator("rect[data-source-id]").evaluateAll(nodes => nodes.map(node => [
      node.getAttribute("data-source-id"), JSON.parse(node.getAttribute("data-bar-trace")),
    ]))
    assert.deepEqual(marks, live.rows)
  }
  const surface = root.locator(renderer === "svg" ? 'rect[data-source-id]' : "canvas").first()
  // Playwright's SVG boundingBox includes the transparent hit stroke.
  const bounds = locator => locator.evaluate(node => node.getBoundingClientRect().toJSON())
  const plot = await bounds(surface)
  const boxes = await root.locator("[data-annotation-id]").evaluateAll(groups => groups.map(group => {
    const rect = group.querySelector("rect").getBoundingClientRect()
    return { text: group.querySelector("text").textContent, left: rect.left, top: rect.top }
  }))
  assert.deepEqual(boxes.map(b => b.text), [lead, "Second"])
  for (const [i, box] of boxes.entries()) {
    const bar = scene.bars[i]
    const rect = renderer === "svg" ? await bounds(root.locator('rect[data-source-id="' + bar.id + '"]')) : null
    const x = rect ? rect.x + rect.width : plot.x + bar.width / scene.plot.width * plot.width
    const y = rect ? rect.y + rect.height / 2 : plot.y + (bar.y + bar.height / 2) / scene.plot.height * plot.height
    assert.ok(Math.abs(box.left - x + 85.5) < 1.5 && Math.abs(box.top - y + 11.5) < 1.5,
      JSON.stringify({ renderer, box, x, y, plot }))
  }
  const mark = renderer === "svg" ? root.locator('rect[data-source-id="' + id + '"]') : surface
  const pointer = { x: plot.x + plot.width / 3, y: plot.y + plot.height / 4 }
  if (renderer === "svg") await mark.hover()
  else await page.mouse.move(pointer.x, pointer.y)
  const tip = root.getByRole("tooltip")
  await tip.waitFor()
  assert.match(await tip.textContent(), new RegExp(id + ".*" + value))
  if (renderer === "canvas") {
    const bar = scene.bars[0]
    const sx = plot.width / scene.plot.width, sy = plot.height / scene.plot.height
    await assertBesideTooltip(mark, tip, pointer, {
      x: plot.x + bar.x * sx, y: plot.y + bar.y * sy, width: bar.width * sx, height: bar.height * sy
    })
  } else await assertBesideTooltip(mark, tip)
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  return plot.width
}

export async function checkRegionalExport(browser, rebuild, binary) {
  let charts
  const app = await rebuild(async dir => {
    const profile = join(dir, "node_modules/@semiotic-experiment/scatter-react/dist/v3-profile.js")
    const { prepareV3Bars } = await import(pathToFileURL(profile))
    charts = totals.map((_, i) => snapshot(prepareV3Bars, binary, i))
    await writeFile(join(dir, "regional.json"), JSON.stringify(charts))
    await cp(new URL("../examples/regional-export/App.tsx", import.meta.url), join(dir, "App.tsx"))
  })
  const site = await serve(app)
  const disabled = await browser.newPage({ javaScriptEnabled: false })
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const failures = []
  page.on("pageerror", error => failures.push(error.message))
  page.on("console", msg => { if (msg.type() === "error") failures.push(msg.text()) })
  try {
    await disabled.goto(site.url)
    await checkServer(disabled, charts[1].fallback)
    await page.goto(site.url)
    const widths = {}
    for (const renderer of ["svg", "canvas"]) widths[renderer] = await checkLive(page, renderer, 1, charts[1].fallback.scene)
    const before = await page.evaluate(() => window.svgChart.semanticScene())
    await page.getByText("Undo correction").click()
    for (const renderer of ["svg", "canvas"]) await checkLive(page, renderer, 0, charts[0].fallback.scene)
    const after = await page.evaluate(() => window.svgChart.semanticScene())
    // The two ledgers reuse a revision. The mounted engine has its own commit
    // counter. Even a matching counter must not admit an old generation.
    assert.equal(charts[0].revision, charts[1].revision)
    assert.ok(after.sourceGeneration > before.sourceGeneration)
    assert.equal(await page.evaluate(({ revision, generation }) => window.svgChart.setAnswerAnnotations(
      [{ type: "callout", pointId: "North", label: "Lead $8" }], revision, generation),
    { revision: after.sourceRevision, generation: before.sourceGeneration }), false)
    assert.equal(await page.locator("#svg [data-static-live]").getByText("Lead $8").count(), 0)
    await page.getByText("Correct refund").click()
    await page.setViewportSize({ width: 360, height: 820 })
    for (const renderer of ["svg", "canvas"]) {
      const width = await checkLive(page, renderer, 1, charts[1].fallback.scene)
      assert.ok(width < widths[renderer])
    }
    assert.deepEqual(failures, [])
    console.log("Regional reversal passed native export, server image, hydrated SVG and Canvas, source replacement and resize")
  } finally {
    await disabled.close()
    await page.close()
    await site.close()
  }
}
