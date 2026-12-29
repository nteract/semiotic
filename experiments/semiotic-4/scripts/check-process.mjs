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
      const chart = await mountProcess(host, { nodes: ${JSON.stringify(nodes)}, edges: ${JSON.stringify(edges)}, animation: true, legend: { interaction: "highlight" } },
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
    const animated = await mountProcess(main, { nodes, edges, animation: true })
    const entrance = await animated.animation.finished()
    animated.dispose()
    for (const request of [{ orientation: "vertical" }, { animation: { flow: true } }, { legend: { interaction: "filter" } }]) {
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
    return { entrance, refused, left, nothing, waiting, same: JSON.stringify(filled) === JSON.stringify(page.table), rows: page.table.rows.map(row => [row.id, ...row.cells]),
      relationships: page.table.rows.find(row => row.id === "node:pick").details.relationships.links.map(link => [link.id, link.startTime, link.endTime]),
      evidence: [page.evidence.component, page.evidence.scope, page.evidence.omittedRowCount],
      members: Object.fromEntries(chart.contributorFrame().marks.map(mark => [mark.id, mark.members])),
      ticks: [...main.querySelectorAll('text[data-axis="x"]')].map(node => node.textContent),
      lanes: [...main.querySelectorAll('text[data-axis="y"]')].map(node => node.textContent),
      legend: [...main.querySelectorAll('[data-layer="legend"] text')].map(node => node.textContent),
      summary: [...main.querySelectorAll("p")].at(-1).textContent }
  }, { nodes, edges, pkg })
  assert.deepEqual(first.entrance, { reason: "done", entrance: true })
  assert.deepEqual(first.refused.slice(0, 3), ["Unknown process option orientation", "Expected animation channels transition, texture or stale", "This chart's legend highlights and does not filter"])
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

  // The optimal fixed envelopes hold 41 + 40 + 21 crates. Read the
  // actual opaque sections at several times, including zero-stock gaps.
  const unit = .75 / 102, gap = .25 / 4
  const x = minute => .05 + .9 * minute / 10
  const measured = await page.evaluate(samples => {
    const canvas = document.querySelector("main canvas"), context = canvas.getContext("2d")
    return samples.map(x => {
      const { data } = context.getImageData(Math.floor(canvas.width * x), 0, 1, canvas.height)
      let pixels = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] > 250) pixels++
      return pixels / canvas.height
    })
  }, [.025, x(1), x(3), x(5), x(7), x(9.5), .975])
  for (const [i, expected] of [41, 1, 0, 40, 20, 21, 41].entries()) {
    assert.ok(Math.abs(measured[i] / unit - expected) < 1,
      "section " + i + " holds " + measured[i] / unit + " crates, expected " + expected)
  }
  const tip = page.locator("main").getByRole("tooltip")
  async function over(x, y, expected) {
    const box = await page.locator("main canvas").boundingBox()
    const px = box.x + box.width * x, py = box.y + box.height * y
    await page.mouse.move(px, py)
    await tip.waitFor({ timeout: 2000 })
    assert.equal(await tip.innerText(), expected)
    const bounds = await tip.boundingBox()
    assert.ok(Math.hypot(Math.max(0, bounds.x - px, px - bounds.x - bounds.width),
      Math.max(0, bounds.y - py, py - bounds.y - bounds.height)) < 32)
  }
  async function hovers() {
    const pick = 1.5 * gap + 61 * unit
    const orders = gap / 2 + 21 * unit
    await over(x(2), (orders + pick) / 2, "first · orders → pick · 40 crates · minute 0 to minute 4")
    await over(.025, orders, "Orders · 41 crates held · Opening 41 crates · Peak 41 crates · Closing 0 crates")
    // The same hovered lane must report the new level without requiring a leave.
    await over(x(5), pick, "Picking · 40 crates held · Opening 0 crates · Peak 40 crates · Closing 20 crates")
    await over(x(7), pick - 10 * unit, "Picking · 20 crates held · Opening 0 crates · Peak 40 crates · Closing 20 crates")
    // A quarter into the thinnest transfer, smoothstep has covered 5/32
    // of the rise. The old chord misses this point by many pointer radii.
    const from = gap / 2 + .5 * unit, to = 2.5 * gap + 101.5 * unit
    await over(x(3.75), from + (to - from) * 5 / 32, "tiny · orders → pack · 1 crates · minute 2 to minute 9")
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

  // A depleted lane can start again later. Both portions belong to one
  // keyboard mark, but the interval between them must be clear and inert.
  const center = await page.evaluate(async pkg => {
    const { mountProcess } = await import(pkg)
    const cycle = window.cycle = await mountProcess(document.querySelector("aside"), {
      nodes: ["Mill", "Shop", "Port"].map(id => ({ id })),
      edges: [["Mill", "Shop"], ["Shop", "Port"], ["Port", "Shop"], ["Shop", "Mill"]]
        .map(([source, target], i) => ({ id: String(i), source, target, value: 3, startTime: i * 4, endTime: i * 4 + 2 })) })
    const shop = cycle.semanticScene().table.rows.find(row => row.id === "node:Shop")
    return (shop.shape.y + shop.shape.height / 2) / cycle.sizes.box[1]
  }, pkg)
  const cycle = page.locator("aside canvas"), cycleTip = page.locator("aside").getByRole("tooltip")
  await cycle.scrollIntoViewIfNeeded()
  const bounds = await cycle.boundingBox()
  for (const minute of [3, 7, 11]) {
    const across = .05 + .9 * minute / 14
    const alpha = await cycle.evaluate((canvas, [x, y]) => canvas.getContext("2d")
      .getImageData(x * canvas.width, y * canvas.height, 1, 1).data[3], [across, center])
    assert.equal(alpha, minute === 7 ? 0 : 255)
    await page.mouse.move(bounds.x + bounds.width * across, bounds.y + bounds.height * center)
    if (minute === 7) await cycleTip.waitFor({ state: "hidden" })
    else assert.match(await cycleTip.innerText(), /Shop · 3 held/)
  }
  const focusFraction = await page.evaluate(async () => {
    const chart = window.cycle
    await chart.reset({
      nodes: ["Mill", "Shop", "Port"].map(id => ({ id })),
      edges: [[0, 2, 10000], [2, 4, 10000], [6, 8, 1], [10, 12, 1]]
        .map(([startTime, endTime, value], i) => ({ id: String(i), startTime, endTime, value,
          source: i % 2 ? "Shop" : "Mill", target: i % 2 ? "Port" : "Shop" }))
    })
    const { shape } = chart.semanticScene().table.rows.find(row => row.id === "node:Shop")
    const fraction = (shape.x + shape.width / 2) / chart.sizes.box[0]
    chart.dispose()
    return fraction
  })
  assert.ok(Math.abs(focusFraction - (.05 + .9 * 9 / 12)) < 1e-8, "focus prefers held stock to a larger instant handoff")
  await page.mouse.move(0, 0)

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
