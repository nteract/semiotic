// A calendar has to put each reading on the right day, and to keep a day that
// measured zero apart from a day nobody measured.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { calendarView } from "../packages/layout-feed/calendar-view.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const view = (data, options) => calendarView({ data, date: "at", value: "n", ...options })
const days = result => result.request.data.map(row => [row.day, row.value])

// The same instant is a different day in two zones, whatever zone this machine is in.
const late = [{ at: "2028-03-01T04:30:00Z", n: 5 }]
assert.deepEqual(days(view(late, { timeZone: "UTC" })), [["2028-03-01", 5]])
assert.deepEqual(days(view(late, { timeZone: "America/New_York" })), [["2028-02-29", 5]])
assert.deepEqual(days(view([{ at: Date.parse(late[0].at), n: 5 }], { timeZone: "America/New_York" })), [["2028-02-29", 5]])
assert.deepEqual(days(view([{ at: new Date(late[0].at), n: 5 }], { timeZone: "Asia/Tokyo" })), [["2028-03-01", 5]])
// A written date is already a day. A zone does not move it.
assert.deepEqual(days(view([{ at: "2028-03-01", n: 5 }], { timeZone: "America/New_York" })), [["2028-03-01", 5]])
// Days of 23 and 25 hours each stay one day.
for (const [day, from, hours] of [["2028-03-12", "2028-03-12T05:00:00Z", 23], ["2028-11-05", "2028-11-05T04:00:00Z", 25]]) {
  const hourly = Array.from({ length: hours + 1 }, (_, i) => ({ at: Date.parse(from) + i * 3600000, n: 1 }))
  assert.deepEqual(days(view(hourly, { timeZone: "America/New_York", aggregate: "count" })).map(([, n]) => n), [hours, 1], day)
}
assert.deepEqual(days(view([{ at: "2028-01-01", n: 2 }, { at: "2028-01-01", n: 4 }], { aggregate: "mean" })), [["2028-01-01", 3]])
const dense = Array(150000).fill({ at: "2028-01-01", n: Number.MAX_VALUE })
assert.deepEqual(days(view(dense, { aggregate: "mean" })), [["2028-01-01", Number.MAX_VALUE]])
const wide = view([-1e308, 0, 1e308, 1e308].map((n, i) => ({ at: "2028-01-0" + Math.min(3, i + 1), n })), { aggregate: "mean" }).request
assert.deepEqual(wide.data.map(row => wide.mark(row, { x: 10, y: 10, plot: wide.plot }).opacity), [0.15, 0.575, 1])
assert.deepEqual(wide.background({ plot: wide.plot }).filter(mark => mark.shape === "rect").map(mark => mark.opacity),
  [0, 0.25, 0.5, 0.75, 1].map(t => 0.15 + 0.85 * t))
const gaps = view([{ at: "2028-02-27", n: 0 }, { at: "2028-02-28", n: null }, { at: "2028-03-02", n: 3 }], { from: "2028-02-26" })
assert.deepEqual(days(gaps), [["2028-02-27", 0], ["2028-03-02", 3]])
assert.deepEqual(gaps.missing, ["2028-02-26", "2028-02-28", "2028-02-29", "2028-03-01"])
assert.equal(gaps.request.description, "4 of 6 days have no reading.")
assert.deepEqual(days(view([{ at: "1969-12-31", n: 1 }, { at: "1970-01-01", n: 2 }])), [["1969-12-31", 1], ["1970-01-01", 2]])
const refused = (data, options, reason) => assert.throws(() => view(data, options), reason)
refused(late, {}, /needs a timeZone/)
refused([{ at: "2028-03-01T04:30:00", n: 5 }], { timeZone: "UTC" }, /with its offset/)
refused([{ at: "3/1/2028", n: 5 }], { timeZone: "UTC" }, /with its offset/)
refused([{ at: "2027-02-29", n: 5 }], {}, /2027-02-29 is not a date/)
refused([{ at: "2027-02-29T12:00:00Z", n: 5 }], { timeZone: "UTC" }, /2027-02-29 is not a date/)
refused([{ at: 253402300800000, n: 5 }], { timeZone: "UTC" }, /9999/)
refused(late, { timeZone: "Mars/Olympus" }, RangeError)
refused([{ at: "2028-01-01", n: 1 }, { at: "2028-01-01", n: 2 }], {}, /several readings/)
refused([{ at: "2028-01-01", n: "7" }], {}, /finite n in row 0/)
refused([{ at: "2028-01-01", n: 1 }], { from: "2028-01-02" }, /cover every reading/)
refused([], { from: "2028-01-02", to: "2028-01-01" }, /cover every reading/)
refused([{ at: "2028-01-01", n: 9 }], { extent: [0, 5] }, /covers every day/)
refused([{ at: "2020-01-01", n: 1 }, { at: "2028-01-01", n: 2 }], {}, /day limit/)
refused([], { weekStart: 7 }, /weekStart/)
refused([], { year: 2028 }, /Unknown calendar option year/)
refused([{ at: "2028-01-01", n: 1, k: "a" }, { at: "2028-01-02", n: 1, k: "a" }], { id: "k" }, /distinct string id/)

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { calendarView, mountPlot } from "${pkg}"
      declare const host: HTMLElement
      const visits = [{ day: "2028-01-01", count: 3, clinic: "North" }]
      const view = calendarView({ data: visits, date: "day", value: "count", weekStart: 1 })
      await mountPlot(host, { ...view.request, title: "Visits by day", theme: "dark" })
      const missing: string[] = view.missing
      // @ts-expect-error The field has to be one the rows hold.
      calendarView({ data: visits, date: "date", value: "count" })
      // @ts-expect-error Weeks start on one of seven days.
      calendarView({ data: visits, date: "day", value: "count", weekStart: 9 })
      void missing
    `)
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--strict", "--noEmit",
      "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  for (const weekStart of [0, 1]) {
    const drawn = await page.evaluate(async ({ pkg, weekStart }) => {
      const feeds = await import(pkg), main = document.querySelector("main")
      window.chart?.dispose()
      const data = Array.from({ length: 60 }, (_, i) => ({ id: "row" + i, at: new Date(Date.UTC(2028, 0, 20 + i)).toISOString().slice(0, 10), n: i % 5 ? i : 0 }))
        .filter((_, i) => i !== 30)
      const view = feeds.calendarView({ data, date: "at", value: "n", id: "id", weekStart })
      const chart = window.chart = await feeds.mountPlot(main, { ...view.request, title: "Visits by day" })
      main.querySelector("details").open = true
      return { rows: chart.semanticScene().table.rows.map(({ id, shape }) => [id, shape]), missing: view.missing,
        head: Array.from(main.querySelectorAll("thead th"), th => th.innerText), first: Array.from(main.querySelector("tbody tr").cells, cell => cell.innerText),
        members: chart.contributorFrame().marks.find(mark => mark.id === "2028-02-01").members, box: chart.sizes.box }
    }, { pkg, weekStart })
    assert.deepEqual(drawn.missing, ["2028-02-19"])
    assert.deepEqual(drawn.head, ["Reading", "Day", "n"])
    assert.deepEqual(drawn.first, ["Thu, Jan 20, 2028", "2028-01-20", "0"])
    assert.deepEqual(drawn.members, ["row12"])
    // Same weekday, same row. Same week, same column. Read from JavaScript's own calendar.
    const at = Object.fromEntries(drawn.rows.map(([id, { x, y }]) => [id, [x, y]]))
    const row = {}, column = {}
    for (const [id, [x, y]] of Object.entries(at)) {
      const date = new Date(id + "T00:00:00Z"), slot = (date.getUTCDay() - weekStart + 7) % 7
      const week = (date - slot * 86400000) / 604800000
      assert.ok(Math.abs((row[slot] ??= y) - y) < 1e-6 && Math.abs((column[week] ??= x) - x) < 1e-6, id)
    }
    const increasing = object => Object.entries(object).sort(([a], [b]) => a - b).every(([, n], i, all) => !i || n > all[i - 1][1])
    assert.ok(increasing(row) && increasing(column) && Object.keys(row).length === 7)
    // Zero is painted and an unmeasured day is not. Read the middle of each square.
    const ink = await page.evaluate(({ zero, most, gap }) => {
      const canvas = document.querySelector("main canvas"), [width, height] = window.chart.sizes.box, context = canvas.getContext("2d")
      return [zero, most, gap].map(([x, y]) => context.getImageData(Math.round(x * canvas.width / width), Math.round(y * canvas.height / height), 1, 1).data[3])
    }, { zero: middle("2028-01-20"), most: middle("2028-03-19"), gap: gapAt() })
    function middle(id) { const [, shape] = drawn.rows.find(([day]) => day === id); return [shape.x + shape.width / 2, shape.y + shape.height / 2] }
    // The unmeasured Saturday stands one column before the next one.
    function gapAt() { return [middle("2028-02-26")[0] - 14, middle("2028-02-26")[1]] }
    assert.ok(ink[0] > 25 && ink[0] < 60, "zero is light: " + ink[0])
    assert.ok(ink[1] > 250, "the most is solid: " + ink[1])
    assert.equal(ink[2], 0, "a day without a reading is empty")
    const tip = page.locator("main").getByRole("tooltip")
    async function over([x, y]) {
      const to = await page.evaluate(([x, y]) => {
        const canvas = document.querySelector("main canvas").getBoundingClientRect(), [width, height] = window.chart.sizes.box
        return [canvas.left + x * canvas.width / width, canvas.top + y * canvas.height / height]
      }, [x, y])
      await page.mouse.move(...to)
    }
    for (const width of ["", "240px"]) {
      await page.evaluate(width => { document.querySelector("main").style.width = width }, width)
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
      await over(middle("2028-02-29"))
      await tip.waitFor()
      assert.equal(await tip.innerText(), "Tue, Feb 29, 2028 · 2028-02-29 · 0")
      await over(gapAt())
      await tip.waitFor({ state: "hidden" })
    }
    await page.evaluate(() => { document.querySelector("main").style.width = "" })
    await page.mouse.move(0, 0)
    await page.getByRole("group", { name: "Visits by day" }).focus()
    await page.keyboard.press("Home")
    await page.keyboard.press("ArrowRight")
    assert.equal(await page.evaluate(() => window.chart.state().focused?.id), "2028-01-21")
    await page.keyboard.press("Escape")
    if (!weekStart) await auditMountedChart(page, "main")
  }
  const empty = await page.evaluate(async pkg => {
    window.chart.dispose()
    const feeds = await import(pkg), status = []
    for (const options of [{}, { from: "2028-01-01", to: "2028-01-31" }]) {
      const view = feeds.calendarView({ data: [], date: "at", value: "n", ...options })
      const chart = await feeds.mountPlot(document.querySelector("main"), view.request)
      status.push([chart.semanticScene().evidence.status, view.missing.length])
      chart.dispose()
    }
    return status
  }, pkg)
  assert.deepEqual(empty, [["empty", 0], ["empty", 31]])
  console.log(browserEngine + " placed 59 days by week and weekday from two week starts, kept zero apart from a missing day, and checked zones, short and long days, hover, resize, keys and refusals.")
}, pkg, [], { deviceScaleFactor: 2 })
