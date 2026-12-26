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
import { settledView } from "../packages/layout-feed/settled-view.mjs"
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

const names = ["UnitPileChart", "GaltonBoardChart", "EventDropChart", "ProcessFlowChart", "GauntletChart", "CollisionSwarmChart",
  "PacketFlowChart", "CrucibleChart", "ChainReactionChart", "FlowCircuitChart"]
const fixtures = JSON.parse(await readFile(here("fixtures/physics/review.json"), "utf8"))
  .map(({ source }) => source).filter(({ recipe }) => names.includes(recipe.chart))
assert.deepEqual([...new Set(fixtures.map(source => source.recipe.chart))].sort(), [...names].sort(), "every view has a reviewed recipe")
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
  recipe("ChainReactionChart", { data: [{ id: "last", lane: "L", done: false, dependsOn: ["mid", "root"] }, { id: "mid", lane: "M", done: true, dependsOn: ["root"] },
    { id: "root", lane: "L", done: true, dependsOn: [] }, { id: "far", lane: "M", done: false, dependsOn: ["last"] }] }),
  // A queue left out, one given as null and one measured at zero, with a pipe that skips a module and one that returns.
  recipe("FlowCircuitChart", { modules: [{ id: "In", queued: 3 }, { id: "Hold" }, { id: "Check", queued: null }, { id: "Idle", queued: 0 }, { id: "Out", queued: 900 }],
    pipes: [{ id: "skip", source: "In", target: "Check" }, { id: "back", source: "Out", target: "In" }, { id: "next", source: "Idle", target: "Out" },
      { id: "again", source: "Idle", target: "Out" }] })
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
  ProcessFlowChart({ semantics, rows, marks }) {
    assert.deepEqual(rows, semantics.map(({ id, stage, work }) => [id, stage, String(work)]))
    for (const { id, work } of semantics) assert.ok(Math.abs(marks[id].full / work - marks[semantics[0].id].full / semantics[0].work) < 1e-6)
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
  PacketFlowChart({ semantics, rows }) {
    assert.deepEqual(rows.slice(0, semantics.length).map(row => row.slice(0, 2)), semantics.map(({ source, target, throughput }) => [source + " → " + target, String(throughput)]))
  },
  CrucibleChart({ spec, semantics, rows }) {
    const flows = rows.filter(([label]) => label.includes(" → ")).map(([label, value]) => [...label.split(" · ")[1].split(" → "), Number(value)])
    assert.deepEqual(Object.fromEntries(flows.filter(([, to]) => to === "Remaining").map(([from,, amount]) => [from, amount])),
      Object.fromEntries(semantics.map(({ id, amount }) => [id, amount])))
    assert.equal(flows.filter(([, to]) => to === "Lost").reduce((sum, [,, amount]) => sum + amount, 0), semantics[0].totalLoss)
    assert.equal(total(spec.data, "amount"), total(semantics, "amount") + semantics[0].totalLoss)
  },
  ChainReactionChart({ semantics, rows, marks }) {
    const tasks = rows.slice(-semantics.length).map(([label]) => label)
    assert.deepEqual(new Set(tasks), new Set(semantics.map(({ id, lane, state }) => id + ", " + lane + ", " + state)))
    const links = rows.slice(0, -semantics.length).map(([label]) => label.split(" → ").map(end => end.split(",")[0]).join(">"))
    assert.deepEqual(links.sort(), semantics.flatMap(({ id, prerequisites }) => prerequisites.map(from => from + ">" + id)).sort())
    // A task stands to the right of everything it waits for, and level with its equals.
    for (const a of semantics) for (const b of semantics) {
      const ahead = marks["node:" + a.id].center - marks["node:" + b.id].center
      assert.equal(Math.abs(ahead) < 1 ? 0 : Math.sign(ahead), Math.sign(a.depth - b.depth), a.id + " against " + b.id)
    }
  },
  FlowCircuitChart({ spec, semantics, rows, marks }) {
    const worded = ({ id, queued }) => id + ", " + (queued === null ? "unmeasured" : "queue " + queued)
    assert.deepEqual(rows.slice(-semantics.length).map(([label]) => label), semantics.map(worded))
    const pipes = rows.slice(0, -semantics.length).map(([label]) => label.split(" · ").find(part => part.includes(" → ")).split(" → ").map(end => end.split(",")[0]).join(">"))
    assert.deepEqual(pipes.sort(), spec.pipes.map(({ source, target }) => source + ">" + target).sort())
    const disk = module => marks["node:" + module.id]
    semantics.forEach((module, i) => {
      // Modules stand in the order they were given.
      if (i) assert.ok(disk(module).center > disk(semantics[i - 1]).center + 1, module.id + " follows " + semantics[i - 1].id)
      // A larger queue is a larger disk, and a zero is still a disk.
      for (const other of semantics) if (module.queued !== null && other.queued !== null) {
        assert.equal(Math.sign(disk(module).full - disk(other).full), Math.sign(module.queued - other.queued), module.id + " against " + other.id)
      }
    })
  }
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
refused("ProcessFlowChart", { stages: ["A"], data: [{ id: "a", stage: "B", work: 1 }] }, /Unknown stage B/)
refused("CrucibleChart", { data: [{ id: "a", amount: 1 }, { id: "b", amount: 1 }], combines: [{ product: "c", sources: ["a", "b"], loss: 3 }] }, /exceeds its sources/)
refused("CrucibleChart", { data: [{ id: "Lost", amount: 1 }], combines: [] }, /Rename that ingredient/)
refused("CrucibleChart", { data: [{ id: "a", amount: 1 }, { id: "b", amount: 1 }], combines: [{ product: "c", sources: ["a", "b"], loss: 0 },
  { product: "d", sources: ["a", "c"], loss: 0 }] }, /consumed or unknown/)
const task = (id, ...dependsOn) => ({ id, lane: "L", done: false, dependsOn })
refused("ChainReactionChart", { data: [task("a", "b"), task("b", "a")] }, /Dependency cycle/)
refused("ChainReactionChart", { data: [task("a", "a")] }, /Dependency cycle at a/)
refused("ChainReactionChart", { data: [task("a", "z")] }, /Missing prerequisite z/)
// A chain of 4,096 tasks is followed without exhausting the stack.
settledView({ chart: "ChainReactionChart", spec: { data: Array.from({ length: 4096 }, (_, i) => task("t" + i, ...(i < 4095 ? ["t" + (i + 1)] : []))) } })
refused("ChainReactionChart", { data: Array.from({ length: 4097 }, (_, i) => task("t" + i)) }, /at most 4096/)
refused("FlowCircuitChart", { modules: [{ id: "a", queued: 1 }], pipes: [{ id: "p", source: "a", target: "z" }] }, /Pipe p names an unknown module z/)
refused("FlowCircuitChart", { modules: [{ id: "a", queued: -1 }], pipes: [] }, /whole number from 0 for queued/)
refused("FlowCircuitChart", { modules: [{ id: "a" }, { id: "a" }], pipes: [] }, /Duplicate id a in modules/)
refused("FlowCircuitChart", { modules: [{ id: "a" }], pipes: [{ id: "p", source: "a", target: "a" }, { id: "p", source: "a", target: "a" }] }, /Duplicate id p in pipes/)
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
      import { mountDot, mountNetwork, mountPlot, mountSankey, mountSwarm, settledView } from "${pkg}"
      declare const host: HTMLElement
      const pile = settledView({ chart: "UnitPileChart", spec: { unitValue: 2, data: [{ id: "a", category: "A", value: 5 }] } })
      const name: "mountPlot" = pile.mount
      await mountPlot(host, { ...pile.request, title: "Orders by team" })
      // Readings too close to stand apart are drawn on a line. The view says which mount it needs.
      const swarm = settledView({ chart: "CollisionSwarmChart", spec: { extent: [0, 1], data: [{ id: "a", x: 0.5, group: "A" }] } })
      if (swarm.mount === "mountSwarm") await mountSwarm(host, swarm.request)
      else await mountDot(host, swarm.request)
      await mountSankey(host, settledView({ chart: "CrucibleChart", spec: { data: [{ id: "a", amount: 5 }], combines: [] } }).request)
      await mountNetwork(host, settledView({ recipe: { chart: "ChainReactionChart", spec: { data: [{ id: "a", lane: "L", done: true, dependsOn: [] }] } } }).request)
      await mountNetwork(host, settledView({ chart: "FlowCircuitChart", spec: { modules: [{ id: "a", queued: null }, { id: "b" }], pipes: [{ id: "p", source: "a", target: "b" }] } }).request)
      // @ts-expect-error A queue is a number, or null when it was not measured.
      settledView({ chart: "FlowCircuitChart", spec: { modules: [{ id: "a", queued: "3" }], pipes: [] } })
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
      const view = feeds.settledView(source)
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
  // At half size the drawn pipe is narrower than one CSS pixel. A reader
  // can point just beside it without losing the node at either end.
  for (const renderer of ["canvas", "svg"]) {
    await page.evaluate(async ({ pkg, renderer }) => {
      window.chart.dispose()
      const feeds = await import(pkg)
      const main = document.querySelector("main")
      main.style.width = "300px"
      const view = feeds.settledView({ chart: "FlowCircuitChart", spec: {
        modules: [{ id: "In", queued: 0 }, { id: "Out", queued: 1 }],
        pipes: [{ id: "io", source: "In", target: "Out" }]
      } })
      window.chart = await feeds.mountNetwork(main, view.request, { renderer })
    }, { pkg, renderer })
    const graphic = page.locator('main [role="group"] > ' + renderer + ':not([data-furniture])').first()
    const { width, height } = await graphic.boundingBox()
    assert.equal(width, 300)
    await graphic.hover({ position: { x: width / 2, y: height / 2 + 1 } })
    assert.match(await tip.innerText(), /In, queue 0 → Out, queue 1/)
    await graphic.hover({ position: { x: width / 2, y: height / 2 + 4 } })
    await tip.waitFor({ state: "hidden" })
    await graphic.hover({ position: { x: width / 4, y: height / 2 } })
    assert.match(await tip.innerText(), /^In, queue 0 · /)
    assert.equal(await page.evaluate(() => window.chart.state().hovered?.id), "node:In")
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden" })
    hovered += 2
  }
  await page.locator("main").evaluate(main => main.style.removeProperty("width"))
  // Physics takes 1 to 64 bodies and eight columns. A still view has neither limit, and it can be empty.
  const many = await page.evaluate(async () => {
    const wide = await window.show({ chart: "UnitPileChart", spec: { unitValue: 1, data: Array.from({ length: 300 }, (_, i) => ({ id: "u" + i, category: "C" + i % 12, value: 1 })) } })
    const held = window.chart.semanticScene().table.totalRows
    const status = []
    for (const [chart, spec] of [["UnitPileChart", { unitValue: 1, data: [] }], ["GaltonBoardChart", { extent: [0, 1], bins: 3, data: [] }],
      ["EventDropChart", { width: 5, data: [] }], ["ProcessFlowChart", { stages: ["A"], data: [] }], ["GauntletChart", { remove: [], data: [] }],
      ["CollisionSwarmChart", { extent: [0, 1], data: [] }], ["PacketFlowChart", { nodes: [], links: [] }], ["CrucibleChart", { data: [], combines: [] }],
      ["ChainReactionChart", { data: [] }], ["FlowCircuitChart", { modules: [], pipes: [] }]]) {
      await window.show({ chart, spec })
      status.push([chart, window.chart.semanticScene().evidence.status])
    }
    // Stages with nothing in them yet still name their columns.
    const bare = await window.show({ chart: "ProcessFlowChart", spec: { stages: ["A", "B"], data: [] } })
    // A crowd opens as a taller swarm, and one too dense to pack opens as dots on a line. Every reading is in both.
    const crowd = (n, spread) => ({ chart: "CollisionSwarmChart", spec: { extent: [0, 1],
      data: Array.from({ length: n }, (_, i) => ({ id: "r" + i, group: "G" + i % 2, x: .5 + spread * (i / n - .5) })) } })
    const crowds = []
    for (const source of [crowd(120, .05), crowd(3000, 0)]) {
      const shown = await window.show(source)
      crowds.push([shown.kind, window.chart.semanticScene().table.totalRows, window.chart.semanticScene().evidence.status])
    }
    const idle = await window.show({ chart: "ProcessFlowChart", spec: { stages: ["A", "B"], data: [{ id: "wait", stage: "A", work: 0 }] } })
    const later = window.show({ chart: "ProcessFlowChart", spec: { stages: ["A", "B"], data: [{ id: "one", stage: "A", work: 2 }] } })
    await later
    const kept = JSON.stringify(window.chart.semanticScene())
    let outgrown
    try { window.chart.push([{ id: "two", label: "two", stage: "A", amount: 1 }]) } catch (error) { outgrown = error.message }
    const same = JSON.stringify(window.chart.semanticScene()) === kept
    // A circuit of twelve modules is four more than the physics board has columns for.
    const long = await window.show({ chart: "FlowCircuitChart", spec: { modules: Array.from({ length: 12 }, (_, i) => ({ id: "m" + i, queued: i })),
      pipes: Array.from({ length: 11 }, (_, i) => ({ id: "p" + i, source: "m" + i, target: "m" + (i + 1) })) } })
    const apart = Object.entries(long.marks).filter(([id]) => id.startsWith("node:")).map(([, mark]) => mark.center).sort((a, b) => a - b)
    window.chart.dispose()
    return { wide: [held, wide.ticks.x.length], status, bare: bare.ticks.x, crowds, idle: [idle.rows, idle.ticks.x], outgrown, same,
      long: [apart.length, Math.min(...apart.slice(1).map((x, i) => x - apart[i])) > 40] }
  })
  assert.deepEqual(many.wide, [300, 12])
  assert.deepEqual(many.status, many.status.map(([chart]) => [chart, "empty"]))
  assert.deepEqual(many.idle, [[["wait", "A", "0"]], ["A", "B"]])
  assert.deepEqual(many.bare, ["A", "B"])
  assert.deepEqual(many.crowds.map(([kind, rows]) => [kind, rows]), [["swarm", 120], ["dot", 3000]])
  assert.ok(many.crowds.every(([, , status]) => status !== "empty" && status !== "error"), JSON.stringify(many.crowds))
  assert.match(many.outgrown, /outgrew this view/)
  assert.equal(many.same, true)
  assert.deepEqual(many.long, [12, true])
  console.log(browserEngine + " matched " + cases.length + " recipes on " + names.length + " settled views to their Rust projections and read " + hovered + " marks by pointer.")
}, pkg)
