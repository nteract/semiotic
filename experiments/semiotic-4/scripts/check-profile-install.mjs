import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import assert from "node:assert/strict"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"
import { serve } from "./serve-consumer.mjs"
import { withDependencies } from "./packed-dependencies.mjs"

// Install only the data conversion entry's package. A React application can
// mask accidental imports of the renderer or a browser-only peer.
export async function checkProfileInstall(work, tarball, staticTarball, browser) {
  const cwd = join(work, "profile-only")
  await mkdir(cwd)
  await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "profile-only", private: true }))
  execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--omit=peer", "--package-lock=false", tarball], { cwd })
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict"
    import { fromV3Chart, prepareV3Bars } from "@semiotic/migrate/v3"
    assert.throws(() => import.meta.resolve("react"), { code: "ERR_MODULE_NOT_FOUND" })
    const plot = { width: 137, height: 100 }
    const rows = [{ id: "north", x: 1, y: 7 }, { id: "south", x: 2, y: 4 }]
    const line = fromV3Chart("LineChart", { data: rows }, { plot })
    assert.deepEqual(line.plot, plot)
    assert.deepEqual(line.rows.map(r => r.id), ["north", "south"])
    const bars = prepareV3Bars("BarChart", { data: rows, categoryAccessor: "id", valueAccessor: "y" },
      { plot, aggregate: "sum", trace: { revision: 0, unit: "USD", publishContributors: true } })
    assert.deepEqual(bars.trace.inputs.map(r => r.sourceId), ["north", "south"])
  `], { cwd, stdio: "inherit" })

  // Now add only the renderer. The public entry points must type-check,
  // resolve in this install and work in a browser without React.
  execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--omit=peer", "--package-lock=false", tarball, ...withDependencies([staticTarball])], { cwd })
  const imports = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict"
    import { pathToFileURL } from "node:url"
    assert.throws(() => import.meta.resolve("react"), { code: "ERR_MODULE_NOT_FOUND" })
    const root = pathToFileURL(process.cwd() + "/").href
    const entries = ["@semiotic-experiment/static-host", "@semiotic/migrate/v3"]
    console.log(JSON.stringify(Object.fromEntries(entries.map(name => {
      const url = import.meta.resolve(name)
      assert.ok(url.startsWith(root + "node_modules/"))
      return [name, "./" + url.slice(root.length)]
    }))))
  `], { cwd, encoding: "utf8" }))
  // The host imports the package it shares with the other hosts by name: one prefix for its folder.
  imports["@semiotic-experiment/host-core/"] = "./node_modules/@semiotic-experiment/host-core/dist/"
  await writeFile(join(cwd, "index.html"), `<!doctype html><title>Line migration</title>
    <script type="importmap">${JSON.stringify({ imports })}</script><main></main><aside></aside>`)
  await writeFile(join(cwd, "sales.mts"), `
    import { fromV3Chart } from "@semiotic/migrate/v3"
    import { mountChart, mountLine, createLineReplay } from "@semiotic-experiment/static-host"
    const request = fromV3Chart("LineChart", {
      data: [
        { key: "sale", day: new Date("2026-03-08T07:30:00Z"), usd: 42 },
        { key: "missing", day: new Date("2026-03-09T07:30:00Z"), usd: null },
        { key: "return", day: new Date("2026-03-10T07:30:00Z"), usd: -5 }
      ], xAccessor: "day", yAccessor: "usd", xLabel: "Time", yLabel: "USD",
      pointIdAccessor: "key", width: 490, height: 280
    })
    if (request.plot.width !== 380 || request.plot.height !== 170) throw Error("Released default margins changed")
    if (request.sort !== "x") throw Error("The initial data is chronological and should keep live time ordering")
    const date = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "numeric" })
    const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
    const fixed = mountChart(document.querySelector("aside")!, request)
    const live = mountLine(document.querySelector("main")!, { ...request, fitWidth: true }, { renderer: "svg", animation: false,
      tooltip: ({ cells }) => date.format(Number(cells[1])) + " · " + money.format(Number(cells[2])) })
    await fixed.ready
    const log = await createLineReplay(live, "sales:1")
    export const width = () => live.sizes.box[0]
    export async function correct() {
      live.select("sale")
      await log.apply({ stream: log.stream, offset: 1, op: "replace",
        rows: request.rows.map(row => row.id === "sale" ? { ...row, y: 38 } : row) })
      await log.apply({ stream: log.stream, offset: 2, op: "push",
        rows: [{ id: "late", x: new Date("2026-03-08T08:30:00Z"), y: 15 }] })
      const { scene } = await live.push([])
      return { selected: log.checkpoint().selected, order: scene.navigation,
        segments: scene.segments.map(segment => segment.map(point => point.id)) }
    }
    export async function restore() {
      await live.update({ ...request, fitWidth: undefined })
    }
    export function dispose() {
      live.dispose()
      fixed.dispose()
    }
  `)
  execFileSync(join(work, "react-application/node_modules/.bin/tsc"), ["--strict", "--target", "ES2022",
    "--module", "NodeNext", "sales.mts"], { cwd, stdio: "inherit" })
  const server = await serve(cwd)
  const page = await browser.newPage()
  try {
    await page.goto(server.url)
    await page.evaluate(async () => { window.sales = await import("./sales.mjs") })
    const live = page.locator("main")
    const rows = live.locator("tbody tr")
    assert.deepEqual(await rows.allTextContents(), await page.locator("aside tbody tr").allTextContents())
    assert.match(await rows.nth(1).innerText(), /Missing/)
    async function hover(id, expected) {
      const mark = live.locator('circle[data-source-id="' + id + '"]')
      await mark.hover()
      const tip = live.getByRole("tooltip")
      await tip.waitFor()
      assert.equal((await tip.textContent()).replace(/\s+/g, " "), expected)
      await assertBesideTooltip(mark, tip)
      await page.mouse.move(0, 0)
      await tip.waitFor({ state: "hidden" })
    }
    await hover("sale", "1:30 AM · $42.00")
    assert.deepEqual(await page.evaluate(() => window.sales.correct()), {
      // The live reading is an hour after the sale and before the missing day.
      selected: "sale", order: ["sale", "late", "return"], segments: [["sale", "late"], ["return"]]
    })
    await page.setViewportSize({ width: 330, height: 700 })
    await page.waitForFunction(() => window.sales.width() < 330)
    await hover("sale", "1:30 AM · $38.00")
    await hover("late", "3:30 AM · $15.00")
    await page.evaluate(() => window.sales.restore())
    assert.deepEqual(await rows.allTextContents(), await page.locator("aside tbody tr").allTextContents())
    await page.evaluate(() => window.sales.dispose())
    assert.equal(await page.locator("table").count(), 0)
  } finally { await page.close(); await server.close() }
}
