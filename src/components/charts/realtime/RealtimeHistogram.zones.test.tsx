import React from "react"
import { render, waitFor } from "@testing-library/react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { renderChart, renderChartWithEvidence } from "../../server/renderToStaticSVG"
import { RealtimeHistogram, TemporalHistogram } from "./RealtimeHistogram"
import { histogramBarGeometry, histogramFrameProps } from "./temporalHistogramConfig"
import { TooltipProvider } from "../../store/TooltipStore"
import { setupCanvasMock } from "../../../test-utils/canvasMock"
import type { RealtimeFrameHandle } from "../../realtime/types"
import type { ResolvedXBin, ResolvedXZone, XZone } from "../../stream/xZoneTypes"

interface HistogramHandle extends RealtimeFrameHandle {
  getScales(): {
    x: ((value: number) => number) & { domain(): number[] }
    y: { domain(): number[] }
    xZones?: ResolvedXZone[]
    xBins?: ResolvedXBin[]
  }
}

// One reading every 10 units for 600 units: 60 rows, value = 100 in the first
// half and 300 in the second.
const readings = Array.from({ length: 60 }, (_unused, i) => ({ time: i * 10, value: i < 30 ? 100 : 300 }))

const zones: XZone[] = [
  { to: 300, label: "Earlier", weight: 1, minShare: 0 },
  { to: 500, label: "Recent", weight: 1, minShare: 0 },
  { label: "Ahead", weight: 2, minShare: 0 }
]

const base = {
  data: readings,
  timeExtent: [0, 600] as [number, number],
  width: 500,
  height: 240,
  margin: { top: 20, right: 20, bottom: 30, left: 80 },
  extentPadding: 0
}

async function mount(props: Partial<React.ComponentProps<typeof RealtimeHistogram>>) {
  const ref = React.createRef<HistogramHandle>()
  const view = render(
    <TooltipProvider>
      <RealtimeHistogram ref={ref} binSize={100} {...base} {...props} />
    </TooltipProvider>
  )
  await waitFor(() => expect(ref.current?.getScales()?.y).toBeTruthy())
  return { ref, scales: () => ref.current!.getScales(), view }
}

describe("histogram bar geometry helpers", () => {
  it("maps barWidth and roundedTop onto the frame's bar style", () => {
    expect(histogramBarGeometry({})).toEqual({})
    expect(histogramBarGeometry({ barWidth: 0.62, roundedTop: 8 })).toEqual({ widthRatio: 0.62, roundedTop: 8 })
    expect(histogramBarGeometry({ barWidth: { ratio: 0.62, min: 6, max: 30 } })).toEqual({
      widthRatio: 0.62, minWidth: 6, maxWidth: 30
    })
  })

  it("treats pixel limits alone as limits on a full-width bar, and clamps the ratio", () => {
    expect(histogramBarGeometry({ barWidth: { max: 24 } })).toEqual({ widthRatio: 1, maxWidth: 24 })
    expect(histogramBarGeometry({ barWidth: 4 })).toEqual({ widthRatio: 1 })
  })

  it("ignores values that are not positive numbers", () => {
    expect(histogramBarGeometry({ barWidth: 0, roundedTop: -2 })).toEqual({})
    expect(histogramBarGeometry({ barWidth: "wide", roundedTop: "8" })).toEqual({})
  })

  it("drops the frame props the histogram owns", () => {
    const passed = histogramFrameProps({ chartType: "line", binSize: 5, xZones: [], xScaleType: "time", title: "kept" })
    expect(passed).toEqual({ xScaleType: "time", title: "kept" })
    expect(histogramFrameProps(undefined)).toEqual({})
  })
})

describe("RealtimeHistogram mean aggregation", () => {
  let cleanup: () => void
  beforeEach(() => { cleanup = setupCanvasMock() })
  afterEach(() => { cleanup() })

  it("averages the rows of each bin", async () => {
    const { scales } = await mount({ aggregation: "mean" })
    // Ten rows per bin: a sum would top out at 3000.
    expect(scales().y.domain()).toEqual([0, 300])
  })

  it("sums by default", async () => {
    const { scales } = await mount({})
    expect(scales().y.domain()).toEqual([0, 3000])
  })

  it("matches on both server paths", () => {
    const props = { ...base, binSize: 100, aggregation: "mean" as const, valueExtent: [0, 300] as [number, number] }
    const evidence = renderChartWithEvidence("TemporalHistogram", props).evidence
    expect(evidence.markCountByType.rect).toBe(6)
    // A mean of 300 fills the plot height; a sum of 3000 would overflow it.
    const svg = renderChart("TemporalHistogram", props)
    const html = renderToStaticMarkup(<TemporalHistogram {...props} />)
    for (const markup of [svg, html]) expect(markup).toContain('height="190"')
  })
})

describe("RealtimeHistogram ladder bin sizes", () => {
  let cleanup: () => void
  beforeEach(() => { cleanup = setupCanvasMock() })
  afterEach(() => { cleanup() })

  // The plot is 400 px wide over 600 units, so a bin of n units is n * 2/3 px.
  it("uses the smallest size whose bins are at least minBarWidth wide", () => {
    const count = (minBarWidth: number) => renderChartWithEvidence("TemporalHistogram", {
      ...base, binSize: [10, 20, 50, 100, 200], minBarWidth
    }).evidence.markCountByType.rect
    expect(count(20)).toBe(12) // 50 units = 33 px
    expect(count(60)).toBe(6) // 100 units = 67 px
    expect(count(120)).toBe(3) // 200 units = 133 px
  })

  it("defaults minBarWidth to 20 px", () => {
    const evidence = renderChartWithEvidence("TemporalHistogram", { ...base, binSize: [10, 20, 50, 100] }).evidence
    expect(evidence.markCountByType.rect).toBe(12)
  })

  it("draws the same bins on the client", async () => {
    const { scales } = await mount({ binSize: [10, 20, 50, 100], aggregation: "mean" })
    expect(scales().y.domain()).toEqual([0, 300])
  })
})

describe("RealtimeHistogram xZones", () => {
  let cleanup: () => void
  beforeEach(() => { cleanup = setupCanvasMock() })
  afterEach(() => { cleanup() })

  it("lays zones out by weight and reports them on the scales", async () => {
    const { scales } = await mount({ xZones: zones })
    const laidOut = scales().xZones!
    expect(laidOut.map((zone) => [zone.label, zone.from, zone.to, zone.share])).toEqual([
      ["Earlier", 0, 300, 0.25],
      ["Recent", 300, 500, 0.25],
      ["Ahead", 500, 600, 0.5]
    ])
    expect(laidOut.map((zone) => [zone.x, zone.width])).toEqual([[0, 100], [100, 100], [200, 200]])
    // The scale is piecewise: each boundary sits at its zone's edge.
    expect(scales().x(300)).toBe(100)
    expect(scales().x(500)).toBe(200)
    expect(scales().x(550)).toBe(300)
    expect(scales().x.domain()).toEqual([0, 600])
  })

  it("bins each zone at its own size and tags bins with their zone", () => {
    const { evidence } = renderChartWithEvidence("TemporalHistogram", {
      ...base,
      binSize: 100,
      xZones: [zones[0], { ...zones[1], binSize: 50 }, { ...zones[2], binSize: 20 }]
    })
    // 3 bins of 100, 4 of 50, 5 of 20.
    expect(evidence.markCountByType.rect).toBe(12)
  })

  it("reports the bins it drew, with their value and zone, to the handle and to graphics callbacks", async () => {
    const seen: Array<readonly ResolvedXBin[] | undefined> = []
    const sized = [zones[0], { ...zones[1], binSize: 50 }, { ...zones[2], binSize: 20 }]
    const { scales } = await mount({
      xZones: sized,
      frameProps: { foregroundGraphics: ({ scales }) => { seen.push(scales?.xBins); return null } }
    })
    const bins = scales().xBins!
    // 3 bins of 100, 4 of 50, 5 of 20, left to right.
    expect(bins).toHaveLength(12)
    expect(bins.map((bin) => bin.zone)).toEqual([
      ...Array(3).fill("Earlier"), ...Array(4).fill("Recent"), ...Array(5).fill("Ahead")
    ])
    expect(bins[0]).toEqual({ start: 0, end: 100, value: 1000, count: 10, zone: "Earlier" })
    expect(bins[3]).toEqual({ start: 300, end: 350, value: 1500, count: 5, zone: "Recent" })
    expect(bins[11]).toEqual({ start: 580, end: 600, value: 600, count: 2, zone: "Ahead" })
    for (let i = 1; i < bins.length; i++) expect(bins[i].start).toBe(bins[i - 1].end)
    // A graphics callback draws from the same bins.
    expect(seen.at(-1)).toEqual(bins)
  })

  it("reports each stacked category's value on a bin", async () => {
    const stacked = readings.flatMap((row) => [
      { ...row, part: "value" },
      { time: row.time, value: 10, part: "band" }
    ])
    const { scales } = await mount({ data: stacked, categoryAccessor: "part", xZones: zones, aggregation: "mean" })
    const first = scales().xBins![0]
    expect(first.categories).toEqual({ value: 100, band: 10 })
    expect(first.value).toBe(110)
  })

  it("keeps the layout when re-rendered with an equal inline literal", async () => {
    const { ref, scales, view } = await mount({ xZones: zones.map((zone) => ({ ...zone })) })
    const before = scales().xZones!.map((zone) => zone.share)
    view.rerender(
      <TooltipProvider>
        <RealtimeHistogram ref={ref} binSize={100} {...base} xZones={zones.map((zone) => ({ ...zone }))} />
      </TooltipProvider>
    )
    expect(scales().xZones!.map((zone) => zone.share)).toEqual(before)
  })

  it("draws separators and labels in static SVG on both server paths", () => {
    const props = { ...base, binSize: 100, xZones: zones }
    const svg = renderChart("TemporalHistogram", props)
    const html = renderToStaticMarkup(<TemporalHistogram {...props} />)
    for (const markup of [svg, html]) {
      expect(markup.match(/class="semiotic-zone-separator"/g)).toHaveLength(2)
      for (const label of ["Earlier", "Recent", "Ahead"]) expect(markup).toContain(`>${label}<`)
    }
  })

  it("paints separators under annotations, in the browser as in static SVG", async () => {
    const annotations = [{ type: "x-threshold", value: 500, label: "Now" }]
    const { view } = await mount({ xZones: zones, annotations })
    await waitFor(() => expect(view.container.querySelectorAll(".semiotic-zone-separator")).toHaveLength(2))
    const now = Array.from(view.container.querySelectorAll("text")).find((text) => text.textContent === "Now")!
    expect(now).toBeTruthy()
    for (const separator of view.container.querySelectorAll(".semiotic-zone-separator")) {
      expect(separator.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    const svg = renderChart("TemporalHistogram", { ...base, binSize: 100, xZones: zones, annotations })
    expect(svg.lastIndexOf("semiotic-zone-separator")).toBeLessThan(svg.indexOf(">Now<"))
  })

  it("lets a zone hide its label for callers drawing their own", () => {
    const svg = renderChart("TemporalHistogram", {
      ...base, binSize: 100, xZones: zones.map((zone) => ({ ...zone, showLabel: false }))
    })
    expect(svg).not.toContain(">Ahead<")
    expect(svg.match(/class="semiotic-zone-separator"/g)).toHaveLength(2)
  })
})

describe("RealtimeHistogram bar shape", () => {
  const props = { ...base, binSize: 100, valueExtent: [0, 3000] as [number, number] }

  it("rounds bar tops in static SVG on both server paths", () => {
    const svg = renderChart("TemporalHistogram", { ...props, roundedTop: 8 })
    const html = renderToStaticMarkup(<TemporalHistogram {...props} roundedTop={8} />)
    for (const markup of [svg, html]) {
      expect(markup).toMatch(/<path[^>]* d="M[^"]*A8,8 0 0 1 /)
    }
    expect(renderChart("TemporalHistogram", props)).not.toMatch(/A8,8 0 0 1 /)
  })

  it("narrows bars to a share of the bin, within pixel limits", () => {
    // Bins are 400 / 6 = 66.67 px wide.
    const widthOf = (barWidth: unknown) => {
      const svg = renderChart("TemporalHistogram", { ...props, barWidth })
      // The full-height bars; `fill` tells them from the plot's clip rect.
      const match = /<rect[^>]* width="([\d.]+)" height="190" fill=/.exec(svg)
      return match ? Number(match[1]) : NaN
    }
    expect(widthOf(0.6)).toBeCloseTo(40, 1)
    expect(widthOf({ ratio: 0.6, max: 30 })).toBeCloseTo(30, 1)
    expect(widthOf({ ratio: 0.1, min: 12 })).toBeCloseTo(12, 1)
  })

  it("keeps one mark per bin whatever its shape", () => {
    const plain = renderChartWithEvidence("TemporalHistogram", props).evidence.markCount
    const shaped = renderChartWithEvidence("TemporalHistogram", { ...props, roundedTop: 8, barWidth: 0.62 }).evidence.markCount
    expect(shaped).toBe(plain)
    expect(plain).toBe(6)
  })
})

describe("RealtimeHistogram frame pass-through", () => {
  let cleanup: () => void
  beforeEach(() => { cleanup = setupCanvasMock() })
  afterEach(() => { cleanup() })

  it("passes frameProps to the frame", () => {
    const html = renderToStaticMarkup(
      <TemporalHistogram
        {...base}
        binSize={100}
        frameProps={{ foregroundGraphics: <circle data-testid="peak" r={4} /> }}
      />
    )
    expect(html).toContain('data-testid="peak"')
    // The bars are still there.
    expect(html.match(/<rect[^>]* fill="#00a2ce"/g)).toHaveLength(6)
  })

  it("does not let frameProps replace what the chart owns", async () => {
    const { scales } = await mount({
      aggregation: "mean",
      // A caller reaching past the chart's own props: ignored.
      frameProps: { binSize: 600, binAggregation: "sum", xZones: zones } as never
    })
    expect(scales().y.domain()).toEqual([0, 300])
    expect(scales().xZones).toBeUndefined()
  })

  it("exposes replayIntro on the handle", async () => {
    const { ref } = await mount({ animate: { intro: { stagger: 0.3 } } })
    expect(typeof ref.current!.replayIntro).toBe("function")
    expect(() => ref.current!.replayIntro!()).not.toThrow()
  })
})
