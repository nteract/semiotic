// A process chart places each transfer between the times its data states. The
// check reads those times back from the pixels, not only from the table.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const nodes = [
  { id: "orders", label: "Orders", group: "Front" }, { id: "pick", label: "Picking", group: "Warehouse" },
  { id: "pack", label: "Packing", group: "Warehouse" }, { id: "returns", label: "Returns", group: "Front" }
]
const edges = [
  { id: "late", source: "pick", target: "pack", value: 20, startTime: 1006, endTime: 1010 },
  { id: "first", source: "orders", target: "pick", value: 40, startTime: 1000, endTime: 1004 },
  { id: "tiny", source: "orders", target: "pack", value: 1, startTime: 1002, endTime: 1009 }
]
const more = { edges: [{ id: "back", source: "pack", target: "returns", value: 10, startTime: 1010, endTime: 1020 }] }

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountProcess } from "${pkg}"
      declare const host: HTMLElement
      const chart = await mountProcess(host, { nodes: ${JSON.stringify(nodes)}, edges: ${JSON.stringify(edges)}, legend: { interaction: "highlight" } },
        { format: { x: time => new Date(time * 1000).toISOString() } })
      chart.push(${JSON.stringify(more)})
      // @ts-expect-error A transfer needs both of its times.
      chart.push({ edges: [{ id: "x", source: "pick", target: "pack", value: 1, startTime: 3 }] })
      chart.dispose()
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  const first = await page.evaluate(async ({ nodes, edges, pkg }) => {
    const { mountProcess } = await import(pkg)
    const main = document.querySelector("main"), refused = []
    for (const request of [{ orientation: "vertical" }, { animation: true }, { legend: { interaction: "filter" } }]) {
      try { await mountProcess(main, { nodes, edges, ...request }) } catch (error) { refused.push(error.message) }
    }
    for (const edge of [{ ...edges[0], endTime: 1006 }, { ...edges[0], startTime: undefined }]) {
      try { await mountProcess(main, { nodes, edges: [edge] }) } catch (error) { refused.push(error.message) }
    }
    const left = main.querySelector("canvas") !== null
    const aside = document.querySelector("aside")
    const empty = await mountProcess(aside, {})
    const nothing = [empty.semanticScene().evidence.status, aside.querySelector("p").textContent]
    // Lanes can arrive before the first transfer. None of them claims a time.
    empty.push(nodes)
    const waiting = [empty.semanticScene().table.rows.map(row => [...row.cells, row.shape, row.missing.join()]),
      aside.querySelectorAll('text[data-axis="x"]').length, aside.querySelector("p").textContent]
    empty.push({ edges })
    const filled = empty.semanticScene().table
    empty.dispose()
    const chart = window.chart = await mountProcess(main, { nodes, edges, title: "Orders on the floor",
      axes: { x: { label: "Minute", ticks: [1000, 1005, 1010] } } }, { format: { x: time => "minute " + (time - 1000), value: n => n + " crates" } })
    const page = chart.semanticScene()
    return { refused, left, nothing, waiting, same: JSON.stringify(filled) === JSON.stringify(page.table), rows: page.table.rows.map(row => [row.id, ...row.cells]),
      relationships: page.table.rows.find(row => row.id === "node:pick").details.relationships.links.map(link => [link.id, link.startTime, link.endTime]),
      evidence: [page.evidence.component, page.evidence.scope, page.evidence.omittedRowCount],
      members: Object.fromEntries(chart.contributorFrame().marks.map(mark => [mark.id, mark.members])),
      ticks: [...main.querySelectorAll('text[data-axis="x"]')].map(node => node.textContent),
      lanes: [...main.querySelectorAll('text[data-axis="y"]')].map(node => node.textContent),
      legend: [...main.querySelectorAll('[data-layer="legend"] text')].map(node => node.textContent),
      summary: [...main.querySelectorAll("p")].at(-1).textContent }
  }, { nodes, edges, pkg })
  assert.deepEqual(first.refused.slice(0, 3), ["Unknown process option orientation", "This mount supports immediate updates only", "This chart's legend highlights and does not filter"])
  assert.match(first.refused[3], /startTime < endTime/)
  assert.equal(first.refused.length, 5)
  assert.equal(first.left, false, "a refused request paints nothing")
  assert.deepEqual(first.nothing, ["empty", "0 lanes, 0 transfers"])
  assert.deepEqual(first.waiting[0].map(row => row.slice(1)), Array(4).fill([0, null, null, null, "start,end"]))
  assert.deepEqual(first.waiting.slice(1), [0, "4 lanes, 0 transfers"])
  assert.equal(first.same, true, "transfers pushed later draw the chart they would have opened with")
  // Transfers are read in the order they start, whatever order they arrived in.
  assert.deepEqual(first.rows.slice(0, 3), [["link:first", "first · orders → pick", 40, 1000, 1004],
    ["link:tiny", "tiny · orders → pack", 1, 1002, 1009], ["link:late", "late · pick → pack", 20, 1006, 1010]])
  assert.deepEqual(Object.fromEntries(first.rows.slice(3).map(row => [row[0], row.slice(1)])), {
    "node:orders": ["Orders", 41, 1000, 1009], "node:pick": ["Picking", 40, 1000, 1010],
    "node:pack": ["Packing", 21, 1002, 1010], "node:returns": ["Returns", 0, null, null] })
  assert.deepEqual(first.relationships.sort(), [["first", 1000, 1004], ["late", 1006, 1010]])
  assert.deepEqual(first.evidence, ["process", "timed transfers", 1])
  assert.deepEqual(first.members["link:tiny"], ["tiny"])
  assert.deepEqual(first.members["node:orders"].sort(), ["first", "tiny"])
  assert.deepEqual(first.members["node:returns"], [])
  assert.deepEqual(first.ticks, ["minute 0", "minute 5", "minute 10"])
  assert.equal(new Set(first.lanes).size, 4)
  assert.deepEqual(new Set(first.lanes), new Set(["Orders", "Picking", "Packing", "Returns"]))
  assert.deepEqual(new Set(first.legend), new Set(["Front", "Warehouse"]))
  assert.equal(first.summary, "4 lanes, 3 transfers, minute 0 to minute 10")

  // The leftmost and rightmost ink of each lane is where the axis puts its first and last time.
  const measured = await page.evaluate(() => {
    const canvas = document.querySelector("main canvas"), at = canvas.getBoundingClientRect()
    const box = window.chart.snapshot(), context = canvas.getContext("2d"), k = canvas.width / at.width
    const ticks = [...document.querySelectorAll('main text[data-axis="x"]')]
    const spans = {}
    for (const row of window.chart.semanticScene().table.rows) {
      if (!row.id.startsWith("node:") || !row.shape) continue
      // The row at a band's edge has its own ink and no transfer behind it.
      const y = Math.round((row.shape.y + row.shape.height / 2) * canvas.height / window.chart.sizes.box[1])
      const { data } = context.getImageData(0, y, canvas.width, 1)
      let low = -1, high = -1
      for (let x = 0; x < canvas.width; x++) if (data[x * 4 + 3] > 250) { if (low < 0) low = x; high = x + 1 }
      spans[row.id] = [low / k, high / k]
    }
    return { spans, width: at.width, ticks: ticks.length, kind: box.kind }
  })
  assert.equal(measured.kind, "process")
  const x = time => 4 + (time - 1000) / 10 * (measured.width - 8)
  for (const [id, start, end] of [["node:orders", 1000, 1009], ["node:pick", 1000, 1010], ["node:pack", 1002, 1010]]) {
    const [low, high] = measured.spans[id]
    assert.ok(Math.abs(low - x(start)) <= 1 && Math.abs(high - x(end)) <= 1, id + " is drawn from " + low + " to " + high + ", not " + x(start) + " to " + x(end))
  }

  const tip = page.locator("main").getByRole("tooltip")
  async function over(time, from, to, share) {
    const at = await page.evaluate(({ from, to, share }) => {
      const canvas = document.querySelector("main canvas").getBoundingClientRect(), [, height] = window.chart.sizes.box
      const y = id => { const row = window.chart.semanticScene().table.rows.find(row => row.id === id); return row.shape.y + row.shape.height / 2 }
      return { left: canvas.left, width: canvas.width, y: canvas.top + (y(from) + (y(to) - y(from)) * share) * canvas.height / height }
    }, { from, to, share })
    const inset = 4 * at.width / measured.width
    await page.mouse.move(at.left + inset + (time - 1000) / 10 * (at.width - 2 * inset), at.y)
  }
  async function hovers() {
    await over(1002, "node:orders", "node:pick", 0.5)
    await tip.waitFor()
    assert.equal(await tip.innerText(), "first · orders → pick · 40 crates · minute 0 to minute 4")
    await over(1005, "node:orders", "node:orders", 0)
    assert.equal(await tip.innerText(), "Orders · 41 crates · minute 0 to minute 9")
    // The thinnest transfer is one pixel, and a pointer near it still reads it.
    await over(1003.75, "node:orders", "node:pack", 0.25)
    assert.equal(await tip.innerText(), "tiny · orders → pack · 1 crates · minute 2 to minute 9")
  }
  await hovers()
  await page.evaluate(() => { document.querySelector("main").style.width = "430px" })
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await hovers()
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  await page.evaluate(() => { document.querySelector("main").style.width = "" })
  await page.mouse.move(0, 0)

  // A keyboard reaches every drawn mark and skips the lane that has nothing to show.
  await page.getByRole("group", { name: "Orders on the floor" }).focus()
  const reached = []
  for (let step = 0; step < 7; step++) {
    await page.keyboard.press(step ? "ArrowRight" : "Home")
    const id = await page.evaluate(() => window.chart.state().focused?.id)
    if (id !== reached.at(-1)) reached.push(id)
  }
  assert.deepEqual([...reached].sort(), ["link:first", "link:late", "link:tiny", "node:orders", "node:pack", "node:pick"])
  await page.keyboard.press("Escape")
  await auditMountedChart(page, "main")

  const after = await page.evaluate(async more => {
    const chart = window.chart, refused = []
    chart.select("link:late")
    const before = JSON.stringify(chart.snapshot())
    for (const edge of [{ id: "late", source: "pick", target: "pack", value: 1, startTime: 1, endTime: 2 },
      { id: "loop", source: "pick", target: "pick", value: 1, startTime: 1, endTime: 2 }]) {
      try { chart.push({ edges: [edge] }) } catch (error) { refused.push(error.message) }
    }
    const kept = JSON.stringify(chart.snapshot()) === before && chart.semanticScene().sourceRevision === 0
    chart.push(more)
    const row = id => chart.semanticScene().table.rows.find(row => row.id === id)
    const pushed = [row("node:returns").cells, chart.state().selected?.id, chart.semanticScene().sourceRevision]
    const themed = await chart.update({ theme: "dark", styleRules: [{ when: { field: "id", eq: "link:late" }, style: { fill: "#ff0000" } }] })
    const again = await chart.reset({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ id: "only", source: "a", target: "b", value: 1, startTime: 0, endTime: 4294967295 }] })
    const wide = [again.kind, chart.semanticScene().table.rows.map(row => row.cells), document.querySelectorAll('main [data-layer="legend"] text').length, chart.state().selected]
    chart.dispose()
    let gone
    try { chart.push(more) } catch (error) { gone = error.message }
    return { refused, kept, pushed, themed, wide, gone, left: document.querySelector("main [data-process]") !== null }
  }, more)
  assert.equal(after.refused.length, 2)
  assert.equal(after.kept, true, "a refused transfer changes nothing")
  assert.deepEqual(after.pushed, [["Returns", 10, 1010, 1020], "link:late", 1])
  // The dark theme's own axis lines are quiet. The rule that paints one transfer has nothing to report.
  assert.ok(after.themed.every(({ code, path }) => code === "lowContrast" && path.startsWith("axis.")), JSON.stringify(after.themed))
  assert.deepEqual(after.wide, ["process", [["only · a → b", 1, 0, 4294967295], ["a", 1, 0, 4294967295], ["b", 1, 0, 4294967295]], 0, null])
  assert.match(after.gone, /disposed/)
  assert.equal(after.left, false)
  console.log(browserEngine + " drew timed lanes and transfers where the axis puts their times, left an unused lane empty, and checked hover, resize, keys, pushes, refusals, themes and disposal.")
}, pkg, [], { deviceScaleFactor: 2 })
