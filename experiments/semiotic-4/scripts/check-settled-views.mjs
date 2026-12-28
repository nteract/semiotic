// Each settled view has to say what the Rust projection of the same physics
// recipe says. The two are computed apart: Rust compiles the recipe to bodies,
// and the view builds an ordinary chart. This compares what a reader gets.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createPhysicsChart } from "../packages/layout-feed/index.mjs"
import { crucibleView, galtonView } from "../packages/layout-feed/physics-replay.mjs"
import { settledView, dropView } from "../packages/layout-feed/settled-view.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const here = path => resolve(fileURLToPath(new URL("..", import.meta.url)), path)
const pkg = "@semiotic-experiment/chart-feeds"
const module = await WebAssembly.compile(await readFile(here("packages/layout-feed/dist/physics-feed.wasm")))
const recipe = (chart, spec) => ({ version: 1, priority: "separation", budget: 2000, recipe: { chart, spec } })
async function projected(source) {
  const owner = await createPhysicsChart(source, { source: module })
  try { return owner.snapshot().projection.semantics } finally { owner.dispose?.() }
}

const names = ["UnitPileChart", "GaltonBoardChart", "EventDropChart", "CollisionSwarmChart", "CrucibleChart", "GauntletChart"]
const fixtures = JSON.parse(await readFile(here("fixtures/physics/review.json"), "utf8"))
  .map(({ source }) => source).filter(({ recipe }) => names.includes(recipe.chart))
assert.deepEqual([...new Set(fixtures.map(source => source.recipe.chart))].sort(), [...names].sort(), "every view has a reviewed recipe")
const batch = fixtures.find(row => row.recipe.chart === "CrucibleChart").recipe
const vessel = crucibleView(batch)
const { sources, loss } = batch.spec.combines[0]
const charge = batch.spec.data.reduce((n, row) => n + (sources.includes(row.id) ? row.amount : 0), 0)
const units = vessel.frame(0)
for (const phase of [0, .5, 1, 1.4, 2, 2.6, 3, 3.75, 4]) {
  const frame = vessel.frame(phase)
  assert.deepEqual(frame.map(r => r.id), units.map(r => r.id))
  assert.ok(frame.every(r => r.amount === 1 && r.cx > 0 && r.cx < 600 && r.cy > 0 && r.cy < 330))
  assert.deepEqual(frame.filter(r => r.state === "Unchanged"), units.filter(r => r.state === "Unchanged"))
}
assert.equal(vessel.frame(4).filter(r => r.state === "Product").length, charge - loss)
assert.equal(vessel.frame(4).filter(r => r.state === "Lost").length, loss)
assert.notDeepEqual(vessel.frame(1), vessel.frame(1.5))
assert.notDeepEqual(vessel.frame(1), vessel.frame(2))
assert.ok(vessel.frame(4).every(r => !("source" in r)))
const full = crucibleView({ spec: { data: [{ id: "a", amount: 32 }, { id: "b", amount: 32 }],
  combines: [{ product: "alloy", sources: ["a", "b"], loss: 0 }] } })
assert.ok(full.frame(4).every(({ cx, cy }) => cx > 448 && cx < 592 && cy > 89 && cy < 159))
assert.deepEqual(vessel.frame(4), vessel.request.data)
const turns = { bins: 3, pegRows: 2, balls: [
  { id: "a", bin: 1, turns: [false, true] }, { id: "b", bin: 1, turns: [true, false] }
] }
const board = galtonView(turns)
assert.ok(board.frame(1/3)[0].cx < board.frame(1 + 1/3)[1].cx)
assert.equal(board.frame(2)[0].cx, board.frame(2)[1].cx)
assert.ok(board.frame(2)[0].cy > board.frame(2)[1].cy)
assert.throws(() => galtonView({ ...turns, balls: [{ ...turns.balls[0], bin: 0 }] }), /Inconsistent/)
const parcels = settledView({ chart: "UnitPileChart", spec: { unitValue: 4, data: [{ id: "a", category: "A", value: 5 }] } })
assert.equal(parcels.frame(.72)[0].fall, 1)
assert.ok(parcels.frame(.86)[0].fall < 1)
assert.deepEqual(parcels.frame(2).map(r => r.amount), [4, 1])

// Boundaries where two implementations are most likely to part.
const edges = [
  recipe("UnitPileChart", { unitValue: 3, data: [{ id: "even", category: "A", value: 9 }, { id: "over", category: "B", value: 10 },
    { id: "one", category: "A", value: 1 }, { id: "none", category: "C", value: 0 }] }),
  // Readings on every bin edge, and an extent its bins do not divide evenly.
  recipe("GaltonBoardChart", { extent: [-10, 10], bins: 5, data: [-10, -6, -2, -1, 2, 6, 10].map((value, i) => ({ id: "v" + i, value })) }),
  recipe("GaltonBoardChart", { extent: [0, 10], bins: 7, data: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(value => ({ id: "n" + value, value })) }),
  // A watermark exactly at a window's end closes it. One before does not.
  recipe("EventDropChart", { width: 10, data: [{ id: "shut", time: 9, watermarkAtArrival: 10 }, { id: "open", time: 9, watermarkAtArrival: 9 },
    { id: "edge", time: 10, watermarkAtArrival: 19 }, { id: "gone", time: 10, watermarkAtArrival: 20 }] }),
  recipe("GauntletChart", { remove: ["a", "a", "c", "z"], data: [{ id: "P", negatives: ["a", "b", "a", "a"] }, { id: "Q", negatives: ["c", "c"] },
    { id: "R", negatives: [] }, { id: "S", negatives: Array(10).fill("b") }] }),
  recipe("CrucibleChart", { data: [{ id: "a", amount: 5 }, { id: "b", amount: 7 }, { id: "c", amount: 2 }],
    combines: [{ product: "ab", sources: ["a", "b"], loss: 2 }, { product: "abc", sources: ["ab", "c"], loss: 3 }] }),
]
const cases = []
for (const source of [...fixtures, ...edges]) cases.push({ source, semantics: await projected(source) })

const total = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0)
const by = (rows, key) => Object.fromEntries(rows.map(row => [row[key], row]))
/** What each chart says once drawn: `rows` are the visible table's words, `marks` its drawn boxes. */
const compare = {
  UnitPileChart({ spec, semantics, rows, marks }) {
    assert.deepEqual(rows, semantics.map(unit => [unit.sourceId, unit.category, String(unit.amount)]))
    // The same amount is the same height in every column.
    for (const unit of semantics) assert.ok(Math.abs(marks[unit.id].full / unit.amount - marks[semantics[0].id].full / semantics[0].amount) < 1e-6)
    assert.equal(total(semantics, "amount"), total(spec.data, "value"))
  },
  GaltonBoardChart({ spec, semantics, rows, marks, plot }) {
    assert.deepEqual(rows.map(([id, value]) => [id, Number(value)]), semantics.map(({ id, value }) => [id, value]))
    const slot = plot.width / spec.bins
    for (const { id, bin } of semantics) assert.equal(Math.floor((marks[id].x - plot.x) / slot), bin, id + " is in bin " + bin)
  },
  EventDropChart({ spec, semantics, rows, marks, plot }) {
    const said = by(rows.map(([label, time]) => ({ id: label.replace(", late", ""), late: label.endsWith(", late"), time: Number(time) })), "id")
    const first = Math.min(...semantics.map(event => event.window)), count = Math.max(...semantics.map(event => event.window)) - first + 1
    for (const { id, late, time, window } of semantics) {
      assert.deepEqual(said[id], { id, late, time })
      assert.equal(Math.floor((marks[id].x - plot.x) / (plot.width / count)) + first, window, id + " is in window " + window)
    }
    assert.equal(rows.length, spec.data.length)
  },
  GauntletChart({ spec, semantics, rows, ticks }) {
    assert.deepEqual(ticks.x, semantics.map(({ id, viability }) => id + " (" + viability + ")"))
    for (const { id, viability, remaining } of semantics) {
      const own = rows.filter(([, column]) => column === id + " (" + viability + ")").map(([label]) => label)
      assert.deepEqual(own.filter(label => label.endsWith(", remains")).map(label => label.replace(", remains", "")), remaining, id)
      assert.equal(own.length, spec.data.find(project => project.id === id).negatives.length, id + " keeps what was removed in view")
    }
  },
  CollisionSwarmChart({ semantics, rows }) {
    assert.deepEqual(rows.map(([label, x]) => [label, Number(x)]).sort(), semantics.map(({ group, id, x }) => [group + " · sample " + id, x]).sort())
  },
  CrucibleChart({ spec, semantics, rows }) {
    const flows = rows.filter(([label]) => label.includes(" → ")).map(([label, value]) => [...label.split(" · ")[1].split(" → "), Number(value)])
    assert.deepEqual(Object.fromEntries(flows.filter(([, to]) => to === "Remaining").map(([from,, amount]) => [from, amount])),
      Object.fromEntries(semantics.map(({ id, amount }) => [id, amount])))
    assert.equal(flows.filter(([, to]) => to === "Lost").reduce((sum, [,, amount]) => sum + amount, 0), semantics[0].totalLoss)
    assert.equal(total(spec.data, "amount"), total(semantics, "amount") + semantics[0].totalLoss)
  },

}

// What a recipe gets wrong is said before anything is mounted.
const refused = (chart, spec, reason) => assert.throws(() => settledView({ chart, spec }), reason)
const row = { id: "a", category: "A", value: 1 }
refused("PhysicsCustomChart", {}, /No settled view for PhysicsCustomChart/)
refused("toString", {}, /No settled view/)
assert.throws(() => settledView(), /No settled view/)
refused("UnitPileChart", undefined, /Expected a spec/)
refused("UnitPileChart", { unitValue: 0, data: [row] }, /unitValue/)
refused("UnitPileChart", { unitValue: 1, data: [row, row] }, /Duplicate id a/)
refused("UnitPileChart", { unitValue: 1, data: [{ ...row, value: 1e9 }] }, /Raise the amount one unit stands for/)
refused("GaltonBoardChart", { extent: [0, 1], bins: 2, data: [{ id: "out", value: 1.1 }] }, /outside the extent/)
refused("GaltonBoardChart", { extent: [1, 1], bins: 2, data: [] }, /increasing extent/)
refused("CrucibleChart", { data: [{ id: "a", amount: 1 }, { id: "b", amount: 1 }], combines: [{ product: "c", sources: ["a", "b"], loss: 3 }] }, /exceeds its sources/)
refused("CrucibleChart", { data: [{ id: "Lost", amount: 1 }], combines: [] }, /Rename that ingredient/)
refused("CrucibleChart", { data: [{ id: "a", amount: 1 }, { id: "b", amount: 1 }], combines: [{ product: "c", sources: ["a", "b"], loss: 0 },
  { product: "d", sources: ["a", "c"], loss: 0 }] }, /consumed or unknown/)
const drops = { columns: ["Low", "High"], data: [{ id: "first", column: "Low", amount: 0 }, { id: "second", column: "High" }] }
for (const options of [
  { columns: ["Low", "Low"] }, { columns: ["High"] }, { columns: ["Low", " "] },
  { data: [drops.data[0], drops.data[0]] }, { data: [{ id: "x", column: "High", amount: -1 }] },
  { data: Array.from({ length: 4097 }, (_, i) => ({ id: String(i), column: "High" })) }
]) assert.throws(() => dropView({ ...drops, ...options }), RangeError)
const drop = dropView(drops)
assert.deepEqual(drop.frame(0), [])
assert.equal(drop.frame(1.5)[1].fall, .25)
assert.deepEqual(drop.frame(2), drop.request.data)
drop.frame(1)[0].amount = 9
assert.equal(drop.frame(1)[0].amount, 0)
const events = settledView({ chart: "EventDropChart", spec: { width: 10, data: [
  { id: "first", time: 8, watermarkAtArrival: 10 }, { id: "second", time: 10, watermarkAtArrival: 12 }
] } })
assert.deepEqual(events.frame(2).map(row => [row.id, row.late]), [["first", true], ["second", false]])
assert.deepEqual(events.request.axes.x.ticks, [0, 10, 20])
for (const count of [-1, 3, NaN, Infinity]) assert.throws(() => drop.frame(count), /count/)
for (const { source } of JSON.parse(await readFile(here("fixtures/physics/review.json"), "utf8"))) {
  if (!names.includes(source.recipe.chart)) assert.throws(() => settledView(source), /No settled view/)
}
const authored = { unitValue: 1, data: [{ ...row }] }, before = JSON.stringify(authored)
settledView({ chart: "UnitPileChart", spec: authored }).request.data[0].amount = 9
assert.equal(JSON.stringify(authored), before, "a view keeps its own copy")

// A balance too large for its Sankey is refused by the view, in the view's words.
const ingredients = n => Array.from({ length: n }, (_, i) => ({ id: "i" + i, amount: 1 }))
assert.throws(() => settledView({ chart: "CrucibleChart", spec: { data: ingredients(128), combines: [] } }), /a Crucible view draws at most 128 ingredients/)
assert.throws(() => settledView({ chart: "CrucibleChart", spec: { data: ingredients(300).slice(0, 127), combines: [{ product: "all", sources: ["i0", "i1"], loss: 1 }] } }),
  /a Crucible view draws at most 128 ingredients/)
assert.throws(() => settledView({ chart: "CrucibleChart", spec: { data: [{ id: "a", amount: 1000001 }], combines: [] } }), /an amount of 1000000 in one flow/)
assert.equal(settledView({ chart: "CrucibleChart", spec: { data: ingredients(127), combines: [] } }).request.nodes.length, 128)
// Readings that crowd one place get a taller band, then smaller disks, then a line of their own.
const crowd = (n, spread) => ({ chart: "CollisionSwarmChart", spec: { extent: [0, 1],
  data: Array.from({ length: n }, (_, i) => ({ id: "r" + i, group: "G" + i % 2, x: .5 + spread * (i / n - .5) })) } })
const roomy = settledView(crowd(40, .9)), tight = settledView(crowd(120, .05)), packed = settledView(crowd(3000, 0))
assert.deepEqual([roomy.mount, roomy.request.plot.height, roomy.request.data.radius], ["mountSwarm", 160, 3])
assert.ok(tight.mount === "mountSwarm" && tight.request.plot.height > 160 && tight.request.plot.height <= 1600, JSON.stringify(tight.request.plot))
assert.deepEqual([packed.mount, packed.kind, packed.request.plot], ["mountDot", "dot", { width: 600, height: 160 }])

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountDot, dropView, mountPlot, mountSankey, mountSwarm, settledView } from "${pkg}"
      declare const host: HTMLElement
      const pile = settledView({ chart: "UnitPileChart", spec: { unitValue: 2, data: [{ id: "a", category: "A", value: 5 }] } })
      const name: "mountPlot" = pile.mount
      await mountPlot(host, { ...pile.request, title: "Orders by team" })
      // Readings too close to stand apart are drawn on a line. The view says which mount it needs.
      const swarm = settledView({ chart: "CollisionSwarmChart", spec: { extent: [0, 1], data: [{ id: "a", x: 0.5, group: "A" }] } })
      if (swarm.mount === "mountSwarm") await mountSwarm(host, swarm.request)
      else await mountDot(host, swarm.request)
      await mountSankey(host, settledView({ chart: "CrucibleChart", spec: { data: [{ id: "a", amount: 5 }], combines: [] } }).request)
      const custom = dropView({ columns: ["A", "B"], data: [{ id: "lot", column: "B" }] })
      const chart = await mountPlot(host, custom.request)
      chart.reset(custom.frame(.5))
      // @ts-expect-error A custom unit needs a column.
      dropView({ columns: ["A"], data: [{ id: "lot" }] })
      // @ts-expect-error An authored board has no one still reading.
      settledView({ chart: "PhysicsCustomChart", spec: {} })
      // @ts-expect-error A pile needs the amount of one unit.
      settledView({ chart: "UnitPileChart", spec: { data: [] } })
      void name
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.evaluate(async pkg => {
    const feeds = await import(pkg), main = document.querySelector("main")
    window.show = async (source, options) => {
      window.chart?.dispose()
      const view = source.columns ? feeds.dropView(source) : feeds.settledView(source)
      const chart = window.chart = await feeds[view.mount](main, { ...view.request, ...options })
      main.querySelector("details").open = true
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      const rows = Array.from(main.querySelectorAll("tbody tr"), tr => Array.from(tr.cells, cell => cell.innerText))
      const table = chart.semanticScene().table, canvas = main.querySelector("canvas").getBoundingClientRect()
      const marks = Object.fromEntries(table.rows.filter(row => row.shape).map(({ id, shape: { x, y, width = 0, height = 0 } }) =>
        [id, { x: x + width / 2, center: x + width / 2, y: y + height / 2, full: height + (height > 4 ? 1 : 0) }]))
      const axis = name => Array.from(main.querySelectorAll('text[data-axis="' + name + '"]'), text => text.textContent)
      const box = chart.layoutSnapshot?.().plot
      return { kind: view.kind, rows, marks, box, head: Array.from(main.querySelectorAll("thead th"), th => th.innerText), ticks: { x: axis("x"), y: axis("y") },
        aspect: canvas.width / chart.sizes.box[0], legend: Array.from(main.querySelectorAll('[data-layer="legend"] text'), text => text.textContent) }
    }
  }, pkg)
  // Exercise the code readers copy, including the custom board's measured
  // x axis and the separate placement of two instruments at the same minute.
  const guide = await readFile(here("contracts/physics-frame.md"), "utf8")
  for (const [heading, count] of [["Custom drops", 3], ["Constrained placement", 2]]) {
    const snippet = guide.split("## " + heading + "\n")[1].split("```js\n")[1].split("```")[0]
    const result = await page.evaluate(async source => {
      window.chart?.dispose()
      const url = URL.createObjectURL(new Blob(["const element = document.querySelector('main')\n", source,
        "\nexport default chart"], { type: "text/javascript" }))
      try {
        window.chart = (await import(url)).default
        return window.chart.semanticScene().table.rows
      } finally { URL.revokeObjectURL(url) }
    }, snippet)
    assert.equal(result.length, count)
    if (heading === "Constrained placement") {
      assert.equal(result[0].shape.x, result[1].shape.x)
      assert.notEqual(result[0].shape.y, result[1].shape.y)
      assert.deepEqual(result.map(row => row.cells), [[12, "Arrival"], [12, "Arrival"]])
    }
  }
  const tip = page.locator("main").getByRole("tooltip")
  let hovered = 0
  for (const { source, semantics } of cases) {
    const { chart, spec } = source.recipe
    const drawn = await page.evaluate(source => window.show(source), source)
    try {
      compare[chart]({ spec, semantics, ...drawn, plot: { x: 4, width: (await page.evaluate(() => window.chart.sizes.box[0])) - 8 } })
    } catch (error) {
      error.message = chart + ": " + error.message + "\n" + JSON.stringify({ semantics, drawn })
      throw error
    }
    if (!fixtures.includes(source)) continue
    // Point at each drawn unit, stop and flow. What it says is a row of the table.
    const words = drawn.rows.map(row => row.join(" "))
    for (const [id, mark] of Object.entries(drawn.marks)) {
      // The middle of a slanted link's box is on the link only for a straight one, so its ends are read below.
      if (id.startsWith("link:")) continue
      const at = await page.evaluate(({ x, y }) => {
        const canvas = document.querySelector("main canvas").getBoundingClientRect(), [width, height] = window.chart.sizes.box
        return [canvas.left + x * canvas.width / width, canvas.top + y * canvas.height / height]
      }, mark)
      await page.mouse.move(...at)
      await tip.waitFor()
      const said = await tip.innerText(), name = said.split(" · ")[0]
      assert.ok(words.some(row => row.startsWith(name)), chart + " says " + said + " for " + id)
      assert.equal(await page.evaluate(() => window.chart.state().hovered?.id), id, chart + " hovers " + id)
      hovered++
    }
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden" })
    if (source === fixtures.find(other => other.recipe.chart === chart)) await auditMountedChart(page, "main")
  }
  for (const renderer of ["canvas", "svg"]) {
    const frames = await page.evaluate(async ({ pkg, renderer }) => {
      const { dropView, mountPlot } = await import(pkg)
      window.chart.dispose()
      const view = dropView({ columns: ["East", "West"], data: [
        { id: "x", column: "West" }, { id: "y", column: "East" }, { id: "z", column: "East" }
      ] })
      const chart = window.chart = await mountPlot(document.querySelector("main"), view.request, { renderer })
      return [0, .25, .5, 1, 2, 3, 1].map(step => {
        chart.reset(view.frame(step))
        return chart.semanticScene().table.rows.map(({ id, shape }) => [id, shape.x, shape.y])
      })
    }, { pkg, renderer })
    assert.deepEqual(frames.map(f => f.length), [0, 1, 1, 1, 2, 3, 1])
    assert.equal(frames[1][0][1], frames[3][0][1])
    assert.ok(frames[1][0][2] < frames[2][0][2] && frames[2][0][2] < frames[3][0][2])
    assert.deepEqual(frames[3], frames[6])
    assert.deepEqual(frames[4], frames[5].slice(0, 2))
  }
  // Physics takes 1 to 64 bodies and eight columns. A still view has neither limit, and it can be empty.
  const many = await page.evaluate(async () => {
    const wide = await window.show({ chart: "UnitPileChart", spec: { unitValue: 1, data: Array.from({ length: 300 }, (_, i) => ({ id: "u" + i, category: "C" + i % 12, value: 1 })) } })
    const held = window.chart.semanticScene().table.totalRows
    const status = []
    for (const [chart, spec] of [["UnitPileChart", { unitValue: 1, data: [] }], ["GaltonBoardChart", { extent: [0, 1], bins: 3, data: [] }],
      ["EventDropChart", { width: 5, data: [] }], ["GauntletChart", { data: [], remove: [] }], ["CollisionSwarmChart", { extent: [0, 1], data: [] }],
      ["CrucibleChart", { data: [], combines: [] }]]) {
      await window.show({ chart, spec })
      status.push([chart, window.chart.semanticScene().evidence.status])
    }
    const bare = await window.show({ columns: ["A", "B"], data: [] })
    // A crowd opens as a taller swarm, and one too dense to pack opens as dots on a line. Every reading is in both.
    const crowd = (n, spread) => ({ chart: "CollisionSwarmChart", spec: { extent: [0, 1],
      data: Array.from({ length: n }, (_, i) => ({ id: "r" + i, group: "G" + i % 2, x: .5 + spread * (i / n - .5) })) } })
    const crowds = []
    for (const source of [crowd(120, .05), crowd(3000, 0)]) {
      const shown = await window.show(source)
      crowds.push([shown.kind, window.chart.semanticScene().table.totalRows, window.chart.semanticScene().evidence.status])
    }
    const idle = await window.show({ columns: ["A", "B"], data: [{ id: "wait", column: "A", amount: 0 }] })
    const later = window.show({ columns: ["A", "B"], data: [{ id: "one", column: "A", amount: 2 }] })
    await later
    const kept = JSON.stringify(window.chart.semanticScene())
    let outgrown
    try { window.chart.push([{ id: "two", label: "two", column: "A", amount: 1 }]) } catch (error) { outgrown = error.message }
    const same = JSON.stringify(window.chart.semanticScene()) === kept
    window.chart.dispose()
    return { wide: [held, wide.ticks.x.length], status, bare: bare.ticks.x, crowds, idle: [idle.rows, idle.ticks.x], outgrown, same }
  })
  assert.deepEqual(many.wide, [300, 12])
  assert.deepEqual(many.status, many.status.map(([chart]) => [chart, "empty"]))
  assert.deepEqual(many.idle, [[["wait", "A", "0"]], ["A", "B"]])
  assert.deepEqual(many.bare, ["A", "B"])
  assert.deepEqual(many.crowds.map(([kind, rows]) => [kind, rows]), [["swarm", 120], ["dot", 3000]])
  assert.ok(many.crowds.every(([, , status]) => status !== "empty" && status !== "error"), JSON.stringify(many.crowds))
  assert.match(many.outgrown, /outgrew this view/)
  assert.equal(many.same, true)
  console.log(browserEngine + " matched " + cases.length + " recipes on " + names.length + " settled views to their Rust projections and read " + hovered + " marks by pointer.")
}, pkg)
