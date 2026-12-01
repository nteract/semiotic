import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { serve } from "./serve-consumer.mjs"

const cli = process.argv.slice(2)
const preview = cli.includes("--preview")
const engine = process.env.PHYSICS_BROWSER ?? "chromium"
const supplied = cli.find((arg) => !arg.startsWith("--"))
const screenshotDir = cli.find((arg) => arg.startsWith("--screenshots="))?.slice(14)
const galleryPath = cli.find((arg) => arg.startsWith("--gallery="))?.slice(10)
const directory = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "")
const playwright = createRequire(import.meta.url)("playwright")
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const server = supplied ? null : await serve(directory)
const url = new URL(supplied ?? "examples/physics-review/", server?.url)
if (galleryPath || preview)
  url.searchParams.set("gallery", galleryPath ?? "../../target/physics-review.gallery.json")
const browser = await playwright[engine].launch().catch(async (error) => {
  await server?.close()
  throw error
})
const expectedCharts = [
  "UnitPileChart",
  "CollisionSwarmChart",
  "GaltonBoardChart",
  "EventDropChart",
  "PacketFlowChart",
  "ProcessFlowChart",
  "ChainReactionChart",
  "GauntletChart",
  "CrucibleChart",
  "PhysicsCustomChart",
  "FlowCircuitChart"
]

async function paintedDisk(page) {
  const panel = page.locator("#after")
  await panel.scrollIntoViewIfNeeded()
  const point = await panel.evaluate((plot) => {
    const dots = [...plot.querySelectorAll(".dot")].reverse()
    for (const dot of dots) {
      const box = dot.getBoundingClientRect()
      for (const [dx, dy] of [
        [0.5, 0.5],
        [0.3, 0.5],
        [0.5, 0.3],
        [0.7, 0.5],
        [0.5, 0.7]
      ]) {
        const x = box.left + dx * box.width,
          y = box.top + dy * box.height
        if (x < 1 || y < 1 || x >= innerWidth - 1 || y >= innerHeight - 1) continue
        const mark = dot.closest(".body-mark")
        if (document.elementFromPoint(x, y)?.closest(".body-mark") === mark)
          return { x, y, id: mark.dataset.id }
      }
    }
  })
  assert.ok(point, "Expected a visible and hittable native disk")
  return point
}
async function hover(page, variant, positions, click = false) {
  const p = await paintedDisk(page)
  const i = variant.request.bodies.findIndex((b) => b.id === p.id),
    body = variant.request.bodies[i],
    center = positions[i]
  await page.mouse.move(p.x + 1, p.y + 1)
  await page.mouse.move(p.x, p.y)
  const tip = page.getByRole("tooltip")
  await tip.waitFor({ state: "visible", timeout: 3500 }).catch(async (error) => {
    const hit = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 400),
      p
    )
    throw Error(
      "Tooltip unavailable: " +
        variant.request.chart +
        " " +
        p.id +
        " at " +
        JSON.stringify(p) +
        " hit " +
        hit,
      { cause: error }
    )
  })
  const actual = await tip.innerText()
  assert.ok(actual.includes(body.id) && actual.includes("Radius " + body.radius))
  assert.ok(actual.includes("Center (" + center.x + ", " + center.y + ")"))
  if (center.vx !== undefined)
    assert.ok(actual.includes("Velocity (" + center.vx + ", " + center.vy + ")"))
  const box = await tip.boundingBox()
  assert.ok(
    Math.hypot(
      Math.max(0, box.x - p.x, p.x - box.x - box.width),
      Math.max(0, box.y - p.y, p.y - box.y - box.height)
    ) < 26,
    `Tooltip for ${p.id} must follow (${p.x}, ${p.y}): ${JSON.stringify(box)}`
  )
  if (click) {
    await page.mouse.click(p.x, p.y)
    assert.ok((await page.locator("#selection").innerText()).includes(body.id))
    const selected = await page
      .locator('.body-mark[aria-pressed="true"]')
      .evaluateAll((e) => e.map((x) => x.dataset.id))
    assert.ok(selected.length === 2 && selected.every((v) => v === body.id))
    await page.keyboard.press("Escape")
  }
  await page.getByRole("heading", { level: 1 }).hover()
  await tip.waitFor({ state: "hidden", timeout: 3000 })
}
async function checkBoard(panel, request, positions) {
  const disks = await panel.locator(".body-mark").evaluateAll((items) =>
    items.map((mark) => {
      const dot = mark.querySelector(".dot")
      return [
        mark.dataset.id,
        Number(dot.getAttribute("cx")),
        Number(dot.getAttribute("cy")),
        Number(dot.getAttribute("r"))
      ]
    })
  )
  assert.equal(disks.length, request.bodies.length)
  const byID = new Map(disks.map(([id, x, y, r]) => [id, { x, y, r }]))
  for (const [i, b] of request.bodies.entries())
    assert.deepEqual(byID.get(b.id), {
      x: positions[i].x,
      y: positions[i].y,
      r: b.radius
    })
  let overlaps = 0,
    penetration = 0,
    displacement = 0
  for (const [i, body] of request.bodies.entries()) {
    const a = byID.get(body.id)
    displacement += (a.x - body.target.x) ** 2 + (a.y - body.target.y) ** 2
    for (const other of request.bodies.slice(i + 1)) {
      const b = byID.get(other.id),
        difference = (a.r + b.r) ** 2 - ((a.x - b.x) ** 2 + (a.y - b.y) ** 2)
      if (difference > 0) {
        overlaps++
        penetration += difference
      }
    }
  }
  return { overlaps, penetration, displacement }
}
async function checkScores(page, left, right) {
  for (const k of ["overlaps", "penetration", "displacement"]) {
    const cells = await page.locator("#scores tr[data-metric=" + k + "] td").allTextContents()
    assert.equal(Number(cells[0].replaceAll(",", "")), left[k])
    assert.equal(Number(cells[1].replaceAll(",", "")), right[k])
  }
}
async function choose(page, id, value) {
  await page.locator("#" + id).selectOption(value)
}
async function checkNative(page, v, mode) {
  const left = v.result[mode],
    right = v.result.optimized
  await choose(page, "comparison", mode)
  assert.deepEqual(await checkBoard(page.locator("#before"), v.request, left.positions), left.score)
  assert.deepEqual(await checkBoard(page.locator("#after"), v.request, right.positions), right.score)
  await checkScores(page, left.score, right.score)
}

try {
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: 1360, height: 950 },
    reducedMotion: "reduce"
  })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (url.protocol === "file:") await page.context().setOffline(true)
  await page.goto(url.href)
  await page.locator("#review").waitFor({ state: "visible" })
  const embedded = await page.locator("#embedded-gallery").count()
  const galleryURL = new URL(url.searchParams.get("gallery") ?? "./verified.gallery.json", url).href
  const gallery = embedded
    ? JSON.parse(await page.locator("#embedded-gallery").textContent())
    : await (await page.request.get(galleryURL)).json()
  const chartNames = [...new Set(gallery.cases.map((c) => c.chart))]
  if (!preview) assert.ok(gallery.cases.some((c) => c.id === "galton-sample" && c.sample?.balls.length))
  for (const name of expectedCharts) assert.ok(chartNames.includes(name), "Missing public chart " + name)
  assert.ok(chartNames.every((name) => expectedCharts.includes(name) || name === "StreamPhysicsFrame"))
  let variants = 0
  for (const current of gallery.cases) {
    await choose(page, "chart", current.chart)
    if (await page.locator("#example").isVisible()) await choose(page, "example", current.id)
    for (const [index, v] of current.variants.entries()) {
      await choose(page, "priority", v.request.priority)
      await page.locator("#placement").click()
      const valid = v.proof?.status === "lean-verified"
      if (current.sample) {
        const s = current.sample
        assert.ok((await page.locator("#sample-summary").innerText()).includes("seed " + s.seed))
        await page.locator("#sample-reading").evaluate((details) => {
          details.open = true
        })
        assert.equal(await page.locator("#sample-rows tr").count(), s.count)
        for (const ball of s.balls) {
          const path = page.locator("#sample-rows tr").filter({
            has: page.getByRole("rowheader", { name: ball.id, exact: true })
          })
          assert.deepEqual(await path.locator("td").allTextContents(), [
            ball.turns.map((right) => (right ? "R" : "L")).join(" "),
            String(ball.pathRights),
            ball.side,
            String(ball.bin + 1)
          ])
          const points = (await path.locator("polyline").getAttribute("points")).split(" ")
          assert.deepEqual(points, [
            "0,0",
            ...ball.turns.map(
              (_, i) => 2 * ball.turns.slice(0, i + 1).filter(Boolean).length - i - 1 + "," + (i + 1)
            )
          ])
        }
        if (!preview) {
          assert.equal(v.sampleProof?.status, "lean-verified")
          assert.equal(await page.locator("#assurance").getAttribute("data-sample-verified"), "true")
          assert.ok((await page.locator("#source-assurance").innerText()).includes("seed-driven turns"))
        }
      } else assert.ok(await page.locator("#sample-reading").isHidden())
      if (!preview) {
        assert.ok(valid, "Expected a checked proof for " + current.id)
        assert.equal(
          await page.locator("#assurance").getAttribute("data-source-verified"),
          String(Boolean(v.sourceProof))
        )
        assert.equal(
          await page.locator("#assurance").getAttribute("data-lower-bound-verified"),
          String(Boolean(v.lowerBoundProof))
        )
        if (v.sourceProof)
          assert.ok(
            (await page.locator("#source-assurance").innerText()).includes(v.sourceProof.claims[0])
          )
      }
      assert.equal(await page.locator("#assurance").getAttribute("data-verified"), String(valid))
      if (valid)
        assert.ok(
          (await page.locator("#assurance").innerText()).includes(
            v.request.bodies.every((b) => b.fixed) && v.proof.feasibleLayouts === "1"
              ? "single legal placement"
              : v.lowerBoundProof || v.proof.scope === "global-optimum"
                ? "allowed placements"
                : "global minimum remains open"
          )
        )
      await checkNative(page, v, "authored")
      await checkNative(page, v, "local")
      if (index === 0) {
        await hover(page, v, v.result.optimized.positions, true)
        await page.locator("#targets").check()
        assert.equal(await page.locator("#after .target").count(), v.request.bodies.length)
        await page.locator("#targets").uncheck()
        await page.locator("#candidates").check()
        assert.ok((await page.locator("#after .candidate").count()) >= v.request.bodies.length)
        await page.locator("#candidates").uncheck()
        await choose(page, "comparison", "reference")
        const img = page.locator("#before img")
        assert.ok(
          await img.evaluate(async (node) => {
            await node.decode()
            return node.naturalWidth > 0 && node.naturalHeight > 0
          })
        )
        if (screenshotDir) {
          if (["bounded", "lower-bound"].includes(current.id)) await choose(page, "comparison", "authored")
          await page.getByRole("heading", { level: 1 }).scrollIntoViewIfNeeded()
          await page.screenshot({
            path: resolve(screenshotDir, current.id + ".png"),
            fullPage: true
          })
        }
      }
      await page.locator("#motion").click()
      await choose(page, "comparison", "previous")
      const max = v.result.trace.length - 1
      const t = max
      if (max > 0) {
        await page.locator("#tick").focus()
        await page.keyboard.press("End")
      } else {
        assert.equal(await page.locator("#play").isDisabled(), true)
        assert.equal(await page.locator("#tick").isDisabled(), true)
      }
      await checkBoard(page.locator("#before"), v.request, v.result.trace[Math.max(0, t - 1)])
      await checkBoard(page.locator("#after"), v.request, v.result.trace[t])
      if (index === 0) await hover(page, v, v.result.trace[t])
      if (screenshotDir && index === 0 && current.id === "swarm") {
        await choose(page, "comparison", "initial")
        await page.getByRole("heading", { level: 1 }).scrollIntoViewIfNeeded()
        await page.screenshot({ path: resolve(screenshotDir, "swarm-motion.png"), fullPage: true })
      }
      variants++
    }
  }
  const first = gallery.cases[0]
  await choose(page, "chart", first.chart)
  if (await page.locator("#example").isVisible()) await choose(page, "example", first.id)
  await choose(page, "priority", first.variants[0].request.priority)
  const sample = first.variants[0]
  await page.locator("#motion").click()
  if (sample.result.trace.length > 1) {
    await page.locator("#tick").focus()
    await page.keyboard.press("Home")
    await page.locator("#play").click()
    await page.waitForFunction(() => Number(document.querySelector("#tick").value) > 0)
    if ((await page.locator("#play").textContent()) === "Pause") await page.locator("#play").click()
  }
  await page.locator("#placement").click()
  await page.setViewportSize({ width: 390, height: 780 })
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Mobile page must fit"
  )
  await hover(page, sample, sample.result.optimized.positions)
  const firstMark = page.locator("#after .body-mark").first()
  await firstMark.focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  assert.ok(await page.locator("#selection").innerText())
  await page.keyboard.press("Escape")
  await page.getByRole("tooltip").waitFor({ state: "hidden" })
  await page.locator("#records summary").click()
  await page.locator("#bodies tbody tr").first().waitFor({ state: "visible" })
  assert.equal(await page.locator("#bodies tbody tr").count(), sample.request.bodies.length)
  for (const id of ["swarm", "lower-bound", "galton-sample"]) {
    const c = gallery.cases.find((example) => example.id === id)
    if (!c && preview) continue
    assert.ok(c, "Missing review example " + id)
    const link = new URL(url)
    link.searchParams.set("example", id)
    link.searchParams.set("view", "motion")
    link.searchParams.set("priority", "fidelity")
    link.searchParams.set("comparison", "reference")
    await page.goto(link.href)
    await page.locator("#review").waitFor({ state: "visible" })
    assert.equal(await page.locator("#chart").inputValue(), c.chart)
    assert.equal(await page.locator("#example").inputValue(), id)
    assert.equal(await page.locator("#comparison").inputValue(), "reference")
    assert.equal(await page.locator("#priority").inputValue(), "fidelity")
    assert.equal(await page.locator("#motion").getAttribute("aria-pressed"), "true")
  }
  if (!embedded && !preview) {
    const stale = structuredClone(gallery)
    for (const v of stale.cases[0].variants) v.result.trace[0][0].vx++
    await page.route(galleryURL, (route) => route.fulfill({ json: stale }))
    await page.reload()
    await page.locator("#review").waitFor({ state: "visible" })
    await choose(page, "chart", first.chart)
    if (await page.locator("#example").isVisible()) await choose(page, "example", first.id)
    assert.equal(await page.locator("#assurance").getAttribute("data-verified"), "false")
  }
  if (!embedded && !preview && first.variants[0].sourceProof) {
    const changed = structuredClone(gallery)
    for (const v of changed.cases[0].variants) v.semantics[0].id += "-edited"
    await page.route(galleryURL, (route) => route.fulfill({ json: changed }))
    await page.reload()
    await page.locator("#review").waitFor({ state: "visible" })
    await choose(page, "chart", first.chart)
    if (await page.locator("#example").isVisible()) await choose(page, "example", first.id)
    assert.equal(await page.locator("#assurance").getAttribute("data-verified"), "true")
    assert.equal(await page.locator("#assurance").getAttribute("data-source-verified"), "false")
  }
  if (!embedded && !preview) {
    const changed = structuredClone(gallery)
    const mechanical = changed.cases.find((c) => c.id === "galton-sample")
    const turns = mechanical.sample.balls[0].turns
    turns[0] = !turns[0]
    await page.route(galleryURL, (route) => route.fulfill({ json: changed }))
    const link = new URL(url)
    link.searchParams.set("example", mechanical.id)
    link.searchParams.set("priority", "fidelity")
    await page.goto(link.href)
    await page.locator("#review").waitFor({ state: "visible" })
    assert.equal(await page.locator("#example").inputValue(), mechanical.id)
    assert.equal(await page.locator("#priority").inputValue(), "fidelity")
    assert.equal(await page.locator("#assurance").getAttribute("data-source-verified"), "true")
    assert.equal(await page.locator("#assurance").getAttribute("data-sample-verified"), "false")
  }
  assert.deepEqual(errors, [])
  console.log(
    engine +
      " physics review passed for " +
      chartNames.length +
      " chart types and " +
      variants +
      " variants."
  )
} finally {
  await browser.close()
  await server?.close()
}
