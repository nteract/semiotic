import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { serve } from "./serve-consumer.mjs"
import { paintedPoint } from "./network-painted-point.mjs"
import { initSolver } from "../examples/network-author/solver.mjs"

const root = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "")
const require = createRequire(import.meta.url)
const json = async (path) =>
  JSON.parse(await readFile(join(root, path), "utf8"))
const cases = await json("examples/network-optimality/cases.json")
const wasm = await initSolver(
  await readFile(join(root, "target/network-author.wasm"))
)
const validate = new (require("ajv"))({ strict: false }).compile(
  await json("contracts/network-author.schema.json")
)
const binary = join(root, "target/release/semiotic4-network")
const native = (command, input) =>
  spawnSync(binary, [command], {
    input: JSON.stringify(input),
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024
  })
for (const c of cases) {
  const q = {
    ...(await json("fixtures/network/" + c.file + ".json")),
    kind: c.kind,
    includeScene: true
  }
  assert.ok(validate(q), c.id + " " + JSON.stringify(validate.errors))
  const a = native(c.kind, q),
    b = native("author", q)
  assert.equal(a.status, 0, a.stderr)
  assert.equal(b.status, 0, b.stderr)
  assert.equal(a.stdout, b.stdout)
  const browser = wasm(q)
  const expected = JSON.parse(a.stdout)
  // Geometry may differ by platform libm rounding for trigonometric circle
  // marks. Check the complete discrete decision and every drawn identity.
  for (const key of Object.keys(expected)) {
    if (["scene", "authoredScene"].includes(key)) {
      for (const type of ["nodes", "edges"])
        assert.deepEqual(
          browser[key][type].map((m) => m.id),
          expected[key][type].map((m) => m.id)
        )
    } else assert.deepEqual(browser[key], expected[key], c.kind + " " + key)
  }
  assert.throws(() => wasm({ ...q, mystery: 123 }))
  assert.equal(validate({ ...q, mystery: 123 }), false)
}
assert.notEqual(
  native("tree-optimal", {
    ...(await json("fixtures/network/hierarchy-optimal.json")),
    kind: "cluster-optimal"
  }).status,
  0
)
const host = process.argv[2] ? null : await serve(root)
const engine = process.env.NETWORK_BROWSER ?? "chromium"
const browser = await require("playwright")[engine].launch()
try {
  const page = await browser.newPage({ viewport: { width: 1240, height: 900 } })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (!host) await page.route(/^https?:/, (r) => r.abort())
  await page.goto(
    process.argv[2] ?? new URL("examples/network-optimality/", host.url).href
  )
  await page.getByText("Optimum reached", { exact: true }).waitFor()
  async function inspect(type) {
    const marks = await page
      .locator("#plot .mark[data-type=" + type + "]")
      .all()
    for (const mark of marks) {
      const pt = await paintedPoint(mark)
      if (!pt) continue
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r))
          )
      )
      await page.mouse.move(pt.x + 1, pt.y + 1)
      await page.mouse.move(pt.x, pt.y)
      const tip = page.locator("#tip")
      await tip.waitFor({ state: "visible" })
      assert.equal(
        await tip.textContent(),
        await mark.getAttribute("data-info")
      )
      assert.ok(
        (await tip.textContent()).includes(
          await mark.getAttribute("data-id")
        ) || type === "node"
      )
      const b = await tip.boundingBox(),
        v = page.viewportSize()
      assert.ok(
        b.x >= 0 &&
          b.y >= 0 &&
          b.x + b.width <= v.width + 1 &&
          b.y + b.height <= v.height + 1
      )
      assert.ok(
        Math.hypot(
          Math.max(0, b.x - pt.x, pt.x - b.x - b.width),
          Math.max(0, b.y - pt.y, pt.y - b.y - b.height)
        ) < 24
      )
      await page.keyboard.press("Escape")
      await tip.waitFor({ state: "hidden" })
      return
    }
    throw Error(
      "No reachable painted " +
        type +
        " for " +
        (await page.locator("#case").inputValue())
    )
  }
  const score = () => page.locator("#upper").innerText()
  assert.equal(await score(), "70")
  await page.fill("#extraTracks", "1")
  assert.equal(await score(), "62")
  await page.getByText("Return sides", { exact: true }).click()
  await page.selectOption("#side-intake-review", "bottom")
  assert.equal(
    await page
      .locator('[data-id="intake-review"][data-type="edge"]')
      .first()
      .getAttribute("data-side"),
    "bottom"
  )
  await page.fill("#minValue", "1000")
  assert.equal(await page.locator("#plot [data-mode=full]").count(), 0)
  for (const c of cases) {
    await page.selectOption("#case", c.id)
    const q = JSON.parse(await page.locator("#config").textContent())
    const direct = wasm(q)
    assert.equal(
      await page.locator("#status").textContent(),
      direct.optimal ? "Optimum reached" : "Bound remains open",
      c.id
    )
    assert.equal(
      await page.locator("#plot .mark[data-type=node]").count(),
      direct.scene.nodes.length,
      c.id
    )
    await inspect("node")
    if (direct.scene.edges.length) await inspect("edge")
  }
  await page.selectOption("#case", "treemap")
  await page.selectOption("#axis", "horizontal")
  assert.equal(await score(), "4 (4/1)")
  await page.selectOption("#parentId", "housing")
  assert.equal(await page.locator("#plot .mark[data-type=node]").count(), 2)
  await page.selectOption("#case", "circlepack")
  assert.equal(await score(), "208")
  await page.fill("#width", "1")
  await page.waitForFunction(
    () => document.querySelector("#upper").textContent === "—"
  )
  await page.fill("#width", "136")
  assert.equal(await score(), "208")
  await page.selectOption("#case", "orbit")
  await page.fill("#padding", "22")
  await page.selectOption("#zoom", "native")
  await inspect("node")
  await page.selectOption("#case", "dag")
  await page.selectOption("#budget", "0")
  assert.equal(await page.locator("#status").innerText(), "Bound remains open")
  await page.selectOption("#case", "tree")
  assert.equal(await score(), "22")
  await page.fill("#keepOrder", "100")
  assert.equal(await score(), "35")
  await page.selectOption("#drawing", "authoredScene")
  await page.selectOption("#zoom", "200")
  await page.setViewportSize({ width: 785, height: 690 })
  await page
    .locator("#viewport")
    .evaluate((el) => el.scrollTo(el.scrollWidth / 3, el.scrollHeight / 5))
  await inspect("edge")
  assert.deepEqual(errors, [])
  console.log(
    engine +
      ": " +
      cases.length +
      " network examples, native/WASM decisions, chart controls and painted mark/edge inspection"
  )
} finally {
  await browser.close()
  await host?.close()
}
