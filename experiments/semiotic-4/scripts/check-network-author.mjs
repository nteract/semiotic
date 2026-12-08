import { paintedPoint } from "./network-painted-point.mjs"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { mkdir, readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import { serve } from "./serve-consumer.mjs"
import { initSolver } from "../examples/network-author/solver.mjs"

const playwright = createRequire(import.meta.url)("playwright")
const engine = process.env.NETWORK_BROWSER ?? "chromium"
const supplied = process.argv.slice(2).find((arg) => !arg.startsWith("--"))
const screenshot = process.argv
  .find((arg) => arg.startsWith("--screenshots="))
  ?.slice("--screenshots=".length)
const directory = fileURLToPath(new URL("../", import.meta.url)).replace(
  /\/$/,
  ""
)
const server = supplied ? null : await serve(directory)
const url = new URL(supplied ?? "examples/network-author/", server?.url)
url.searchParams.set("renderer", "svg")
const solve = await initSolver(
  await readFile(resolve(directory, "target/network-author.wasm"))
)
const fixtures = (
  await Promise.all(
    ["flows", "families", "dependency-matrix"].map(async (name) =>
      JSON.parse(
        await readFile(
          resolve(directory, "fixtures/network-author/" + name + ".json"),
          "utf8"
        )
      )
    )
  )
).flat()
const errors = []
let browser
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 })
const selector = (type, id) =>
  ".mark[data-type=" +
  JSON.stringify(type) +
  "][data-id=" +
  JSON.stringify(id) +
  "]"
async function settings(page) {
  return JSON.parse(await page.locator("#json").textContent())
}
async function choose(page, example) {
  const chart = page.locator("#chart"),
    picker = page.locator("#example")
  if ((await chart.inputValue()) !== example.input.kind)
    await chart.selectOption(example.input.kind)
  if ((await picker.inputValue()) !== example.id)
    await picker.selectOption(example.id)
  await page
    .locator("#app[data-example=" + JSON.stringify(example.id) + "]")
    .waitFor()
}
async function updateNumber(page, id, value) {
  await page.locator("#" + id).fill(String(value))
  await page.locator("#" + id).press("Tab")
}
async function expectScene(page, example) {
  const authored = await settings(page)
  const result = solve({ ...example.input, ...authored })
  const current =
    (await page.locator("#view").inputValue()) === "authored"
      ? result.candidates[0]
      : result.candidates[result.ranking.selected]
  const scene = current.scene
  assert.equal(
    Number(await page.locator("#app").getAttribute("data-selected")),
    result.ranking.selected
  )
  const drawn = await page.locator("#plot svg").evaluate((root) => ({
    viewBox: root.getAttribute("viewBox"),
    nodes: [...root.querySelectorAll('[data-type="node"]')].map((item) => [
      item.dataset.id,
      item.querySelector(".surface").tagName,
      item.querySelector(".surface").getAttribute("transform")
    ]),
    edges: [...root.querySelectorAll('[data-type="edge"]')].map((item) => [
      item.dataset.id,
      item.dataset.part ?? null,
      item.querySelector("path").getAttribute("d"),
      [...item.querySelectorAll("path")].map((p) => p.getAttribute("transform"))
    ])
  }))
  assert.equal(drawn.viewBox, [0, 0, scene.width, scene.height].join(" "))
  const tags = { circle: "circle", rect: "rect", arc: "path" }
  assert.deepEqual(
    drawn.nodes,
    scene.nodes.map((n) => [n.id, tags[n.shape], n.transform ?? null])
  )
  assert.deepEqual(
    drawn.edges,
    scene.edges.map((e) => [
      e.id,
      e.part ?? null,
      e.path,
      Array(e.shape === "line" && (e.width ?? 2) < 10 ? 2 : 1).fill(
        e.transform ?? null
      )
    ])
  )
  if (example.input.kind === "process") {
    const rects = await page
      .locator('#plot [data-type="node"] rect')
      .evaluateAll((marks) =>
        marks.map((m) => {
          const root = m.ownerSVGElement
          const transform = root
              .getScreenCTM()
              .inverse()
              .multiply(m.getScreenCTM()),
            box = m.getBBox()
          const toView = (x, y) => new DOMPoint(x, y).matrixTransform(transform)
          const a = toView(box.x, box.y),
            b = toView(box.x + box.width, box.y + box.height)
          return [a.x, a.y, b.x, b.y]
        })
      )
    for (const [i, n] of scene.nodes.entries()) {
      assert.ok(
        n.localRect && n.transform,
        "Integer process geometry has a shared transform"
      )
      const expected = [n.left, n.top, n.left + n.width, n.top + n.height]
      expected.forEach((v, j) =>
        assert.ok(
          Math.abs(v - rects[i][j]) < 0.1,
          "Projected process rectangle " + n.id
        )
      )
    }
  }
  assert.doesNotMatch(JSON.stringify(drawn), /NaN|Infinity/)
  for (const [goal, value] of Object.entries(
    result.candidates[result.ranking.selected].metrics
  )) {
    const cells = await page
      .locator("#measures tr[data-goal=" + JSON.stringify(goal) + "] td")
      .allTextContents()
    assert.deepEqual(cells, [
      format.format(result.candidates[0].metrics[goal]),
      format.format(value)
    ])
  }
  return current
}

async function inspect(page, mark) {
  const info = await mark.getAttribute("data-info")
  const p = await paintedPoint(mark)
  assert.ok(p, "No visible pixels for " + info)
  await page.mouse.move(p.x + 1, p.y + 1)
  await page.mouse.move(p.x, p.y)
  const tip = page.getByRole("tooltip")
  await tip.waitFor({ state: "visible" })
  assert.equal(await tip.innerText(), info)
  const b = await tip.boundingBox()
  assert.ok(
    Math.hypot(
      Math.max(0, b.x - p.x, p.x - b.x - b.width),
      Math.max(0, b.y - p.y, p.y - b.y - b.height)
    ) < 24,
    "Tooltip follows its mark"
  )
  return p
}
async function inspectAny(page, type) {
  const options = await page
    .locator("#plot [data-type=" + JSON.stringify(type) + "]")
    .all()
  if (!options.length) return
  for (const mark of options)
    if (await paintedPoint(mark)) {
      await inspect(page, mark)
      return
    }
  assert.fail("No " + type + " geometry could be inspected")
}
async function checkDirections(page, example, scene) {
  const kind = example.input.kind
  if (!["matrix", "dependencyMatrix", "chord"].includes(kind)) return
  const names = new Map(scene.nodes.map((n) => [n.id, n.label ?? n.id]))
  let edge
  if (kind === "matrix")
    edge = scene.edges.find(
      (e) =>
        e.records?.length === 1 &&
        e.records[0].source === e.target &&
        e.source !== e.target
    )
  else if (kind === "chord")
    edge = scene.edges.find(
      (e) =>
        e.records?.some((r) => r.source === e.source) &&
        e.records?.some((r) => r.source === e.target) &&
        e.source !== e.target
    )
  else edge = scene.edges.find((e) => e.records?.length > 1)
  assert.ok(edge, "Directional fixture has an inspectable example for " + kind)
  const mark = page.locator(selector("edge", edge.id))
  await inspect(page, mark)
  const info = await page.getByRole("tooltip").innerText()
  const direction = kind === "dependencyMatrix" ? " → " : " ↔ "
  assert.equal(
    info.split("\n")[0],
    names.get(edge.source) + direction + names.get(edge.target)
  )
  const source = new Map(
    (example.input.edges ?? edge.records).map((e) => [e.id, e])
  )
  for (const r of edge.records) {
    const original = source.get(r.id)
    assert.ok(original)
    assert.ok(
      info.includes(
        r.id +
          " · " +
          names.get(original.source) +
          " → " +
          names.get(original.target) +
          " · " +
          original.value
      )
    )
  }
  if (kind === "chord") {
    const n = scene.nodes.find((n) => n.incoming !== n.outgoing)
    await inspect(page, page.locator(selector("node", n.id)))
    const text = await page.getByRole("tooltip").innerText()
    const sum = (key) =>
      example.input.edges
        .filter((e) => e[key] === n.id)
        .reduce((s, e) => s + e.value, 0)
    assert.ok(
      text.includes("Incoming · " + sum("target")) &&
        text.includes("Outgoing · " + sum("source"))
    )
    assert.ok(!text.includes("undefined"))
  }
}
try {
  browser = await playwright[engine].launch()
  const page = await browser.newPage({ viewport: { width: 1360, height: 980 } })
  page.on("pageerror", (error) => errors.push(error.message))
  if (url.protocol === "file:")
    await page.route(/^https?:/, (route) => {
      errors.push("Unexpected offline request " + route.request().url())
      return route.abort()
    })
  await page.goto(url.href)
  await page.locator("#app:not([hidden])").waitFor()
  if (screenshot) await mkdir(screenshot, { recursive: true })
  for (const example of fixtures) {
    await choose(page, example)
    const candidate = await expectScene(page, example)
    await checkDirections(page, example, candidate.scene)
    await inspectAny(page, "node")
    await inspectAny(page, "edge")
    await page.getByRole("heading", { level: 1 }).hover()
    await page.getByRole("tooltip").waitFor({ state: "hidden" })
    if (screenshot) {
      await page.evaluate(() => scrollTo(0, 0))
      await page.screenshot({
        path: resolve(screenshot, example.id + ".png"),
        fullPage: true
      })
    }
  }
  // Reader needs choose the weights. The list on screen is the order sent,
  // the report on screen is the engine's, and a weight set by hand stands.
  const force = fixtures.find((c) => c.id === "force")
  await choose(page, force)
  assert.equal(await page.locator("#intent-report").isHidden(), true)
  const need = (aim) => page.locator("#priorities li[data-aim=" + JSON.stringify(aim) + "]")
  const reported = () =>
    page
      .locator("#aims tbody tr")
      .evaluateAll((rows) => rows.map((row) => [row.dataset.aim, row.dataset.status]))
  const sent = (priorities) =>
    page.waitForFunction(
      (wanted) =>
        JSON.stringify(JSON.parse(document.querySelector("#json").textContent).intent?.priorities) ===
        JSON.stringify(wanted),
      priorities
    )
  await need("connections").getByRole("checkbox").check()
  await need("groups").getByRole("checkbox").check()
  await sent(["connections", "groups"])
  assert.deepEqual(await settings(page), { intent: { priorities: ["connections", "groups"] } })
  const linksFirst = await expectScene(page, force)
  const expected = solve({ ...force.input, intent: { priorities: ["connections", "groups"] } })
  assert.deepEqual(await reported(), expected.intent.aims.map((entry) => [entry.aim, entry.status]))
  assert.deepEqual((await reported())[0], ["connections", "set"])
  for (const [goal, weight] of Object.entries(expected.ranking.weights))
    assert.equal(await page.locator("#goal-" + goal).inputValue(), String(weight), goal)
  await inspectAny(page, "node")
  await inspectAny(page, "edge")
  // Moving a need earlier sends the new order and draws a different chart.
  await need("groups").getByRole("button", { name: "Move See groups earlier" }).click()
  await sent(["groups", "connections"])
  assert.deepEqual(
    await page.locator("#priorities li").evaluateAll((items) => items.slice(0, 2).map((item) => item.dataset.aim)),
    ["groups", "connections"]
  )
  const groupsFirst = await expectScene(page, force)
  assert.notEqual(groupsFirst.name, linksFirst.name, "the order of reader needs changes the drawing")
  assert.deepEqual((await reported())[0], ["groups", "set"])
  await inspectAny(page, "node")
  // A weight set by hand stands, and the report says so.
  await page.locator("#goal-leaveRoom").fill("47")
  await page.locator('#aims tbody tr[data-status="overridden"]').first().waitFor()
  const byHand = await settings(page)
  assert.equal(byHand.goals.leaveRoom, 47)
  assert.deepEqual(byHand.intent, { priorities: ["groups", "connections"] })
  await expectScene(page, force)
  assert.match(await page.locator("#priority-state").textContent(), /set by hand/)
  // With nothing ticked the page sends goals alone, as it did before.
  await need("groups").getByRole("checkbox").uncheck()
  await need("connections").getByRole("checkbox").uncheck()
  await page.locator("#intent-report").waitFor({ state: "hidden" })
  assert.equal("intent" in (await settings(page)), false)
  await expectScene(page, force)

  // Set all active goals to zero, then increase one priority by an off-preset amount.
  const process = fixtures.find((c) => c.input.kind === "process")
  await choose(page, process)
  const goals = await page.locator("#goals [data-goal]").all()
  for (const item of goals) await item.fill("0")
  await goals[0].fill("47")
  await page.waitForFunction(() =>
    Object.values(
      JSON.parse(document.querySelector("#json").textContent).goals
    ).includes(47)
  )
  await expectScene(page, process)
  await page.locator("#mode").selectOption("binary")
  assert.equal(typeof Object.values((await settings(page)).goals)[0], "boolean")
  await page.locator("#goals input").first().uncheck()
  await page.waitForFunction(() =>
    Object.values(
      JSON.parse(document.querySelector("#json").textContent).goals
    ).every((w) => w === false)
  )
  assert.equal(
    (await expectScene(page, process)).name,
    solve({ ...process.input, goals: {} }).candidates[0].name
  )
  await page.locator("#mode").selectOption("weighted")
  const circular = fixtures.find((c) => c.input.kind === "circular")
  await choose(page, circular)
  await page.locator("#side").selectOption("both")
  await updateNumber(page, "min-value", 0)
  await updateNumber(page, "max-full", 4)
  let candidate = await expectScene(page, circular)
  assert.ok(
    candidate.routing.tracks.top.length &&
      candidate.routing.tracks.bottom.length,
    "Both sides have return tracks"
  )
  assert.ok(
    candidate.routing.counts.full && candidate.routing.counts.faded,
    "Example contains both return representations"
  )
  const full = candidate.routing.returns.find((r) => r.mode === "full")
  const override = page.getByLabel("Side preference for " + full.id, {
    exact: true
  })
  await override.selectOption(full.side === "top" ? "bottom" : "top")
  candidate = await expectScene(page, circular)
  assert.notEqual(
    candidate.routing.returns.find((r) => r.id === full.id).side,
    full.side
  )
  await page.locator("#side").selectOption("bottom")
  candidate = await expectScene(page, circular)
  assert.equal(candidate.routing.tracks.top.length, 0)
  await updateNumber(page, "gap", 29)
  assert.equal((await expectScene(page, circular)).routing.gap, 29)
  await page.locator("#side").selectOption("top")
  assert.equal(
    (await expectScene(page, circular)).routing.tracks.bottom.length,
    0
  )
  await updateNumber(page, "min-value", 1000000)
  candidate = await expectScene(page, circular)
  assert.equal(candidate.routing.counts.full, 0)
  await updateNumber(page, "min-value", 0)
  await updateNumber(page, "max-full", 0)
  candidate = await expectScene(page, circular)
  assert.equal(candidate.routing.counts.full, 0)
  const r = candidate.routing.returns[0]
  const pair = page.locator(selector("edge", r.id))
  assert.equal(await pair.count(), 2)
  const out = page.locator(selector("edge", r.id) + '[data-part="out"]'),
    into = page.locator(selector("edge", r.id) + '[data-part="in"]')
  for (const end of [out, into]) {
    assert.match(
      await end.locator(".surface").getAttribute("stroke"),
      /^url\(#fade-/
    )
    const p = await inspect(page, end)
    await page.mouse.click(p.x, p.y)
    assert.ok((await page.locator("#selection").textContent()).includes(r.id))
    assert.equal(
      await page
        .locator(selector("edge", r.id) + '[aria-pressed="true"]')
        .count(),
      2
    )
    await page.keyboard.press("Escape")
  }
  await out.focus()
  await page.keyboard.press("Enter")
  await page.keyboard.press("ArrowRight")
  assert.ok(
    await into.evaluate((m) => m === document.activeElement),
    "Arrow keys jump to the other end"
  )
  await page.keyboard.press("Escape")
  await page.getByRole("tooltip").waitFor({ state: "hidden" })
  await page.locator("#view").selectOption("authored")
  await expectScene(page, circular)
  await page.locator("#view").selectOption("selected")
  await page.locator("#zoom-in").click()
  await page.locator("#zoom-in").click()
  await page.locator("#viewport").evaluate((node) => {
    node.scrollTo(node.scrollWidth * 0.3, node.scrollHeight * 0.1)
  })
  await page.setViewportSize({ width: 390, height: 800 })
  await inspect(page, into)
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1
    ),
    "Mobile drawing stays inside the page"
  )
  await page.locator("#mobile-controls").click()
  await page.locator("#reset").click()
  await page.locator("#mobile-controls").click()
  if (screenshot) {
    await page.evaluate(() => scrollTo(0, 0))
    await page.screenshot({ path: resolve(screenshot, "circular-mobile.png") })
    const atlas = fixtures.find((c) => c.input.kind === "dependencyMatrix")
    await choose(page, atlas)
    await inspectAny(page, "edge")
    await page.getByRole("heading", { level: 1 }).hover()
    await page.evaluate(() => scrollTo(0, 0))
    await page.screenshot({ path: resolve(screenshot, "atlas-mobile.png") })
  }
  assert.equal(await page.locator("#zoom-level").textContent(), "100%")
  await page.goto(
    new URL("?example=" + encodeURIComponent(process.id), url).href
  )
  await page
    .locator("#app[data-example=" + JSON.stringify(process.id) + "]")
    .waitFor()
  assert.deepEqual(errors, [])
  console.log(
    engine +
      " passed " +
      fixtures.length +
      " examples, live goal weights, return routing and paired fades, chart zoom, mobile hit testing and keyboard navigation."
  )
} finally {
  await browser?.close()
  await server?.close()
}
