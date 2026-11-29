import "../../test-utils/registerBuiltInXYPlugins"
import "../../test-utils/provideXYTransitionEngine"
import { describe, expect, it, vi } from "vitest"
import { findNearestNode } from "./CanvasHitTester"
import { PipelineStore, type PipelineConfig } from "./PipelineStore"
import type { RectSceneNode } from "./types"
import { xScaleExtension } from "./xScaleExtension"

const layout = { width: 1000, height: 200 }

/** One row per unit of x from 0 to 99, value = x. */
const rows = Array.from({ length: 100 }, (_value, x) => ({ time: x + 0.5, value: x }))

function build(overrides: Partial<PipelineConfig> = {}, data: Array<Record<string, unknown>> = rows) {
  let time = 0
  const store = new PipelineStore({
    chartType: "bar",
    runtimeMode: "bounded",
    windowSize: 10_000,
    windowMode: "sliding",
    arrowOfTime: "right",
    extentPadding: 0,
    timeAccessor: "time",
    valueAccessor: "value",
    xExtent: [0, 100],
    binSize: 10,
    clock: () => time,
    ...overrides
  })
  store.ingest({ inserts: data, bounded: true })
  store.computeScene(layout)
  const bars = () => store.scene.filter((node): node is RectSceneNode => node.type === "rect")
  return {
    store,
    bars,
    /** Advance the frame clock and rebuild, as the frame loop does. */
    frame: (to: number) => {
      time = to
      store.advanceTransition(to)
      store.computeScene(layout)
    }
  }
}

describe("zoned bar charts", () => {
  const zones = [
    { to: 80, label: "Past", weight: 1, minShare: 0 },
    { label: "Forecast", weight: 1, minShare: 0 }
  ]

  it("includes a sample at the last grid edge in the final visible bar and overlay", () => {
    const { store, bars } = build({ xZones: zones }, [{ time: 91, value: 2 }, { time: 100, value: 30 }])
    expect(bars().map(bar => bar.datum)).toEqual([
      expect.objectContaining({ binStart: 90, binEnd: 100, total: 32 })
    ])
    expect(store.scales?.xBins).toEqual([{ start: 90, end: 100, zone: "Forecast", value: 32, count: 2 }])
  })

  it("reuses fixed bins through focus frames and invalidates them after ingestion", () => {
    const value = vi.fn((d: Record<string, unknown>) => Number(d.value))
    const run = build({ xZones: zones, valueAccessor: value, transition: { duration: 300 } })
    const original = run.store.scales!.xBins
    run.store.updateConfig({ xZones: [zones[0], { ...zones[1], focus: true }] })
    value.mockClear()
    for (let now = 16; now < 350; now += 16) run.frame(now)
    expect(value).not.toHaveBeenCalled()
    expect(run.store.scales!.xBins).toBe(original)
    run.store.ingest({ inserts: [{ time: 95, value: 17 }], bounded: true })
    run.frame(400)
    expect(value).toHaveBeenCalled()
    expect(run.store.scales!.xBins).toMatchObject([{ value: 17, count: 1 }])
  })

  it("refreshes the bins for a changed accessor revision, aggregation or bin width", () => {
    let factor = 1
    const run = build({ xZones: zones, valueAccessor: d => factor * d.value }, [
      { time: 91, value: 2 }, { time: 99, value: 4 }
    ])
    factor = 2
    run.store.updateConfig({ accessorRevision: 1 })
    run.frame(1)
    expect(run.store.scales!.xBins).toMatchObject([{ value: 12, count: 2 }])
    run.store.updateConfig({ binAggregation: "mean" })
    run.frame(2)
    expect(run.store.scales!.xBins).toMatchObject([{ value: 6, count: 2 }])
    run.store.updateConfig({ binSize: 5 })
    run.frame(3)
    expect(run.store.scales!.xBins).toMatchObject([{ value: 4, count: 1 }, { value: 8, count: 1 }])
  })

  it("gives each zone its share of the width and reports the layout on the scales", () => {
    const { store } = build({ xZones: zones })
    const scales = store.scales!
    expect(scales.x(80)).toBe(500)
    expect(scales.x(90)).toBe(750)
    expect(scales.x.domain()).toEqual([0, 100])
    expect(scales.xZones?.map((zone) => [zone.label, zone.x, zone.width, zone.binSize])).toEqual([
      ["Past", 0, 500, 10],
      ["Forecast", 500, 500, 10]
    ])
    expect(xScaleExtension(scales.x)?.zones).toBe(scales.xZones)
  })

  it("draws bars at their zone's scale and tags each bin with its zone", () => {
    const { bars } = build({ xZones: zones, barStyle: { gap: 0 } })
    const past = bars().filter((bar) => (bar.datum as { zone?: string }).zone === "Past")
    const forecast = bars().filter((bar) => (bar.datum as { zone?: string }).zone === "Forecast")
    expect(past).toHaveLength(8)
    expect(forecast).toHaveLength(2)
    expect(past[0].w).toBeCloseTo(62.5)
    expect(forecast[0].w).toBeCloseTo(250)
  })

  it("lets a zone override the bin size, and never lets a bin cross a zone edge", () => {
    const { bars } = build({
      xZones: [{ to: 75, label: "Past", weight: 1, minShare: 0 }, { label: "Forecast", weight: 1, minShare: 0, binSize: 5 }],
      barStyle: { gap: 0 }
    })
    const spans = bars().map((bar) => bar.datum as { binStart: number; binEnd: number; zone: string })
    // The bin on the 70–80 grid is cut at the edge; the next zone starts there.
    expect(spans.find((span) => span.binStart === 70)).toMatchObject({ binEnd: 75, zone: "Past" })
    expect(spans.filter((span) => span.zone === "Forecast").map((span) => [span.binStart, span.binEnd]))
      .toEqual([[75, 80], [80, 85], [85, 90], [90, 95], [95, 100]])
  })

  it("joins a bin cut to under half its size with the bin beside it", () => {
    const { bars } = build({
      xZones: [{ to: 73, label: "Past", weight: 1, minShare: 0 }, { label: "Forecast", weight: 1, minShare: 0 }],
      barStyle: { gap: 0 }
    })
    const spans = bars().map((bar) => bar.datum as { binStart: number; binEnd: number; zone: string })
    // [70, 73) joins [60, 70); [73, 80) is 7 of 10 and stays.
    expect(spans.filter((span) => span.zone === "Past").map((span) => [span.binStart, span.binEnd]).slice(-2))
      .toEqual([[50, 60], [60, 73]])
    expect(spans.filter((span) => span.zone === "Forecast").map((span) => [span.binStart, span.binEnd]))
      .toEqual([[73, 80], [80, 90], [90, 100]])
  })

  it("draws a ratio bar as wide as its neighbours in a bin cut or joined at a zone edge", () => {
    const widths = (edge: number) => {
      const { bars } = build({
        xZones: [{ to: edge, label: "Past", weight: 1, minShare: 0 }, { label: "Forecast", weight: 1, minShare: 0 }],
        barStyle: { widthRatio: 0.5 }
      })
      return bars()
        .filter((bar) => (bar.datum as { zone?: string }).zone === "Past")
        .map((bar) => +bar.w.toFixed(3))
    }
    // Cut: [70, 76) of the 70–80 bin. Joined: [60, 73).
    for (const edge of [76, 73]) {
      const past = widths(edge)
      expect(new Set(past).size).toBe(1)
      // Half of a whole bin: 10 units at 500 px per `edge` units.
      expect(past[0]).toBeCloseTo((10 * 500) / edge / 2, 2)
    }
  })

  it("centers a ratio bar on the span its bin covers", () => {
    const { bars } = build({
      xZones: [{ to: 73, label: "Past", weight: 1, minShare: 0 }, { label: "Forecast", weight: 1, minShare: 0 }],
      barStyle: { widthRatio: 0.5 }
    })
    const joined = bars().find((bar) => (bar.datum as { binStart: number }).binStart === 60)!
    const pxPerUnit = 500 / 73
    expect(joined.x + joined.w / 2).toBeCloseTo(((60 + 73) / 2) * pxPerUnit, 3)
  })

  it("ignores zones on a log axis, with one warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { store } = build({ xZones: zones, xScaleType: "log", xExtent: [1, 100] })
    expect(store.scales!.xZones).toBeUndefined()
    expect(warn.mock.calls.some((call) => String(call[0]).includes("xZones"))).toBe(true)
    warn.mockRestore()
  })

  it("leaves a chart with no zones, ladder or mean on the fixed-grid path", () => {
    const { store, bars } = build()
    expect(store.scales!.xZones).toBeUndefined()
    expect(xScaleExtension(store.scales!.x)).toBeUndefined()
    expect(bars()).toHaveLength(10)
    expect(bars()[0]._transitionKey).toBeUndefined()
    expect(bars()[0].datum).not.toHaveProperty("zone")
  })
})

describe("bin size ladders", () => {
  it("picks the smallest size whose bins are at least minBarWidth wide", () => {
    // 1000 px over 100 units: a size-1 bin is 10 px, size 2 is 20 px.
    const { bars } = build({ binSize: [1, 2, 5, 10], minBarWidth: 20 })
    expect((bars()[0].datum as { binEnd: number; binStart: number }).binEnd -
      (bars()[0].datum as { binStart: number }).binStart).toBe(2)
    expect(bars()).toHaveLength(50)
  })

  it("picks per zone from each zone's own width", () => {
    const { store } = build({
      binSize: [1, 2, 5, 10, 20],
      minBarWidth: 50,
      xZones: [{ to: 80, weight: 1, minShare: 0 }, { weight: 1, minShare: 0 }]
    })
    // Zone 0: 500 px over 80 units, so a 10-unit bin is 62.5 px. Zone 1: 500 px
    // over 20 units, so a 2-unit bin is exactly 50 px.
    expect(store.scales!.xZones?.map((zone) => zone.binSize)).toEqual([10, 2])
  })

  it("keeps the size in use while its bins stay near the wanted width", () => {
    const run = build({ binSize: [1, 2, 5, 10], minBarWidth: 20 })
    const size = () => {
      const datum = run.bars()[0].datum as { binStart: number; binEnd: number }
      return datum.binEnd - datum.binStart
    }
    expect(size()).toBe(2)
    // Zoom out a little: size 2 is now 16 px, inside the keep band (≥ 15.6).
    run.store.updateConfig({ xExtent: [0, 125] })
    run.store.computeScene(layout)
    expect(size()).toBe(2)
    // Zoom out further: 8 px is below the band, so the next size up takes over.
    run.store.updateConfig({ xExtent: [0, 250] })
    run.store.computeScene(layout)
    expect(size()).toBe(5)
  })

  it("keys bars by zone, size and grid position, so a new size is a new set of bars", () => {
    const run = build({ binSize: [1, 2, 5, 10], minBarWidth: 20 })
    const keys = () => new Set(run.bars().map((bar) => bar._transitionKey))
    const before = keys()
    expect([...before][0]).toMatch(/^rz:/)
    run.store.updateConfig({ xExtent: [0, 250] })
    run.store.computeScene(layout)
    expect([...keys()].some((key) => before.has(key))).toBe(false)
  })
})

describe("mean aggregation", () => {
  it("draws each bin at the mean of its rows", () => {
    const { bars } = build({ binAggregation: "mean" })
    // Rows 0..9 average 4.5, rows 90..99 average 94.5.
    const totals = bars().map((bar) => (bar.datum as { total: number }).total)
    expect(totals[0]).toBeCloseTo(4.5)
    expect(totals[9]).toBeCloseTo(94.5)
  })

  it("sizes the value axis to the means, not the sums", () => {
    const { store } = build({ binAggregation: "mean" })
    expect(store.scales!.y.domain()[1]).toBeCloseTo(94.5)
    const sums = build()
    expect(sums.store.scales!.y.domain()[1]).toBeCloseTo(945)
  })

  it("stacks category means", () => {
    const stacked = rows.flatMap((row) => [
      { ...row, part: "a" },
      { ...row, value: 10, part: "b" }
    ])
    const { bars } = build({ binAggregation: "mean", categoryAccessor: "part" }, stacked)
    const first = bars().filter((bar) => (bar.datum as { binStart: number }).binStart === 0)
    expect(first.map((bar) => (bar.datum as { categoryValue: number }).categoryValue)).toEqual([4.5, 10])
    expect((first[0].datum as { total: number }).total).toBeCloseTo(14.5)
  })
})

describe("bar geometry", () => {
  it("narrows bars to a share of their bin, centered, within the min and max", () => {
    const ratio = build({ barStyle: { widthRatio: 0.5 } }).bars()[0]
    expect(ratio.w).toBeCloseTo(50)
    expect(ratio.x).toBeCloseTo(25)
    expect(build({ barStyle: { widthRatio: 0.5, maxWidth: 30 } }).bars()[0].w).toBe(30)
    expect(build({ barStyle: { widthRatio: 0.1, minWidth: 40 } }).bars()[0].w).toBe(40)
    // Never wider than the bin.
    expect(build({ barStyle: { widthRatio: 0.5, minWidth: 400 } }).bars()[0].w).toBe(100)
  })

  it("makes a narrowed bar's whole bin column its hover target", () => {
    const { bars, store } = build({ barStyle: { widthRatio: 0.5 } })
    // Bins are 100 px wide; the bars are the middle 50 px of each.
    expect(bars()[3].hitSlot).toEqual([300, 100])
    const hit = (px: number, py: number) => findNearestNode(store.scene, px, py)?.node
    // In the gap beside a bar, and far above a short one.
    expect(hit(305, 190)).toBe(bars()[3])
    expect(hit(395, 5)).toBe(bars()[3])
    expect(hit(405, 5)).toBe(bars()[4])
    // On the bar itself the hit is exact.
    expect(findNearestNode(store.scene, 350, 195)?.distance).toBe(0)
  })

  it("picks the stacked segment level with the pointer, else the nearest", () => {
    const stacked = rows.flatMap((row) => [{ ...row, value: 40, part: "a" }, { ...row, value: 40, part: "b" }])
    const { bars, store } = build(
      { categoryAccessor: "part", barStyle: { widthRatio: 0.5 }, binAggregation: "mean", yExtent: [0, 100] },
      stacked
    )
    const column = bars().filter((bar) => (bar.datum as { binStart: number }).binStart === 30)
    const [lower, upper] = column
    const beside = 305
    expect(findNearestNode(store.scene, beside, lower.y + lower.h / 2)?.node).toBe(lower)
    expect(findNearestNode(store.scene, beside, upper.y + upper.h / 2)?.node).toBe(upper)
    // Above the stack: the top segment.
    expect(findNearestNode(store.scene, beside, 2)?.node).toBe(upper)
  })

  it("leaves full-width bars with their exact hover target", () => {
    const { bars, store } = build()
    expect(bars()[3].hitSlot).toBeUndefined()
    // Above a bar is not on it.
    expect(findNearestNode(store.scene, 350, 5)).toBeNull()
  })

  it("keeps the default one-pixel gap when no ratio is set", () => {
    const bar = build().bars()[0]
    expect(bar.w).toBe(99)
    expect(bar.x).toBe(0.5)
  })

  it("rounds the end away from the baseline", () => {
    const up = build({ barStyle: { roundedTop: 8 } }).bars()[5]
    expect([up.roundedTop, up.roundedEdge]).toEqual([8, "top"])
    const down = build({ barStyle: { roundedTop: 8 }, invertY: true }).bars()[5]
    expect(down.roundedEdge).toBe("bottom")
    expect(build().bars()[5].roundedTop).toBeUndefined()
  })

  it("rounds only the outermost segment of a stack", () => {
    const stacked = rows.flatMap((row) => [{ ...row, part: "a" }, { ...row, value: 10, part: "b" }])
    const { bars } = build({ categoryAccessor: "part", barStyle: { roundedTop: 6 } }, stacked)
    const column = bars().filter((bar) => (bar.datum as { binStart: number }).binStart === 50)
    expect(column.map((bar) => bar.roundedTop)).toEqual([undefined, 6])
  })
})

describe("zone easing", () => {
  const rest = [{ to: 80, weight: 1, minShare: 0 }, { weight: 1, minShare: 0 }]
  const focused = [{ to: 80, weight: 1, minShare: 0 }, { weight: 1, minShare: 0, focus: 0.8 }]
  const edge = (store: PipelineStore) => store.scales!.x(80)

  it("eases to a new layout over the transition duration, and asks for frames while it does", () => {
    const run = build({ xZones: rest, transition: { duration: 400, easing: "linear" } })
    expect(edge(run.store)).toBe(500)
    expect(run.store.scalePlanAnimating).toBe(false)

    run.store.updateConfig({ xZones: focused })
    run.frame(0)
    expect(edge(run.store)).toBe(500)
    expect(run.store.scalePlanAnimating).toBe(true)

    run.frame(200)
    expect(edge(run.store)).toBeCloseTo(350)
    expect(run.store.scalePlanAnimating).toBe(true)

    run.frame(400)
    expect(edge(run.store)).toBeCloseTo(200)
    expect(run.store.scalePlanAnimating).toBe(false)
  })

  it("snaps when the chart has no transition", () => {
    const run = build({ xZones: rest })
    run.store.updateConfig({ xZones: focused })
    run.store.computeScene(layout)
    expect(edge(run.store)).toBeCloseTo(200)
    expect(run.store.scalePlanAnimating).toBe(false)
  })

  it("finishes at once when the frame reports a far-future time, as it does under reduced motion", () => {
    const run = build({ xZones: rest, transition: { duration: 400 } })
    run.store.updateConfig({ xZones: focused })
    run.store.advanceTransition(1e6)
    run.store.computeScene(layout)
    expect(edge(run.store)).toBeCloseTo(200)
    expect(run.store.scalePlanAnimating).toBe(false)
  })

  it("follows a drifting extent without easing", () => {
    const run = build({ xZones: [{ to: 80 }, {}], transition: { duration: 400 } })
    run.store.updateConfig({ xExtent: [20, 100] })
    run.frame(0)
    expect(run.store.scalePlanAnimating).toBe(false)
  })

  it("moves bars with the easing scale instead of chasing it", () => {
    const run = build({ xZones: rest, transition: { duration: 400, easing: "linear" }, barStyle: { gap: 0 } })
    run.store.updateConfig({ xZones: focused })
    run.frame(0)
    run.frame(200)
    const bar = run.bars().find((node) => (node.datum as { binStart: number }).binStart === 70)!
    // The bar ends exactly at the zone edge the scale currently draws.
    expect(bar.x + bar.w).toBeCloseTo(edge(run.store))
  })
})
