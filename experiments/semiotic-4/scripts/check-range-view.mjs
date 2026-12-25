// A range chosen on an overview has to mean the same thing to the control, to
// the detail and to the application: two numbers in the units of x, set by a
// pointer or by keys, read out in words, and kept through new sizes and data.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { rangeView } from "../packages/layout-feed/range-view.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
/** Two regions a day. South took no reading on five days. */
function orders(first = 1, last = 120) {
  const rows = []
  for (let day = first; day <= last; day++) {
    rows.push({ key: "n" + day, day, region: "North", orders: 300 + day * 37 % 61 + day })
    rows.push({ key: "s" + day, day, region: "South", orders: day > 60 && day < 66 ? null : 220 + day * 53 % 47 + 2 * (day % 9) })
  }
  return rows
}
const options = { x: "day", y: "orders", series: "region", id: "key", range: [40, 75], step: 1, snap: true }
const view = rangeView({ data: orders(), ...options })
const extreme = { data: [{ t: -1e308, v: 1 }, { t: 1e308, v: 2 }], x: "t", y: "v" }
const full = rangeView({ ...extreme, range: [-1e308, 1e308] })
assert.deepEqual(full.range, rangeView(extreme).range)
assert.deepEqual(full.rows().map(row => row.y), [1, 2])

// Readings come in order along x, each on its line, and a reading that was not taken breaks the line.
assert.deepEqual([view.mount, view.kind, view.extent, view.range], ["mountPlot", "plot", [1, 120], [40, 75]])
assert.equal(view.request.data.length, 235)
assert.deepEqual(view.request.data.slice(0, 2), [{ id: "n1", label: "North", x: 1, y: 338, series: "North" }, { id: "s1", label: "South", x: 1, y: 228, series: "South" }])
assert.deepEqual(view.request.data.filter(row => row.broken).map(row => row.id), ["s66"])
assert.deepEqual(view.detail.data.map(row => row.id), view.rows([40, 75]).map(row => row.id))
assert.equal(view.detail.data.length, 67)
assert.deepEqual([view.rows([40, 40]).map(row => row.id), view.rows([39.5, 40.5]).length, view.rows([40.2, 40.8]), view.rows(null).length, view.rows().length],
  [["n40", "s40"], 2, [], 235, 67])
assert.deepEqual([view.request.plot, view.detail.plot, view.request.axes, view.request.legend, view.detail.legend, view.request.colorBy],
  [{ width: 600, height: 64 }, { width: 600, height: 280 }, { x: { label: "day" }, y: { label: "orders", draw: false } }, false, undefined, "series"])

// Rows may come in any order, without a series or an id.
const loose = rangeView({ data: [{ t: 3, v: 5 }, { t: 1, v: 2 }, { t: 2, v: null }, { t: 4, v: 1, name: "Last" }], x: "t", y: "v" })
assert.deepEqual(loose.request.data, [{ id: "reading-2", label: "Reading 2", x: 1, y: 2 }, { id: "reading-1", label: "Reading 1", x: 3, y: 5, broken: true },
  { id: "reading-4", label: "Reading 4", x: 4, y: 1 }])
assert.deepEqual([loose.range, loose.request.colorBy, loose.detail.data.length], [[1, 4], undefined, 3])
assert.equal(rangeView({ data: [{ t: 1, v: 2, name: "First" }], x: "t", y: "v", label: "name" }).request.data[0].label, "First")

// A stated range is brought inside the readings and kept as wide as asked. One that covers them all is every reading.
const ranged = (range, more = {}) => rangeView({ data: orders(), ...options, range, ...more }).range
assert.deepEqual([ranged([-5, 10]), ranged([110, 400]), ranged([50, 51], { minSpan: 10 }), ranged([118, 119], { minSpan: 10 }), ranged([0, 500]), ranged(undefined)],
  [[1, 10], [110, 120], [50, 60], [110, 120], [1, 120], [1, 120]])
const none = rangeView({ data: [], x: "day", y: "orders" })
assert.deepEqual([none.extent, none.range, none.rows(), none.request.data, none.detail.data], [null, null, [], [], []])

for (const [bad, kind, message] of [
  [{ range: [130, 140] }, RangeError, "Expected a range that reaches the readings"],
  [{ range: [75, 40] }, RangeError, "Expected range as two numbers, the smaller first"],
  [{ step: 0 }, RangeError, "Expected step above zero"],
  [{ largeStep: -1 }, RangeError, "Expected largeStep above zero"],
  [{ step: undefined, snap: true }, TypeError, "Expected snap as true with a step, or false"],
  [{ minSpan: -1 }, RangeError, "Expected minSpan of zero or more"],
  [{ format: "days" }, TypeError, "Expected format as a function"],
  [{ window: [1, 2] }, TypeError, "Unknown range option window"],
  [{ x: undefined }, TypeError, "Expected the name of the x field"],
  [{ id: "region" }, TypeError, "Expected a distinct region in row 2"],
  [{ data: [{ key: "a", day: "1", region: "North", orders: 2 }] }, TypeError, "Expected a finite day in row 0"],
  [{ data: [{ key: "a", day: 1, region: "North", orders: "2" }] }, TypeError, "Expected a finite orders in row 0"],
  [{ data: [{ key: "a", day: 1, region: "", orders: 2 }] }, TypeError, "Expected a region in row 0"],
  [{ data: Array.from({ length: 5001 }, (_, i) => ({ key: "k" + i, day: i, region: "North", orders: 1 })) }, RangeError, "Range reading limit exceeded"],
  [{ data: undefined }, TypeError, "Expected data as a list"]
]) assert.throws(() => rangeView({ data: orders(), ...options, ...bad }), error => error instanceof kind && error.message === message, message)

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { rangeView, mountPlot } from "${pkg}"
      import type { RangeChange, RangeControl, RangeRow } from "${pkg}"
      declare const above: HTMLElement, below: HTMLElement
      const rows = [{ day: 1, region: "North", orders: 4 as number | null }]
      const view = rangeView({ data: rows, x: "day", y: "orders", series: "region", range: [1, 1], step: 1, snap: true, format: day => "day " + day })
      const detail = await mountPlot(above, { ...view.detail, title: "Orders in the days shown" })
      const overview = await mountPlot(below, { ...view.request, title: "Orders, every day" })
      const control: RangeControl = view.control(overview, {
        label: "Days shown",
        onChange(range: [number, number], change: RangeChange) { detail.reset(view.rows(range)); void change.whole },
        onChangeEnd(range) { void range }
      })
      const shown: RangeRow[] = view.rows(control.range)
      control.set(null)
      control.set([1, 1])
      // @ts-expect-error The range is taken along a field of the rows.
      rangeView({ data: rows, x: "week", y: "orders" })
      // @ts-expect-error A range has two ends.
      rangeView({ data: rows, x: "day", y: "orders", range: [1] })
      // @ts-expect-error A brush across y is not a range along x.
      rangeView({ data: rows, x: "day", y: "orders", direction: "y" })
      // @ts-expect-error The control goes on a mounted chart.
      view.control(below)
      void shown
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  page.on("pageerror", error => { throw error })
  const mounted = await page.evaluate(async ({ pkg, data, options }) => {
    const feeds = await import(pkg), main = document.querySelector("main")
    const above = main.appendChild(document.createElement("div")), below = main.appendChild(document.createElement("div"))
    below.id = "overview"
    above.id = "detail"
    // The page keeps the detail's table disclosure a finger's width from the overview's ends.
    below.style.marginTop = "24px"
    const words = { format: { x: day => "day " + day, y: count => count + " orders" } }
    const view = window.view = feeds.rangeView({ data, ...options, format: words.format.x })
    const detail = window.detail = await feeds.mountPlot(above, { ...view.detail, title: "Orders in the days shown" }, words)
    const overview = window.overview = await feeds.mountPlot(below, { ...view.request, title: "Orders, every day" }, words)
    const events = window.events = []
    window.attach = (given = {}) => window.control = window.view.control(overview, {
      label: "Days shown",
      onChange(range, change) { events.push(["change", range, change]); detail.reset(window.view.rows(range)) },
      onChangeEnd(range, change) { events.push(["end", range, change]) },
      ...given
    })
    let refused
    try { feeds.rangeView({ data, ...options }).control(overview) } catch (error) { refused = error.message }
    window.attach()
    const again = []
    for (const attempt of [() => view.control(overview), () => feeds.rangeView({ data, ...options }).control({}), () => view.control(overview, { color: "red" })])
      try { attempt() } catch (error) { again.push(error.constructor.name + ": " + error.message) }
    // Later presses say whether the control took them for itself.
    window.presses = []
    document.addEventListener("keydown", event => window.presses.push([event.key, event.defaultPrevented]))
    window.read = () => {
      const group = below.querySelector("[data-range-control]"), canvas = below.querySelector("canvas").getBoundingClientRect()
      const part = name => group.querySelector("[data-range-part=" + name + "]")
      const place = node => { const { left, right, top, bottom } = node.getBoundingClientRect(); return { left, right, top, bottom } }
      const marks = Object.fromEntries(window.overview.snapshot().marks.map(({ id, box }) => [id, box]))
      return { range: window.control.range, shown: window.detail.snapshot().marks.map(mark => mark.id), canvas: place(below.querySelector("canvas")),
        plot: window.overview.snapshot().plot, marks, box: place(part("range")), start: place(part("start")), end: place(part("end")),
        grips: [part("start"), part("end")].map(node => place(node.firstChild)), masks: Array.from(group.querySelectorAll("[data-range-part=mask]"), place),
        sliders: Array.from(group.querySelectorAll("[role=slider]"), node => [node.getAttribute("aria-label"), +node.getAttribute("aria-valuemin"),
          +node.getAttribute("aria-valuemax"), +node.getAttribute("aria-valuenow"), node.getAttribute("aria-valuetext"), node.tabIndex, node.getAttribute("aria-orientation")]),
        focus: document.activeElement?.dataset.rangePart ?? null, rings: Array.from(group.querySelectorAll("[role=slider]"), node => node.style.outline),
        scale: canvas.width / window.overview.snapshot().plot.width }
    }
    const group = below.querySelector("[data-range-control]")
    return { refused, again, role: group.getAttribute("role"), name: group.getAttribute("aria-label"), help: document.getElementById(group.getAttribute("aria-describedby")).textContent,
      style: [group.style.pointerEvents, group.style.touchAction], parts: Array.from(group.children, node => node.dataset.rangePart ?? node.tagName),
      masks: Array.from(group.querySelectorAll("[data-range-part=mask]"), node => node.getAttribute("aria-hidden")), ids: window.overview.snapshot().marks.length }
  }, { pkg, data: orders(), options })
  assert.deepEqual(mounted, { refused: "Mount this view's request before its control",
    again: ["Error: This view already has a control", "TypeError: Expected the mounted overview", "TypeError: Unknown range control option color"],
    role: "group", name: "Days shown", help: "Arrow keys move an end or the whole range. Shift with an arrow, Page Up and Page Down move further. " +
      "Home and End go to the limits. Plus and minus narrow and widen the range. Escape shows everything.",
    style: ["auto", "pan-y"], parts: ["mask", "mask", "start", "range", "end", "SPAN"], masks: ["true", "true"], ids: 235 })

  const read = () => page.evaluate(() => window.read())
  const events = () => page.evaluate(() => window.events.splice(0))
  const near = (actual, expected, slack, message) => assert.ok(Math.abs(actual - expected) <= slack, message + ": " + actual + " is not within " + slack + " of " + expected)
  /** Where a day is drawn on the page, from the overview's own first and last readings. */
  const pageX = (state, day) => {
    const first = state.marks.n1, last = state.marks.n150 ?? state.marks.n120
    const from = first.left + first.width / 2, to = last.left + last.width - 0.625, [lo, hi] = [1, state.marks.n150 ? 150 : 120]
    return state.canvas.left + (from + (day - lo) / (hi - lo) * (to - from)) * state.scale
  }
  const aligned = (state, [a, b], message) => {
    near(state.box.left, pageX(state, a), 0.75, message + " start")
    near(state.box.right, pageX(state, b), 0.75, message + " end")
    near(state.masks[0].right, state.box.left, 0.05, message + " mask before")
    near(state.masks[1].left, state.box.right, 0.05, message + " mask after")
    near((state.grips[0].left + state.grips[0].right) / 2, state.box.left, 0.05, message + " start grip")
    near((state.grips[1].left + state.grips[1].right) / 2, state.box.right, 0.05, message + " end grip")
    assert.ok(state.box.top >= state.canvas.top - 0.01 && state.box.bottom <= state.canvas.bottom + 0.01, message + " inside the plot")
  }

  // The control stands on the overview where the range is, and says so in words. The detail holds exactly those readings.
  let state = await read()
  assert.deepEqual(state.range, [40, 75])
  assert.deepEqual(state.shown, view.rows([40, 75]).map(row => row.id))
  aligned(state, [40, 75], "First range")
  assert.deepEqual(state.sliders, [["Days shown start", 1, 74, 40, "day 40", 0, "horizontal"],
    ["Days shown, both ends", 1, 85, 40, "day 40 to day 75, 67 readings", 0, "horizontal"], ["Days shown end", 41, 120, 75, "day 75", 0, "horizontal"]])
  await auditMountedChart(page, "main")

  // Hovering a reading of the detail names its line, its day and its count.
  const tip = page.locator("#detail").getByRole("tooltip")
  const spot = await page.evaluate(() => {
    const canvas = document.querySelector("#detail canvas").getBoundingClientRect(), { plot, marks } = window.detail.snapshot()
    const { box } = marks.find(mark => mark.id === "n50"), k = canvas.width / plot.width
    // The reading is the right-hand end of the line that reaches it.
    return [canvas.left + (box.left + box.width - 2.5) * k, canvas.top + (window.view.rows([50, 50])[0].y > window.view.rows([49, 49])[0].y ? box.top + 2.5 : box.top + box.height - 2.5) * k]
  })
  await page.mouse.move(...spot)
  assert.equal(await tip.innerText(), "North · day 50 · " + view.rows([50, 50])[0].y + " orders")
  await page.mouse.move(0, 0)

  // Keys: an arrow is one step, Shift or a Page key a fifth of the overview, Home and End the limits. Tab goes start, both, end.
  const press = async (key, range, change = {}) => {
    await page.keyboard.press(key)
    const [seen, now] = [await events(), await read()]
    assert.deepEqual(now.range, range, key)
    assert.deepEqual(seen, [["change", range, { source: "keyboard", whole: false, atStart: false, atEnd: false, ...change }],
      ["end", range, { source: "keyboard", whole: false, atStart: false, atEnd: false, ...change }]], key)
    assert.deepEqual(now.shown, view.rows(range).map(row => row.id), key + " detail")
    aligned(now, range, key)
    return now
  }
  await page.locator("[data-range-part=start]").focus()
  await press("ArrowLeft", [39, 75])
  await press("ArrowDown", [38, 75])
  await press("ArrowUp", [39, 75])
  await press("Shift+ArrowLeft", [15, 75])
  await press("PageUp", [39, 75])
  await press("PageDown", [15, 75])
  await press("Home", [1, 75], { atStart: true })
  await press("End", [74, 75])
  // At a limit a key is still the control's, and nothing is reported.
  await page.keyboard.press("ArrowRight")
  assert.deepEqual([await events(), (await read()).range], [[], [74, 75]])
  await page.keyboard.press("Tab")
  state = await read()
  // A ring shows which part the keys move.
  assert.deepEqual([state.focus, state.rings.map(Boolean)], ["range", [false, true, false]])
  await page.keyboard.press("Tab")
  assert.equal((await read()).focus, "end")
  await press("ArrowRight", [74, 76])
  await press("End", [74, 120], { atEnd: true })
  await press("Home", [74, 75])
  await page.keyboard.press("Shift+Tab")
  await press("ArrowRight", [75, 76])
  await press("Shift+ArrowRight", [99, 100])
  await press("End", [119, 120], { atEnd: true })
  await press("Home", [1, 2], { atStart: true })
  await press("-", [1, 4], { atStart: true })
  await press("=", [2, 3])
  state = await press("Escape", [1, 120], { whole: true, atStart: true, atEnd: true })
  assert.deepEqual(state.sliders.map(slider => slider[4]), ["day 1", "Everything, day 1 to day 120, 235 readings", "day 120"])
  // Escape with nothing to undo is left to the page.
  await page.evaluate(() => window.presses.splice(0))
  await page.keyboard.press("Escape")
  await page.keyboard.press("ArrowLeft")
  assert.deepEqual([await page.evaluate(() => window.presses), await events()], [[["Escape", false], ["ArrowLeft", true]], []])

  // The application sets a range without hearing about it. One that misses the readings is refused.
  const set = range => page.evaluate(range => {
    try { window.control.set(range) } catch (error) { return error.constructor.name + ": " + error.message }
    window.detail.reset(window.view.rows(window.control.range))
    return window.control.range
  }, range)
  assert.deepEqual([await set([40.5, 75]), await set([-10, 5]), await set([500, 600]), await set([9, 2]), await set(null), await set([40, 75]), await events()],
    [[40.5, 75], [1, 5], "RangeError: Expected a range that reaches the readings", "RangeError: Expected range as two numbers, the smaller first", [1, 120], [40, 75], []])

  // Pointer: an end is dragged to where the pointer is, and only the last range is reported as final.
  const drag = async (from, to, steps = 5) => {
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to, { steps })
    await page.mouse.up()
    return [await events(), await read()]
  }
  const middle = box => (box.top + box.bottom) / 2
  const final = (seen, range, change = {}, message) => {
    assert.ok(seen.length >= 2 && seen.slice(0, -1).every(([kind, , { source }]) => kind === "change" && source === "pointer"), message + " changes")
    assert.deepEqual(seen.slice(-2), [["change", range, { source: "pointer", whole: false, atStart: false, atEnd: false, ...change }],
      ["end", range, { source: "pointer", whole: false, atStart: false, atEnd: false, ...change }]], message)
  }
  state = await read()
  let seen
  ;[seen, state] = await drag([pageX(state, 75), middle(state.box)], [pageX(state, 87), middle(state.box)])
  final(seen, [40, 87], {}, "Dragging the end")
  aligned(state, [40, 87], "Dragging the end")
  assert.deepEqual(state.shown, view.rows([40, 87]).map(row => row.id))
  ;[seen, state] = await drag([pageX(state, 40), middle(state.box)], [pageX(state, 30), middle(state.box)])
  final(seen, [30, 87], {}, "Dragging the start")
  // An end cannot pass the other one. It stops a step away.
  ;[seen, state] = await drag([pageX(state, 30), middle(state.box)], [pageX(state, 110), middle(state.box)])
  final(seen, [86, 87], {}, "Dragging the start past the end")
  await set([30, 87])
  state = await read()
  // The body moves both ends and keeps the width, and stops at the last reading.
  ;[seen, state] = await drag([pageX(state, 60), middle(state.box)], [pageX(state, 52), middle(state.box)])
  final(seen, [22, 79], {}, "Dragging the body")
  ;[seen, state] = await drag([pageX(state, 60), middle(state.box)], [pageX(state, 119), middle(state.box)])
  final(seen, [63, 120], { atEnd: true }, "Dragging the body to the end")
  // A drag outside the range draws a new one, in either direction.
  ;[seen, state] = await drag([pageX(state, 10), middle(state.box)], [pageX(state, 20), middle(state.box)])
  final(seen, [10, 20], {}, "Drawing a range")
  aligned(state, [10, 20], "Drawing a range")
  ;[seen, state] = await drag([pageX(state, 50), middle(state.box)], [pageX(state, 42), middle(state.box)])
  final(seen, [42, 50], {}, "Drawing a range backwards")
  // A click outside brings the range to the click. A pointer that barely moves on an end changes nothing.
  await page.mouse.click(pageX(state, 100), middle(state.box))
  assert.deepEqual([await events(), (await read()).range], [[["change", [96, 104], { source: "pointer", whole: false, atStart: false, atEnd: false }],
    ["end", [96, 104], { source: "pointer", whole: false, atStart: false, atEnd: false }]], [96, 104]])
  state = await read()
  ;[seen, state] = await drag([pageX(state, 104), middle(state.box)], [pageX(state, 104) + 2, middle(state.box)], 1)
  assert.deepEqual([seen, state.range], [[], [96, 104]])
  // A gesture the browser takes away leaves the range where it began, with no final report.
  const taken = await page.evaluate(([x, y]) => {
    const group = document.querySelector("[data-range-control]"), end = group.querySelector("[data-range-part=end]")
    const send = (node, type, clientX) => node.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 91, clientX, clientY: y }))
    send(end, "pointerdown", x)
    send(group, "pointermove", x + 40)
    const during = window.control.range
    send(group, "pointercancel", x + 40)
    return [during, window.control.range, window.events.splice(0).map(([kind, range]) => [kind, range])]
  }, [pageX(state, 104), middle(state.box)])
  assert.deepEqual(taken, [[96, 112], [96, 104], [["change", [96, 112]], ["change", [96, 104]]]])
  // Two clicks in a row show everything.
  await page.mouse.dblclick(pageX(state, 60), middle(state.box))
  seen = await events()
  assert.deepEqual([seen.at(-1), (await read()).range], [["end", [1, 120], { source: "pointer", whole: true, atStart: true, atEnd: true }], [1, 120]])

  // A new plot size moves the control with the readings. Drawn at half size by its container, an end is as wide to a finger and a drag still lands.
  await set([40, 75])
  await page.evaluate(() => { window.overview.resize({ width: 300, height: 64 }) })
  state = await read()
  assert.equal(state.plot.width, 300)
  aligned(state, [40, 75], "After a resize")
  near(state.start.right - state.start.left, 24, 0.01, "An end at full size")
  await page.evaluate(() => new Promise(done => {
    document.querySelector("#overview").style.width = "150px"
    requestAnimationFrame(() => requestAnimationFrame(done))
  }))
  state = await read()
  near(state.scale, 0.5, 0.001, "Half size")
  aligned(state, [40, 75], "At half size")
  near(state.start.right - state.start.left, 24, 0.01, "An end at half size")
  ;[seen, state] = await drag([pageX(state, 75), middle(state.box)], [pageX(state, 90), middle(state.box)])
  final(seen, [40, 90], {}, "Dragging at half size")
  await page.evaluate(() => new Promise(done => {
    document.querySelector("#overview").style.width = ""
    window.overview.resize({ width: 600, height: 64 })
    requestAnimationFrame(() => requestAnimationFrame(done))
  }))

  // New readings: every reading stays every reading, a narrower range stays where it is, and one the readings leave behind lets go.
  const feed = (first, last) => page.evaluate(async ({ pkg, data, options }) => {
    const { rangeView } = await import(pkg)
    window.view = rangeView({ data, ...options, range: undefined })
    window.overview.reset(window.view.request.data)
    window.detail.reset(window.view.rows(window.control.range))
    return [window.control.range, window.detail.snapshot().marks.length, window.events.splice(0)]
  }, { pkg, data: orders(first, last), options })
  await set(null)
  assert.deepEqual(await feed(1, 150), [[1, 150], 295, []])
  await set([40, 75])
  assert.deepEqual(await feed(1, 150), [[40, 75], 67, []])
  state = await read()
  aligned(state, [40, 75], "After more readings")
  assert.deepEqual(state.sliders[1], ["Days shown, both ends", 1, 115, 40, "day 40 to day 75, 67 readings", 0, "horizontal"])
  assert.deepEqual(await feed(50, 150), [[50, 75], 47, []])
  assert.deepEqual(await feed(100, 150), [[100, 150], 102, []])

  // A range between readings is empty, and the detail says so instead of drawing an axis around nothing.
  const empty = await page.evaluate(async pkg => {
    const { rangeView, renderPlot, mountPlot } = await import(pkg)
    const data = [1, 2, 3, 50, 51, 52].map(day => ({ day, orders: day * 2 }))
    const gapped = rangeView({ data, x: "day", y: "orders", range: [10, 40] })
    const still = await renderPlot({ ...gapped.detail, title: "Orders in the days shown" })
    const host = document.querySelector("aside"), overview = await mountPlot(host, { ...gapped.request, title: "Orders, every day" })
    // A color is written into the control's styles, so more than a color is refused, and nothing is left behind.
    let color
    try { gapped.control(overview, { accent: "red; inset: 0" }) } catch (error) { color = error.message }
    const control = gapped.control(overview, { accent: "#7b3fa1", surface: "#101418" })
    const part = name => host.querySelector("[data-range-part=" + name + "]")
    const result = { color, controls: host.querySelectorAll("[data-range-control]").length, rows: gapped.rows(control.range), drawn: still.snapshot.marks.length, said: still.svg.includes(">No readings in this range<"),
      words: part("range").getAttribute("aria-valuetext"), colors: [part("range").style.borderColor, part("mask").style.backgroundColor, part("start").firstChild.style.backgroundColor],
      whole: (await renderPlot({ ...gapped.request, title: "Orders, every day" })).snapshot.marks.length }
    // Removing the control leaves the overview, and the view can take another.
    control.dispose()
    control.dispose()
    result.gone = host.querySelector("[data-range-control]") === null && host.querySelector("canvas") !== null
    const next = gapped.control(overview)
    result.next = next.range
    try { control.set([1, 2]) } catch (error) { result.disposed = error.message }
    next.dispose()
    overview.dispose()
    return result
  }, pkg)
  assert.deepEqual(empty, { color: "Expected accent as a CSS color", controls: 1, rows: [], drawn: 0, said: true, words: "10 to 40, 0 readings", colors: ["rgb(123, 63, 161)", "rgb(16, 20, 24)", "rgb(16, 20, 24)"],
    whole: 6, gone: true, next: [10, 40], disposed: "Range control is disposed" })

  await auditMountedChart(page, "main")
  console.log(browserEngine + " set a range on an overview with keys, drags, clicks and calls, read it out in words, kept the detail to the readings inside it, and checked resizing, a smaller drawing, new readings, an empty range, a cancelled gesture, disposal and refusals.")
}, pkg)
