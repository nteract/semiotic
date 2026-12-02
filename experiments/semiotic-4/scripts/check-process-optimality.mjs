import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { serve } from "./serve-consumer.mjs"
import { paintedPoint } from "./network-painted-point.mjs"
import { initSolver } from "../examples/network-author/solver.mjs"

const root = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "")
const bin = join(root, "target/release/semiotic4-network")
const wasm = await initSolver(
  await readFile(join(root, "target/network-author.wasm"))
)
const fixture = JSON.parse(
  await readFile(
    join(root, "fixtures/network/process-arrangement.json"),
    "utf8"
  )
)
const require = createRequire(import.meta.url)
const schema = JSON.parse(
  await readFile(join(root, "contracts/network-author.schema.json"), "utf8")
)
const validate = new (require("ajv"))({ strict: false }).compile(schema)
for (const bad of [
  { ...fixture, costs: { leaveRoom: null } },
  { ...fixture, costs: { shortenLinks: 1001 } },
  { ...fixture, costs: { keepOrder: 0.5 } },
  { ...fixture, costs: { mystery: true } },
  { ...fixture, searchBudget: 100001 },
  { ...fixture, nodes: [{ id: "x", layer: 0 }] },
  {
    ...fixture,
    edges: [{ id: "missing-times", source: "a", target: "b", value: 1 }]
  }
]) {
  assert.equal(validate(bad), false)
  assert.throws(() => wasm(bad))
}
for (const bad of [
  { ...fixture, nodes: [...fixture.nodes, fixture.nodes[0]] },
  {
    ...fixture,
    edges: [{ ...fixture.edges[0], endTime: fixture.edges[0].startTime }]
  }
])
  assert.throws(() => wasm(bad))
for (const q of [
  fixture,
  {
    ...fixture,
    costs: { leaveRoom: true, avoidCrossings: 12 },
    includeScene: true
  }
]) {
  assert.ok(validate(q), JSON.stringify(validate.errors))
  const native = spawnSync(bin, ["process-optimal"], {
    input: JSON.stringify(q),
    encoding: "utf8"
  })
  assert.equal(native.status, 0, native.stderr)
  assert.deepEqual(wasm(q), JSON.parse(native.stdout))
}
const host = process.argv[2] ? null : await serve(root)
const url =
  process.argv[2] ?? new URL("examples/process-optimality/", host.url).href
const engine = process.env.NETWORK_BROWSER ?? "chromium"
const browser = await require("playwright")[engine].launch()
try {
  const page = await browser.newPage({ viewport: { width: 1240, height: 900 } })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (!host) await page.route(/^https?:/, (r) => r.abort())
  await page.goto(url)
  await page.getByText("Global minimum reached").waitFor()
  assert.equal(await page.locator("#gap").innerText(), "0")
  assert.match(await page.locator("#work").innerText(), /^0 subset states/)
  async function inspect(type) {
    const marks = page.locator("#plot .mark[data-type=" + type + "]")
    for (const mark of await marks.all()) {
      const p = await paintedPoint(mark)
      if (!p) continue
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          )
      )
      await page.mouse.move(p.x + 1, p.y + 1)
      await page.mouse.move(p.x, p.y)
      await page.locator("#tip:visible").waitFor()
      const tooltip = page.locator("#tip")
      assert.equal(
        await tooltip.textContent(),
        await mark.getAttribute("data-info")
      )
      const box = await tooltip.boundingBox(),
        viewport = page.viewportSize()
      assert.ok(
        Math.hypot(
          Math.max(0, box.x - p.x, p.x - box.x - box.width),
          Math.max(0, box.y - p.y, p.y - box.y - box.height)
        ) < 24
      )
      assert.ok(
        box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= viewport.width &&
          box.y + box.height <= viewport.height
      )
      await page.keyboard.press("Escape")
      await tooltip.waitFor({ state: "hidden" })
      return
    }
    throw Error("No painted " + type + " reachable")
  }
  await inspect("node")
  await inspect("edge")
  await page.selectOption("#case", "certified-timed")
  assert.equal(await page.locator("#upper").innerText(), "103")
  assert.equal(await page.locator("#gap").innerText(), "0")
  await page.selectOption("#case", "components")
  await page.getByText(/Independent sets of lanes/).waitFor()
  await page.selectOption("#case", "window")
  await page.getByText(/Activity-band coverage is included/).waitFor()
  assert.equal(await page.locator("#gap").innerText(), "0")
  await page.selectOption("#drawing", "authoredScene")
  await page.selectOption("#zoom", "200")
  await page
    .locator("#viewport")
    .evaluate((el) => el.scrollTo(el.scrollWidth / 4, 0))
  await page.setViewportSize({ width: 800, height: 700 })
  await inspect("edge")
  await page.selectOption("#case", "fulfillment")
  await page.selectOption("#budget", "0")
  const first = Number(
    (await page.locator("#gap").innerText()).replaceAll(",", "")
  )
  assert.ok(first > 0, "fixture must exhibit an open full-objective interval")
  await page.selectOption("#budget", "20000")
  const second = Number(
    (await page.locator("#gap").innerText()).replaceAll(",", "")
  )
  assert.ok(second < first)
  assert.equal(await page.locator("#upper").innerText(), "143")
  await page.getByText(/enumeration of all 3,628,800/).waitFor()
  await page.fill("#keepOrder", "1000")
  assert.equal(
    await page.locator("#metrics tr").last().locator("td").nth(2).textContent(),
    "0"
  )
  assert.deepEqual(errors, [])
  console.log(
    engine +
      " process solver · native/WASM parity, drawing bounds, cost controls, paint hover, zoom and dismissal"
  )
} finally {
  await browser.close()
  await host?.close()
}
