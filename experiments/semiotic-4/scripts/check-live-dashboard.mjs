import { connectionHistory } from "../examples/connection-history.mjs"
import { annotatedTrend } from "../examples/annotated-trend.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

const [feeds, host, communication] = process.argv.slice(2)
const scope = "@semiotic-experiment/"
const extras = [
  ["static-host", host],
  ["communication", communication],
  ["chart-feeds", feeds, "/linked"]
].map(([name, tarball, path = ""]) => ({ name: scope + name, specifier: scope + name + path, tarball }))

async function bins(page) {
  const request = {
    scope: "returns",
    revision: 1,
    idField: "id",
    data: [
      { id: 1, day: 1, items: 2, usd: 10, shop: "A" },
      { id: "1", day: 2, items: 1, usd: 0, shop: "A" },
      { id: "pending", day: 2, items: 1, usd: null },
      { id: "refund", day: 3, items: 2, usd: -5, shop: "B" }
    ],
    views: {
      Shops: {
        chart: "heatmap",
        unit: "orders",
        xField: "day",
        x: { start: 0.25, step: 0.75, bins: 3 },
        yField: "shop",
        y: { categories: ["A", "B"] },
        aggregation: "count"
      },
      Days: { chart: "histogram", unit: "orders", xField: "day", x: { bins: 2 } },
      Stores: {
        chart: "histogram",
        unit: "USD",
        xField: "day",
        x: { bins: 3, step: 1 },
        categoryField: "shop",
        valueField: "usd"
      },
      Items: {
        chart: "heatmap",
        unit: "USD",
        xField: "day",
        x: { start: 1, step: 1, bins: 3 },
        yField: "items",
        y: { start: 1, step: 1, bins: 2 },
        valueField: "usd",
        aggregation: "mean"
      }
    }
  }
  const native = (request) =>
    JSON.parse(
      execFileSync("target/release/semiotic4-static", ["bin-trace"], { input: JSON.stringify(request) })
    )
  await page.evaluate(async () => {
    const { createBinDashboard } = await import("@semiotic-experiment/chart-feeds/linked")
    window.dash = createBinDashboard(document.querySelector("main"))
  })
  for (const revision of [1, 2, 3]) {
    request.revision = revision
    if (revision === 2) request.data[0].day = 3
    if (revision === 3) request.views.Days.x.bins = 4
    const actual = await page.evaluate(async (request) => {
      const operation = window.dash.replace(request)
      request.data[0].day = 100
      const next = await operation
      const copy = next.snapshot()
      const id = copy.views.Items.inputs[0].markId
      const ids = next.recordsOf("Items", id)
      if (window.bins) {
        let stale = false
        try {
          window.bins.recordsOf("Items", id)
        } catch {
          stale = true
        }
        if (!stale) throw Error("Retired record still readable")
      }
      window.bins = next
      next.links.pin({ view: "Items", id })
      if (JSON.stringify(next.links.state().highlight.members) !== JSON.stringify(ids))
        throw Error("Link differs from trace")
      next.links.pin(null)
      copy.views.Items.inputs.length = 0
      return next.snapshot()
    }, request)
    assert.deepEqual(actual, native(request))
    assert.equal(actual.views.Items.inputs[1].value, 0)
    assert.equal(actual.views.Items.inputs[2].omission, "missingValue")
    assert.deepEqual(
      actual.views.Items.groups.find((g) => g.sourceIds.includes(1)).sourceIds,
      revision === 1 ? [1] : [1, "refund"]
    )
  }
  const days = page.locator('[data-panel="Days"]')
  const bar = await hoverCanvasReading(days, /count/i)
  assert.match(bar, /day/i)
  await page.mouse.move(0, 0)
  await days.getByRole("tooltip").waitFor({ state: "hidden" })
  await page.evaluate(async (request) => {
    for (const invalid of [request, { ...request, revision: 4, data: [...request.data, request.data[0]] }]) {
      let refused = false
      try {
        await window.dash.replace(invalid)
      } catch {
        refused = true
      }
      if (!refused || window.bins.snapshot().revision !== 3) throw Error("Failed stage replaced the source")
    }
    window.bins.links.suspend()
    window.bins.views.Items.chart.reset(request.data)
    let stale = false
    try {
      window.bins.snapshot()
    } catch {
      stale = true
    }
    if (!stale) throw Error("Accepted one independent reset")
    window.dash.dispose()
  }, request)
  console.log("Matched native and mounted bin traces before and after correction and rebinning")
}

async function windows(page) {
  for (const renderer of ["canvas", "svg"]) {
    await page.evaluate(async (renderer) => {
      const { mountLine, createLineReplay } = await import("@semiotic-experiment/static-host")
      const { traceWindows } = await import("@semiotic-experiment/communication")
      const stream = "calls",
        root = document.querySelector("main")
      const setup = {
        series: ["North", "South"],
        seriesField: "region",
        animation: false,
        eventTime: { lateness: 2 },
        aggregate: { size: 10, retain: 2, contributors: true, stat: "sum" }
      }
      const rows = [
        ["a", "North", 2, 3],
        ["b", "South", 1, 9],
        ["c", "South", 11, 0],
        ["gap", "North", 12, null],
        ["late", "South", 3, 5],
        ["next", "North", 21, 7],
        ["end", "South", 22, 4]
      ].map(([id, region, x, y]) => ({ id, region, x, y }))
      const replay = async (resume) => {
        const chart = mountLine(root, setup, { renderer })
        try {
          const reader = await createLineReplay(chart, stream, resume)
          const send = (offset, rows, op = "push") => reader.apply({ stream, offset, rows, op })
          await send(1, rows.slice(0, 5))
          const state = async () => (await chart.push([])).scene
          const initial = await state()
          const trace = (data, scene) =>
            traceWindows(data, {
              series: "region",
              time: "x",
              value: "y",
              scene,
              revision: 1,
              unit: "calls",
              aggregate: "sum",
              lateness: 2
            })
          const original = trace(rows.slice(0, 5), initial)
          if (original.inputs[4].omission !== "late" || initial.ingestion.held !== 2)
            throw Error("Late/held disagreement")
          let refused = false
          try {
            await send(2, [{ ...rows[0], x: 40 }])
          } catch {
            refused = true
          }
          if (!refused || JSON.stringify(initial) !== JSON.stringify(await state()))
            throw Error("Duplicate was not atomic")
          await send(2, rows.slice(5))
          await reader.apply({ stream, offset: 3, op: "flush" })
          const shown = await state()
          const reduced = trace(rows, shown)
          if (
            reduced.groups.length !== 3 ||
            reduced.inputs[0].omission !== "noWindow" ||
            reduced.inputs[2].value !== 0 ||
            reduced.inputs[3].omission !== "missingValue" ||
            shown.rows[0].y !== null
          )
            throw Error("Eviction lost a gap or a zero")
          let mismatch = false
          try {
            trace(
              rows.map((r) => (r.id === "end" ? { ...r, region: "North" } : r)),
              shown
            )
          } catch {
            mismatch = true
          }
          if (!mismatch) throw Error("Wrong series accepted")
          if (!resume) chart.select("window:20:South")
          const checkpoint = reader.checkpoint()
          if (!checkpoint.selected) throw Error("Lost selected window")
          await send(
            4,
            rows.filter((row) => row.region === "South"),
            "replace"
          )
          await reader.apply({ stream, offset: 5, op: "flush" })
          const hidden = await state()
          if (hidden.rows.some((row) => row.series !== "South"))
            throw Error("Hidden series still contributed")
          return { checkpoint, shown, hidden, reduced }
        } finally {
          chart.dispose()
        }
      }
      const first = await replay()
      if (JSON.stringify(first) !== JSON.stringify(await replay(first.checkpoint)))
        throw Error("Cold replay changed windows")
    }, renderer)
  }
  console.log("Replayed series, omissions, duplicate refusal, selection and hidden series in Canvas and SVG")
}

async function totals(page) {
  await page.evaluate(async () => {
    const { loadContinuity } = await import("@semiotic-experiment/static-host")
    const { mountStackedBar } = await import("@semiotic-experiment/chart-feeds")
    const { linkCharts } = await import("@semiotic-experiment/chart-feeds/linked")
    const { traceRecords, readTrace } = await import("@semiotic-experiment/communication")
    const ledger = [
      { id: "free", kind: "Gift", usd: 0 },
      { id: "pending", kind: "Gift", usd: null },
      { id: "promo", kind: "Voucher", usd: 0 },
      { id: "sale", kind: "Sale", usd: 8 },
      { id: "refund", kind: "Sale", usd: -3 }
    ]
    const host = document.querySelector("main")
    for (const aggregate of ["mean", "median", "min", "max"]) {
      const trace = traceRecords(ledger, { by: "kind", aggregate, unit: "USD", value: "usd", revision: 3 })
      const reader = readTrace(trace)
      const chart = await mountStackedBar(host, {
        animation: false,
        data: {
          series: trace.groups.map((g) => g.markId),
          rows: [{ id: "Today", values: trace.groups.map((g) => g.value) }]
        }
      })
      let linked
      try {
        let refused = false
        try {
          linked = await linkCharts("sales", { totals: { chart } })
        } catch (e) {
          refused = /contributors/.test(e.message)
        }
        if (!refused) throw Error("Untraced equal totals were silently linked")
        const rows = chart.semanticScene().table.rows
        const mapping = new Map(rows.map((r, i) => [r.id, trace.groups[i].markId]))
        const mappingOptions = { members: (r) => [mapping.get(r.id)], records: reader.recordsOf }
        const continuity = await loadContinuity("sales")
        try {
          const frame = await continuity.read(chart, mappingOptions)
          if (frame.pin(rows[0].id).members.join() !== "free") throw Error("Reader lost the measured zero")
        } finally {
          continuity.dispose()
        }
        linked = await linkCharts("sales", { totals: { chart, ...mappingOptions } })
        const records = linked.reading()
        const expected = [["free"], ["promo"], ["sale", "refund"]]
        rows.forEach(({ id }, i) => {
          if (JSON.stringify(records.members("totals", id)) !== JSON.stringify(expected[i]))
            throw Error(
              "Wrong membership for " +
                aggregate +
                " " +
                JSON.stringify([rows[i], records.members("totals", id)])
            )
        })
        if (reader.follow("pending").reason !== "missingValue") throw Error("Omission became zero")
      } finally {
        linked?.dispose()
        chart.dispose()
      }
    }
  })
  console.log("Verified explicit membership for means, medians, minima, maxima and equal zeros")
}

async function trends(page) {
  await page.addScriptTag({ content: "window.trendDemo = " + annotatedTrend.toString() })
  for (const renderer of ["canvas", "svg"]) {
    const before = await page.evaluate(async (renderer) => {
      const charts = await import("@semiotic-experiment/chart-feeds")
      const story = (window.story = await window.trendDemo(
        document.querySelector("main"),
        document.querySelector("aside"),
        charts,
        renderer
      ))
      const svg = story.origin.toSVG()
      if (svg !== (await charts.renderPlot(story.request)).svg) throw Error("Summary export changed")
      return { svg, scene: story.origin.semanticScene(), members: story.origin.contributorFrame() }
    }, renderer)
    assert.match(before.svg, /Second shift/)
    assert.match(before.svg, /bf4b17/i)
    assert.deepEqual(before.members.marks[0].members, ["h0", "h1", "h2", "h3", "h4", "h5"])
    const plot = page.locator("main [tabindex='0']").first()
    const tip = page.locator("main [role=tooltip]")
    const hover = async () => {
      await page.mouse.move(0, 0)
      await plot.scrollIntoViewIfNeeded()
      const b = await plot.boundingBox()
      await page.mouse.move(b.x + b.width * 0.12, b.y + b.height * 0.18)
      await tip.waitFor({ state: "visible", timeout: 2000 })
      assert.match(await tip.innerText(), /Dock throughput.*Second shift/)
      const bounds = await tip.boundingBox()
      assert.ok(bounds.y >= 0 && bounds.y <= b.y + b.height + 10)
      await page.mouse.move(0, 0)
      await tip.waitFor({ state: "hidden", timeout: 2000 })
    }
    await hover()
    const detail = await page.evaluate(async () => {
      const charts = await import("@semiotic-experiment/chart-feeds")
      const chart = await window.story.open()
      const svg = chart.toSVG()
      if (svg !== (await charts.renderPlot(window.story.trend.request())).svg)
        throw Error("Detail export changed")
      return { svg, selected: chart.state().selected.id, evidence: chart.contributorFrame() }
    })
    assert.match(detail.svg, /Second shift/)
    assert.match(detail.svg, /bf4b17/i)
    await page.locator("aside summary").click()
    await page.locator("aside tbody tr").first().waitFor()
    assert.match(await page.locator("aside tbody").innerText(), /Second shift/)
    assert.equal(detail.selected, "h3")
    assert.deepEqual(
      detail.evidence.marks.flatMap((m) => m.members),
      before.members.marks[0].members
    )
    const after = await page.evaluate(() => {
      const { origin, back } = window.story
      if (!back() || !document.querySelector("main").contains(document.activeElement))
        throw Error("Lost parent focus")
      return {
        svg: origin.toSVG(),
        scene: origin.semanticScene(),
        selected: origin.state().selected.id,
        members: origin.contributorFrame()
      }
    })
    assert.deepEqual(after, { ...before, selected: "dock" })
    await page.keyboard.press("Escape")
    await hover()
    await page.evaluate(async () => {
      const s = window.story
      await s.open()
      s.origin.reset(s.request.data)
      if (s.back()) throw Error("Stale return to reused ID")
      await s.open()
      s.origin.dispose()
      if (s.back() || s.back()) throw Error("Returned focus to an unmounted trend")
      if (document.querySelector("aside [tabindex='0']")) throw Error("Leaked detail chart")
      s.dispose()
    })
  }
  console.log(
    "Preserved annotated trend geometry, selection, hit area, contributors, accessible text and standalone SVG"
  )
}

await withPackedBrowser(
  feeds,
  async ({ page }) => {
    await bins(page)
    await windows(page)
    await page.addScriptTag({ content: "window.historyExample = " + connectionHistory.toString() })
    const steps = await page.evaluate(async () => {
      const charts = await import("@semiotic-experiment/chart-feeds")
      const { createLinkedDashboard } = await import("@semiotic-experiment/chart-feeds/linked")
      const history = (window.historyDemo = window.historyExample(
        document.querySelector("main"),
        charts,
        createLinkedDashboard
      ))
      return [await history.start(), await history.correct()]
    })
    const [start, correction] = steps
    assert.equal(correction.rows[0].value, 11)
    assert.deepEqual(correction.pin.members, ["P17"])
    for (const [id, mark] of Object.entries(correction.marks)) {
      assert.ok(mark.members.includes("P17") && Number.isFinite(mark.distance) && mark.distance > 1, id)
      if (id === "bars") assert.notEqual(mark.mark, start.marks[id].mark)
      else assert.equal(mark.mark, start.marks[id].mark)
    }
    console.log("Corrected transfer", correction.marks)
    const flow = page.locator('[data-panel="flow"]')
    await hoverCanvasReading(flow, /P17.*Oakland.*Chicago/)
    await page.mouse.move(0, 0)
    await flow.getByRole("tooltip").waitFor({ state: "hidden" })
    await hoverCanvasReading(page.locator('[data-panel="map"]'), /Oakland.*Chicago/)
    const [full, evicted] = await page.evaluate(async () => {
      const story = window.historyDemo
      try {
        return [await story.append(), await story.append()]
      } finally {
        story.dispose()
      }
    })
    assert.equal(full.rows.length, 4)
    assert.deepEqual(full.pin.members, ["P17"])
    assert.equal(evicted.pin, null)
    assert.deepEqual(evicted.marks, {})
    assert.deepEqual(
      evicted.rows.map((r) => r.id),
      ["P18", "P19", "P20", "P21"]
    )
    await totals(page)
    await trends(page)
  },
  scope + "chart-feeds",
  extras
)
