import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { serve } from "./serve-consumer.mjs"

const playwright = createRequire(import.meta.url)("playwright")
const engine = process.env.NETWORK_BROWSER ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine), "Unknown browser " + engine)
const directory = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "")
const supplied = process.argv.slice(2).find((arg) => !arg.startsWith("--"))
const server = supplied ? null : await serve(directory)
const url = new URL(supplied ?? "examples/network-review/", server?.url)
const preliminary = process.argv.includes("--preview")
if (preliminary && !supplied) url.searchParams.set("gallery", "../../target/network-review.gallery.json")
const galleryArgument = process.argv.find((arg) => arg.startsWith("--gallery="))
if (galleryArgument) url.searchParams.set("gallery", galleryArgument.slice("--gallery=".length))
const browser = await playwright[engine].launch().catch(async (e) => {
  await server?.close()
  throw e
})
const errors = []

// Find an actual painted pixel of this shape. The center of a Sankey ribbon's
// bounding box can be blank, or covered by a second ribbon or a lane.
async function paintedPoint(mark) {
  await mark.scrollIntoViewIfNeeded()
  const point = await mark.evaluate((item) => {
    const surface = item.querySelector(".flow, .node-shape")
    const box = surface.getBoundingClientRect()
    const transform = surface.getScreenCTM()
    const stroke = (Number(surface.getAttribute("stroke-width")) / 2) * Math.max(transform.a, transform.d)
    const x0 = Math.max(0, box.left - stroke),
      x1 = Math.min(innerWidth, box.right + stroke)
    const y0 = Math.max(0, box.top - stroke),
      y1 = Math.min(innerHeight, box.bottom + stroke)
    const matrix = transform.inverse()
    const hit = (x, y) => document.elementFromPoint(x, y)?.closest(".network-mark") === item
    let fallback = null
    for (let y = Math.ceil(y0); y < y1; y += 1) {
      for (let x = Math.ceil(x0); x < x1; x += 1) {
        const local = new DOMPoint(x, y).matrixTransform(matrix)
        if (
          !(surface.getAttribute("fill") === "none"
            ? surface.isPointInStroke(local)
            : surface.isPointInFill(local))
        )
          continue
        if (!hit(x, y)) continue
        if (hit(x, y + 1) && hit(x, y - 1) && hit(x - 1, y) && hit(x + 1, y)) return { x, y }
        fallback ??= { x, y }
      }
    }
    return fallback
  })
  assert.ok(point, "No accessible painted pixels on " + (await mark.getAttribute("aria-label")))
  return point
}

async function inspectMark(page, mark, fragments) {
  const tip = page.getByRole("tooltip")
  const point = await paintedPoint(mark)
  await page.mouse.move(point.x + 3, point.y + 2)
  await page.mouse.move(point.x, point.y)
  await tip.waitFor({ state: "visible", timeout: 4000 }).catch((error) => {
    throw Error("Hover failed for " + fragments[0] + " at " + JSON.stringify(point), { cause: error })
  })
  for (const text of fragments) assert.ok((await tip.innerText()).includes(text), text)
  const box = await tip.boundingBox()
  const dx = Math.max(0, box.x - point.x, point.x - box.x - box.width)
  const dy = Math.max(0, box.y - point.y, point.y - box.y - box.height)
  assert.ok(
    Math.hypot(dx, dy) < 24,
    `Tooltip for ${fragments[0]} at ${JSON.stringify(box)} should be close to ${JSON.stringify(point)}`
  )
  return point
}

async function checkScores(page, before, after, kind) {
  const fields = ["crossings", "grouping", ...(kind === "dag" ? ["obstructions"] : []), "span"]
  assert.equal(await page.locator("#scores tr[data-metric]").count(), fields.length)
  for (const key of fields) {
    const values = await page.locator('#scores tr[data-metric="' + key + '"] td').allTextContents()
    assert.deepEqual(
      values.map((x) => Number(x.replaceAll(",", ""))),
      [before.score[key], after.score[key]]
    )
  }
}

async function checkDagDrawing(panel, edges, expected) {
  const observed = await panel.evaluate((el, edges) => {
    const centers = new Map(
      [...el.querySelectorAll('[data-type="node"]')].map((mark) => {
        const box = mark.querySelector("rect").getBBox()
        return [mark.dataset.id, [box.x + box.width / 2, box.y + box.height / 2]]
      })
    )
    const paths = new Map(
      [...el.querySelectorAll('[data-type="edge"]')].map((mark) => [
        mark.dataset.id,
        mark.querySelector(".flow")
      ])
    )
    const lines = edges.map(({ id, source, target }) => {
      const a = centers.get(source),
        b = centers.get(target)
      const match = /^M([^, ]+),([^ ]+) L([^, ]+),([^ ]+)$/.exec(paths.get(id).getAttribute("d"))
      const points = match?.slice(1).map(Number)
      if (!points || ![...a, ...b].every((coord, i) => Math.abs(coord - points[i]) < 0.001))
        throw Error("Expected a straight center-to-center segment for " + id)
      return [points.slice(0, 2), points.slice(2)]
    })
    const orient = (a, b, c) => {
      const det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      // SVG bounding boxes use floats. Center-to-center paths use double precision.
      const distance = Math.abs(det) / Math.hypot(b[0] - a[0], b[1] - a[1])
      return distance < 0.001 ? 0 : Math.sign(det)
    }
    let crossings = 0,
      obstructions = 0
    lines.forEach(([a, b], i) => {
      for (const c of centers.values()) {
        if (a[0] < c[0] && c[0] < b[0] && orient(a, b, c) === 0) obstructions++
      }
      for (const [c, d] of lines.slice(0, i)) {
        if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) crossings++
        if (Math.min(b[0], d[0]) > Math.max(a[0], c[0]) && orient(a, b, c) === 0 && orient(a, b, d) === 0)
          obstructions++
      }
    })
    return { crossings, obstructions }
  }, edges)
  assert.deepEqual(
    observed,
    { crossings: expected.crossings, obstructions: expected.obstructions },
    "Drawn DAG intersections must agree with the score, including coincident segments"
  )
}

async function checkMarks(page, variant, all) {
  const { nodes, edges } = variant.result.graph
  const forNode = new Map(nodes.map((node) => [node.id, node]))
  const after = page.locator("#after")
  const select = (type, id) => after.locator('[data-type="' + type + '"][data-id="' + id + '"]')
  for (const node of all ? nodes : nodes.slice(0, 1)) {
    const mark = select("node", node.id)
    const texts = [node.label || node.id, "Incoming · " + node.incoming, "Outgoing · " + node.outgoing]
    await inspectMark(page, mark, texts)
  }
  for (const edge of all ? edges : edges.slice(0, 1)) {
    const mark = select("edge", edge.id)
    const texts = [
      edge.id,
      (variant.request.kind === "dag" ? "Weight · " : "Flow · ") + edge.value,
      forNode.get(edge.source).label,
      forNode.get(edge.target).label
    ]
    if (variant.request.kind === "process") texts.push("Time · " + edge.startTime + " to " + edge.endTime)
    if (edge.route === "return") texts.push("Overflow return · " + variant.request.overflowSide)
    const { x, y } = await inspectMark(page, mark, texts)
    await page.mouse.click(x, y)
    const selected = await page
      .locator('.network-mark[aria-pressed="true"]')
      .evaluateAll((items) => items.map((item) => item.dataset.id))
    assert.deepEqual(selected, [edge.id, edge.id])
    await page.keyboard.press("Escape")
    assert.equal(await page.locator('.network-mark[aria-pressed="true"]').count(), 0)
    await page.getByRole("tooltip").waitFor({ state: "hidden" })
  }
  await after.locator(".network-mark").first().focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  assert.equal(await page.locator('.network-mark[aria-pressed="true"]').count(), 2)
  await page.keyboard.press("Escape")
  await page.getByRole("heading", { level: 1 }).hover()
  await page.getByRole("tooltip").waitFor({ state: "hidden" })
}

try {
  const page = await browser.newPage({ viewport: { width: 1340, height: 940 } })
  page.on("pageerror", (error) => errors.push(error.message))
  if (url.protocol === "file:") await page.context().setOffline(true)
  await page.goto(url.href)
  await page.locator("#review").waitFor({ state: "visible" })
  const galleryURL = new URL(url.searchParams.get("gallery") || "./verified.gallery.json", url).href
  const embedded = await page.locator("#embedded-gallery").count()
  const gallery = embedded
    ? JSON.parse(await page.locator("#embedded-gallery").textContent())
    : await (await page.request.get(galleryURL)).json()
  const cases = gallery.cases
  assert.deepEqual([...new Set(cases.map((entry) => entry.kind))], ["process", "circular", "dag"])
  let variants = 0
  for (const entry of cases) {
    await page.locator('[data-family="' + entry.kind + '"]').click()
    await page.locator("#network").selectOption(entry.id)
    const paths = new Set()
    const rails = new Map()
    for (const [index, variant] of entry.variants.entries()) {
      const { result, request } = variant
      await page.locator("#priority").selectOption(request.priority)
      if (entry.kind === "circular") {
        await page.locator("#side").selectOption(request.overflowSide)
        await page.locator("#gap").selectOption(String(request.overflowGap))
        const path = page.locator('#after [data-overflow="true"] .flow').first()
        assert.ok(Number(await path.getAttribute("stroke-width")) > 0)
        if (request.priority === entry.variants[0].priority) {
          paths.add(await path.getAttribute("d"))
          const orderedRows = await page.locator('#after [data-type="node"]').evaluateAll((items) => {
            const byColumn = new Map()
            for (const node of items) {
              const box = node.querySelector("rect").getBBox()
              const rows = byColumn.get(box.x) ?? []
              rows.push([box.y + box.height / 2, node.dataset.id])
              byColumn.set(box.x, rows)
            }
            return [...byColumn]
              .sort(([a], [b]) => a - b)
              .map(([, rows]) => rows.sort(([a], [b]) => a - b).map(([, id]) => id))
          })
          assert.deepEqual(orderedRows, result.optimized.order)
          const layout = { order: orderedRows, score: result.optimized.score }
          if (rails.has(request.overflowSide))
            assert.deepEqual(
              layout,
              rails.get(request.overflowSide),
              "Clearance moves the rail while preserving the rank objective"
            )
          rails.set(request.overflowSide, layout)
        }
      }
      const verified = await page.locator("#assurance").getAttribute("data-verified")
      assert.equal(
        verified,
        preliminary ? "false" : "true",
        "Receipt for " + entry.id + "/" + request.priority
      )
      if (!preliminary)
        assert.match(
          await page.locator("#assurance").innerText(),
          result.status === "exhaustive" ? /optimal for the selected rule/ : /as well as the input order/
        )
      const stages = [
        ...(variant.reference ? [["reference", variant.reference]] : []),
        ["authored", result.authored],
        ["local", result.local]
      ]
      for (const [key, stage] of stages) {
        await page.locator("#baseline").selectOption(key)
        await checkScores(page, stage, result.optimized, entry.kind)
        if (entry.kind === "dag") {
          await checkDagDrawing(page.locator("#before"), request.edges, stage.score)
          await checkDagDrawing(page.locator("#after"), request.edges, result.optimized.score)
        }
        if (!preliminary && key !== "reference") assert.ok(await page.locator("#before-status").innerText())
        if (entry.kind === "process") {
          assert.equal(await page.locator("#observed").isHidden(), false)
          assert.equal(await page.locator("#geometry-scores tbody tr").count(), 3)
        }
      }
      assert.equal(await page.locator("#nodes tbody tr").count(), request.nodes.length)
      assert.equal(await page.locator("#edges tbody tr").count(), request.edges.length)
      assert.equal(
        await page.locator("#after .network-mark").count(),
        request.edges.length + request.nodes.length
      )
      if (index === 0) {
        if (variant.reference) await page.locator("#baseline").selectOption("reference")
        await checkMarks(page, variant, entry.id !== "process-limited")
        if (process.argv.includes("--screenshots")) {
          await page.getByRole("heading", { level: 1 }).scrollIntoViewIfNeeded()
          await page.screenshot({
            path: directory + "/target/network-review-" + entry.id + ".png",
            fullPage: true
          })
        }
      }
      variants++
    }
    if (entry.kind === "circular") {
      assert.ok(paths.size >= 4, "Each side and clearance should change the rendered return route")
      assert.notDeepEqual(
        rails.get("top").order,
        rails.get("bottom").order,
        "This graph places the heavier return close to the selected rail"
      )
    }
    if (entry.kind === "dag") {
      const score = (key) => entry.variants.find((v) => v.priority === key).result.optimized.score
      assert.ok(
        score("crossings").obstructions > 0 && score("crossings").crossings < score("clearance").crossings
      )
      assert.equal(score("clearance").obstructions, 0)
    }
  }
  await page.locator('[data-family="process"]').click()
  const first = cases.find((entry) => entry.kind === "process")
  await page.locator("#network").selectOption(first.id)
  await page.setViewportSize({ width: 390, height: 800 })
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Page should fit a phone"
  )
  await checkMarks(page, first.variants[0], false)
  // A stale receipt or a changed request must lose its proof label in the browser.
  if (!embedded && !preliminary) {
    const stale = structuredClone(gallery)
    stale.cases[0].variants.forEach((v) => {
      v.request.edges[0].value++
    })
    await page.route(galleryURL, (route) => route.fulfill({ json: stale }))
    await page.reload()
    await page.locator("#review").waitFor({ state: "visible" })
    assert.equal(await page.locator("#assurance").getAttribute("data-verified"), "false")
  }
  assert.deepEqual(errors, [])
  console.log(`Network review passed for ${cases.length} graphs and ${variants} objective/overflow variants.`)
} finally {
  await browser.close()
  await server?.close()
}
