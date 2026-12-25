// One number has to say what it is, how it changed and how far it is from
// its goal, in ink and in words, and to keep both true when the number moves.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { valueView } from "../packages/layout-feed/value-view.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const zones = [{ at: -Infinity, level: "danger" }, { at: 1e6, level: "warning", label: "behind plan" }, { at: 1.5e6, level: "success" }]
const theme = { version: 1, colors: { primary: "#7b3fa1", text: "#2a2118", success: "#2f8f6b", danger: "#c43d5a", warning: "#b06a00", info: "#2b6cb0" } }
const revenue = { value: 1200000, label: "Q3 revenue", caption: "Booked, all regions", format: "compact", prefix: "$",
  comparison: { value: 1000000, label: "last quarter" }, direction: "higher-is-better",
  target: { value: 1500000, label: "Q3 target" }, meter: true, thresholds: zones }
const said = options => valueView(options).reading.sentence
const row = (options, id) => valueView(options).request.data.find(row => row.id === id)
const wide = { min: -1e308, max: 1e308 }
assert.equal(row({ value: 0, meter: wide }, "value").meter.filled, 0.5)
const wideMeter = row({ value: wide.max, meter: wide, target: { value: 0 } }, "target").meter
assert.deepEqual([wideMeter.filled, wideMeter.goal], [1, 0.5])

// The words state the number, the change, the goal and the zone, in that order.
const full = valueView(revenue)
assert.equal(full.reading.sentence, "Q3 revenue: $1.2M, up $200K (20%) from last quarter, better, 80% of Q3 target ($1.5M), behind plan")
assert.deepEqual(full.request.data.map(({ id, label, words, value }) => [id, label, words, value]), [
  ["value", "Q3 revenue", "$1.2M, up $200K (20%) from last quarter, better, 80% of Q3 target ($1.5M), behind plan", 1200000],
  ["comparison", "last quarter", "$1M", 1000000], ["target", "Q3 target", "$1.5M", 1500000]])
assert.deepEqual([full.reading.level, full.reading.paint, full.reading.deltaShown, full.reading.deltaPercent, full.reading.sentiment, full.reading.progress],
  ["warning", "caution", "+$200K", "+20%", "positive", 0.8])
assert.deepEqual([full.request.title, full.request.axes.y.label, full.request.plot], ["Q3 revenue", "Value", { width: 280, height: 181 }])
// A zone starts at its own value. The highest one at or below the number colors it.
for (const [value, level, paint] of [[999999, "danger", "fall"], [1e6, "warning", "caution"], [1.5e6, "success", "rise"]]) {
  const { reading } = valueView({ value, thresholds: zones })
  assert.deepEqual([reading.level, reading.paint], [level, paint])
}
assert.equal(valueView({ value: 5, thresholds: [{ at: 10, level: "info" }] }).reading.level, "neutral")
assert.equal(valueView({ value: 5, thresholds: [{ at: 0, level: "info", color: "#0055AA" }] }).reading.paint, "#0055AA")
// Which way is better is the author's to say. Unsaid, a change is neither.
assert.deepEqual([row({ value: 12, comparison: { value: 10 } }, "comparison").paint, said({ value: 12, comparison: { value: 10 } })], ["muted", "12, up 2 (20%)"])
const latency = { value: 128, unit: "ms", label: "p95 latency", comparison: { value: 140, label: "last week" }, direction: "lower-is-better" }
assert.equal(said(latency), "p95 latency: 128 ms, down 12 ms (8.6%) from last week, better")
assert.deepEqual([row(latency, "comparison").text, row(latency, "comparison").paint], ["▼ −12 ms (−8.6%) from last week", "rise"])
assert.equal(row({ ...latency, value: 150 }, "comparison").paint, "fall")
assert.equal(row({ ...latency, comparison: { value: 140, direction: "neutral" } }, "comparison").paint, "muted")
// A change that rounds to nothing is no change, and takes no side.
assert.equal(said({ value: 0.4235, format: "percent", delta: 0.0004, direction: "higher-is-better" }), "42.4%, no change")
assert.deepEqual(row({ value: 7, comparison: { value: 7, label: "May" }, direction: "higher-is-better" }, "comparison").text, "No change from May")
// A comparison of zero has no share to state, and a stated change replaces the difference.
assert.equal(said({ value: 5, comparison: { value: 0 } }), "5, up 5")
assert.equal(said({ value: 5, comparison: { value: 4 }, delta: -3, showDeltaPercent: false }), "5, down 3")
assert.deepEqual(valueView({ value: 5, delta: 2 }).request.data.map(row => [row.id, row.change?.text]), [["value", "▲ +2"]])
// Formats, and a duration that carries into the larger unit.
assert.equal(said({ value: 1234.5, format: "currency", currency: "EUR", locale: "de-DE" }), "1.234,50\u00a0€")
assert.equal(said({ value: 1234.5, precision: 1, suffix: " pts" }), "1,234.5 pts")
for (const [ms, text] of [[59999, "1m"], [3599600, "1h"], [5400000, "1h 30m"], [-250, "-250ms"], [90000000, "1d 1h"]]) assert.equal(said({ value: ms, format: "duration" }), text)
assert.equal(said({ value: 3, format: n => n + " of 5" }), "3 of 5")
// A meter is clamped in ink and exact in words. Past its max it says so.
const meter = options => valueView(options).request.data.at(-1).meter
assert.deepEqual(meter(revenue), { filled: 0.8, over: false, paint: "caution" })
assert.deepEqual(meter({ value: 128, meter: { max: 120 } }), { filled: 1, over: true, paint: "series" })
assert.deepEqual(meter({ value: -4, meter: { max: 120 } }), { filled: 0, over: false, paint: "series" })
assert.equal(said({ value: 128, unit: "ms", meter: { max: 120 } }), "128 ms, 107% of 120 ms")
assert.equal(said({ value: 15, meter: { min: 10, max: 20 } }), "15, 50% of the way from 10 to 20")
assert.equal(said({ value: 3, target: { value: 0 } }), "3, target 0")
// A share is never rounded onto the whole, and a small change is never rounded to none.
const slo = { value: 0.9983, format: "percent", precision: 2, label: "Availability", target: { value: 0.999, label: "SLO" }, meter: { min: 0.99, max: 1 } }
assert.equal(said(slo), "Availability: 99.83%, 99.9% of SLO (99.9%)")
assert.deepEqual([said({ value: 99.99999, target: { value: 100 } }), said({ value: 100.00001, target: { value: 100 } }), said({ value: 100, target: { value: 100 } })],
  ["100, under 100% of 100", "100, over 100% of 100", "100, 100% of 100"])
assert.deepEqual([said({ value: 1000001, comparison: { value: 1000000 } }), row({ value: 1000001, comparison: { value: 1000000 } }, "comparison").text],
  ["1,000,001, up 1 (<0.1%)", "▲ +1 (<0.1%)"])
// A goal inside the meter's span is ticked on it. One at its end is the end.
assert.ok(Math.abs(meter(slo).goal - 0.9) < 1e-9 && !("goal" in meter(revenue)) && !("goal" in meter({ value: 5, target: { value: 30 }, meter: { max: 20 } })))
// No value is no reading, and still names what is missing.
const none = valueView({ value: undefined, label: "Orders", comparison: { value: 4 } })
assert.deepEqual([none.reading, none.request.data, none.request.title], [null, [], "Orders"])
const refused = (options, reason) => assert.throws(() => valueView(options), reason)
refused({ value: NaN }, /finite value, or null/)
refused({ value: "12" }, /finite value, or null/)
refused({ value: 1, trendSlot: null }, /Unknown value option trendSlot/)
refused({ value: 1, mode: "tile" }, /Unknown value option mode/)
refused({ value: 1, comparison: { value: Infinity } }, /finite comparison value/)
refused({ value: 1e308, comparison: { value: -1e308 } }, /overflows/)
refused({ value: 1, target: { value: 2, direction: "neutral" } }, /Unknown target option direction/)
refused({ value: 1, meter: true }, /needs a target or a max/)
refused({ value: 1, meter: { max: 0 } }, /max above its min/)
refused({ value: 1, direction: "up" }, /Expected direction/)
refused({ value: 1, format: "money" }, /Expected format/)
refused({ value: 1, format: () => " " }, /to return text/)
refused({ value: 1, precision: 21 }, /precision from 0 to 20/)
refused({ value: 1, thresholds: [{ at: 5, level: "info" }, { at: 5, level: "danger" }] }, /increasing order/)
refused({ value: 1, thresholds: [{ at: 0, level: "critical" }] }, /threshold level/)
refused({ value: 1, thresholds: [{ at: 0, level: "info", color: "red" }] }, /hex color/)
refused({ value: 1, thresholds: Array.from({ length: 33 }, (_, at) => ({ at, level: "info" })) }, /Value threshold limit exceeded/)
refused({ value: 1, label: " " }, /label as text/)
refused({ value: 1, align: "left" }, /Expected align/)

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { valueView, mountPlot } from "${pkg}"
      import type { ValueReading } from "${pkg}"
      declare const host: HTMLElement
      const view = valueView({ value: 128, unit: "ms", label: "p95 latency", comparison: { value: 140, label: "last week" },
        direction: "lower-is-better", thresholds: [{ at: -Infinity, level: "success" }, { at: 200, level: "danger", color: "#aa0000" }] })
      const chart = await mountPlot(host, { ...view.request, theme: "dark" })
      chart.reset(valueView({ value: 131, unit: "ms" }).request.data)
      const reading: ValueReading | null = view.reading
      // @ts-expect-error A level is one of five.
      valueView({ value: 1, thresholds: [{ at: 0, level: "critical" }] })
      // @ts-expect-error A slot stays with the application.
      valueView({ value: 1, trendSlot: null })
      // @ts-expect-error The value is a number, or nothing.
      valueView({ value: "12" })
      void reading
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  // The commonest opaque color in a box of the plot, and how much of the box is inked at all.
  const ink = box => page.evaluate(([x, y, width, height]) => {
    const canvas = document.querySelector("main canvas"), [across, down] = window.chart.sizes.box
    const kx = canvas.width / across, ky = canvas.height / down
    const { data } = canvas.getContext("2d").getImageData(Math.round(x * kx), Math.round(y * ky), Math.max(1, Math.round(width * kx)), Math.max(1, Math.round(height * ky)))
    const seen = new Map()
    let inked = 0, faint = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]) inked++
      if (data[i + 3] && data[i + 3] < 255) faint = Math.max(faint, data[i + 3])
      if (data[i + 3] !== 255) continue
      const color = "#" + [data[i], data[i + 1], data[i + 2]].map(n => n.toString(16).padStart(2, "0")).join("")
      seen.set(color, (seen.get(color) ?? 0) + 1)
    }
    return { color: [...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, share: inked / (data.length / 4), faint }
  }, box)
  const mount = (options, request = {}) => page.evaluate(async ({ pkg, options, request }) => {
    const feeds = await import(pkg), main = document.querySelector("main")
    window.chart?.dispose()
    const view = feeds.valueView(options)
    const chart = window.chart = await feeds.mountPlot(main, { ...view.request, ...request })
    main.querySelector("details").open = true
    const still = await feeds.renderPlot({ ...view.request, ...request })
    return { head: Array.from(main.querySelectorAll("thead th"), th => th.innerText),
      rows: Array.from(main.querySelectorAll("tbody tr"), tr => Array.from(tr.cells, cell => cell.innerText)),
      marks: Object.fromEntries(chart.snapshot().marks.map(({ id, box }) => [id, box])), box: chart.sizes.box,
      status: chart.semanticScene().evidence.status, name: main.querySelector("[role=group]").getAttribute("aria-label"),
      sizes: Array.from(still.svg.matchAll(/font-size="([\d.]+)"[^>]*fill="(#[0-9a-f]+)"[^>]*>([^<]+)</g), ([, size, fill, text]) => [text, +size, fill]) }
  }, { pkg, options, request })
  const boxes = () => page.evaluate(() => Object.fromEntries(window.chart.snapshot().marks.map(({ id, box }) => [id, box])))
  const table = () => page.evaluate(() => Array.from(document.querySelectorAll("main tbody tr"), tr => Array.from(tr.cells, cell => cell.innerText)))
  const within = ({ left, top, width, height }) => [left, top, width, height]
  // The meter is the lowest part of the mark that holds it.
  const bar = ({ left, top, width, height }, from, to) => [left + width * from, top + height - 5, width * (to - from), 3]
  const tip = page.locator("main").getByRole("tooltip")
  async function over({ left, top, width, height }, across = 0.5) {
    const to = await page.evaluate(([x, y]) => {
      const canvas = document.querySelector("main canvas").getBoundingClientRect(), [w, h] = window.chart.sizes.box
      return [canvas.left + x * canvas.width / w, canvas.top + y * canvas.height / h]
    }, [left + width * across, top + height / 2])
    await page.mouse.move(...to)
  }

  const drawn = await mount(revenue)
  assert.deepEqual([drawn.name, drawn.status, drawn.box], ["Q3 revenue", "ok", [280, 181]])
  assert.deepEqual(drawn.head, ["Reading", "In words", "Value"])
  assert.deepEqual(drawn.rows, [
    ["Q3 revenue", "$1.2M, up $200K (20%) from last quarter, better, 80% of Q3 target ($1.5M), behind plan", "1200000"],
    ["last quarter", "$1M", "1000000"], ["Q3 target", "$1.5M", "1500000"]])
  // A server draws the same lines at the same sizes, in the same colors.
  assert.deepEqual(drawn.sizes, [["Q3 revenue", 13, "#566b73"], ["Booked, all regions", 11, "#566b73"], ["$1.2M", 44, "#8f5a00"],
    ["▲ +$200K (+20%) from last quarter", 13, "#24724b"], ["80% of Q3 target ($1.5M)", 12, "#566b73"]])
  // Each line is its own reading, top to bottom, and none overlaps the next.
  const { value, comparison, target } = drawn.marks
  assert.ok(value.top + value.height <= comparison.top && comparison.top + comparison.height <= target.top, JSON.stringify(drawn.marks))
  assert.ok(target.top + target.height <= 181 && value.left >= 0 && value.left + value.width <= 280)
  assert.equal((await ink(within(value))).color, "#8f5a00", "a number in the warning zone takes the caution color")
  assert.equal((await ink(within(comparison))).color, "#24724b", "a change the better way takes the rise color")
  // Four fifths of the meter are filled with the number's color. The rest is the faint track.
  assert.equal((await ink(bar(target, 0.1, 0.7))).color, "#8f5a00")
  const rest = await ink(bar(target, 0.85, 0.95))
  assert.ok(rest.color === null && rest.faint > 40 && rest.faint < 90, "the unfilled track is faint: " + JSON.stringify(rest))
  // The label and caption are furniture: a pointer on them reads nothing.
  await over({ left: value.left, top: 12, width: value.width, height: 20 }, 0.1)
  await page.waitForTimeout(100)
  assert.equal(await tip.isVisible(), false)
  for (const [box, words] of [[value, "Q3 revenue · $1.2M, up $200K (20%) from last quarter, better, 80% of Q3 target ($1.5M), behind plan · 1200000"],
    [comparison, "last quarter · $1M · 1000000"], [target, "Q3 target · $1.5M · 1500000"]]) {
    await over(box, 0.9)
    await tip.waitFor()
    assert.equal(await tip.innerText(), words)
  }
  await page.mouse.move(0, 0)
  await page.getByRole("group", { name: "Q3 revenue" }).focus()
  await page.keyboard.press("Home")
  assert.equal(await page.evaluate(() => window.chart.state().focused?.id), "value")
  await page.keyboard.press("ArrowRight")
  assert.equal(await page.evaluate(() => window.chart.state().focused?.id), "comparison")
  await page.keyboard.press("Escape")
  await auditMountedChart(page, "main")

  // A new number replaces the rows. Ink, words and the table follow, and nothing is mounted again.
  await page.evaluate(async ({ pkg, options }) => {
    const { valueView } = await import(pkg)
    window.chart.reset(valueView({ ...options, value: 1600000 }).request.data)
  }, { pkg, options: revenue })
  assert.deepEqual((await table())[0], ["Q3 revenue", "$1.6M, up $600K (60%) from last quarter, better, 107% of Q3 target ($1.5M)", "1600000"])
  const after = await boxes()
  assert.equal((await ink(within(after.value))).color, "#24724b", "past the last threshold the number takes the rise color")
  assert.equal((await ink(bar(after.target, 0.1, 0.8))).color, "#24724b")
  assert.equal((await ink(bar(after.target, 0.9, 0.98))).color, "#ba4128", "past its max the meter ends in the fall color")
  // Without a value the rows go, and the name stays beside a dash.
  await page.evaluate(async ({ pkg, options }) => {
    const { valueView } = await import(pkg)
    window.chart.reset(valueView({ ...options, value: null }).request.data)
  }, { pkg, options: revenue })
  assert.deepEqual([await table(), await page.evaluate(() => window.chart.semanticScene().evidence.status)], [[], "empty"])
  assert.equal((await ink([0, 0, 280, 181])).color, "#566b73", "only muted ink is left")

  // A theme's warning and info colors paint the caution and note roles.
  const themed = await mount({ value: 128, unit: "ms", label: "p95 latency", comparison: { value: 140, label: "last week" }, direction: "lower-is-better",
    meter: { max: 120 }, thresholds: [{ at: -Infinity, level: "info" }, { at: 200, level: "warning" }] }, { theme })
  assert.deepEqual(themed.rows, [["p95 latency", "128 ms, down 12 ms (8.6%) from last week, better, 107% of 120 ms", "128"], ["last week", "140 ms", "140"]])
  // The number's own line, above the meter that belongs to the same reading.
  const line = { ...themed.marks.value, height: themed.marks.value.height - 14 }
  assert.equal((await ink(within(line))).color, theme.colors.info, "info paints the note role")
  assert.equal((await ink(within(themed.marks.comparison))).color, theme.colors.success)
  assert.equal((await ink(bar(themed.marks.value, 0.1, 0.8))).color, theme.colors.info)
  assert.equal((await ink(bar(themed.marks.value, 0.9, 0.98))).color, theme.colors.danger)
  await page.evaluate(async ({ pkg, options }) => {
    const { valueView } = await import(pkg)
    window.chart.reset(valueView(options).request.data)
  }, { pkg, options: { value: 240, unit: "ms", thresholds: [{ at: -Infinity, level: "info" }, { at: 200, level: "warning" }] } })
  assert.equal((await ink(within((await boxes()).value))).color, theme.colors.warning, "warning paints the caution role")
  await mount({ value: 128, unit: "ms", label: "p95 latency", comparison: { value: 140, label: "last week" }, direction: "lower-is-better", meter: { max: 120 } })
  // Half as wide a plot draws every line at half the size, in the same order.
  const before = await boxes()
  await page.evaluate(() => { window.chart.resize({ width: 140, height: 90 }) })
  const narrow = await boxes()
  assert.ok(Math.abs(narrow.comparison.height / before.comparison.height - 0.5) < 1e-9 && narrow.value.top < narrow.comparison.top,
    "half the width, half the type: " + narrow.comparison.height + " of " + before.comparison.height)
  // A plot too short for its lines at that size makes them smaller still.
  await page.evaluate(() => { window.chart.resize({ width: 280, height: 60 }) })
  const short = await boxes()
  assert.ok(short.comparison.height < narrow.comparison.height && short.value.top + short.value.height <= 60, JSON.stringify(short))
  // Squeezed by its container, the same drawing is scaled, and hover still finds each line.
  await page.evaluate(() => { window.chart.resize({ width: 280, height: 143 }); document.querySelector("main").style.width = "140px" })
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await over((await boxes()).comparison, 0.9)
  await tip.waitFor()
  assert.equal(await tip.innerText(), "last week · 140 ms · 140")
  await page.evaluate(() => { document.querySelector("main").style.width = "" })
  await page.mouse.move(0, 0)
  // The goal is ticked in text ink where it falls on the meter, over the fill or the track.
  const goal = await mount(slo)
  assert.equal((await ink(bar(goal.marks.target, 0.897, 0.903))).color, "#18323c")
  const filled = await ink(bar(goal.marks.target, 0.1, 0.8)), open = await ink(bar(goal.marks.target, 0.93, 0.99))
  assert.ok(filled.color && filled.color !== "#18323c" && open.color === null && open.faint > 40, JSON.stringify([filled, open]))
  // Centered, the lines share the middle of the plot both ways.
  const centered = await mount({ value: 42, label: "Open incidents", align: "center" }, { plot: { width: 400, height: 300 } })
  const middle = centered.marks.value.top + centered.marks.value.height / 2
  assert.ok(middle > 150 && middle < 175, "the number sits just below the middle, under its label: " + middle)
  assert.deepEqual(centered.sizes.map(([text, size]) => [text, Math.round(size * 100) / 100]), [["Open incidents", 18.57], ["42", 62.86]])
  // A long reading shrinks to its room instead of running off the plot.
  const long = await mount({ value: 123456789012.34, format: "currency", comparison: { value: 1, label: "the same quarter of the previous fiscal year, restated" } })
  const [number, change] = long.sizes
  assert.ok(number[1] < 44 && number[1] > 20 && change[1] < 13 && change[1] >= 6, JSON.stringify(long.sizes))
  const edge = await ink([272, 0, 8, long.box[1]])
  assert.equal(edge.share, 0, "no ink reaches the right edge")
  console.log(browserEngine + " read one number with its change, target, meter and zones in ink and in words, replaced it without remounting, and checked themes, resizing, hover, keys, an empty reading and refusals.")
}, pkg, [], { deviceScaleFactor: 2 })
