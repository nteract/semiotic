import React from "react"
import { act, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderChartWithEvidence } from "../../server/renderToStaticSVG"
import { TemporalHistogram } from "./RealtimeHistogram"
import { TooltipProvider } from "../../store/TooltipStore"
import { setupCanvasMock } from "../../../test-utils/canvasMock"
import { dragD3Brush } from "../../../test-utils/d3BrushDrag"
import { validateProps } from "../shared/validateProps"
import type { StreamScales } from "../../stream/types"

const DAY = 86_400_000
const utc = (month: number, day: number) => Date.UTC(2026, month, day)

// Calendar months, with a partial first and last bin: Jan 10 to Feb 1, then Feb, Mar, and Apr 1 to
// Apr 15.
const monthBoundaries = [utc(0, 10), utc(1, 1), utc(2, 1), utc(3, 1), utc(3, 15)]

// A row worth 1 at every midnight from Jan 10 to Apr 15, plus one on each side of the boundaries.
const daily = [
  { time: utc(0, 1), value: 1 },
  ...Array.from({ length: (utc(3, 15) - utc(0, 10)) / DAY + 1 }, (_unused, i) => ({ time: utc(0, 10) + i * DAY, value: 1 })),
  { time: utc(4, 1), value: 1 }
]

const base = {
  data: daily,
  width: 500,
  height: 240,
  margin: { top: 20, right: 20, bottom: 30, left: 80 },
  extentPadding: 0
}

async function mount(props: Partial<React.ComponentProps<typeof TemporalHistogram>>) {
  let current: StreamScales | null = null
  const view = render(
    <TooltipProvider>
      <TemporalHistogram
        {...base} binBoundaries={monthBoundaries} {...props}
        frameProps={{
          foregroundGraphics: ({ scales }) => {
            current = scales
            return null
          }
        }}
      />
    </TooltipProvider>
  )
  await waitFor(() => expect(current?.xBins?.length).toBeGreaterThan(0))
  return { scales: () => current!, view }
}

describe("TemporalHistogram binBoundaries", () => {
  let cleanup: () => void
  beforeEach(() => { cleanup = setupCanvasMock() })
  afterEach(() => { cleanup() })

  it("bins between the boundaries, uneven widths and partial ends included, with no binSize", async () => {
    const { scales } = await mount({})
    const bins = scales().xBins!
    expect(bins.map((bin) => [bin.start, bin.end])).toEqual([
      [utc(0, 10), utc(1, 1)], [utc(1, 1), utc(2, 1)], [utc(2, 1), utc(3, 1)], [utc(3, 1), utc(3, 15)]
    ])
    // One row a day; the row on Apr 15, the last boundary, closes the last bin, and the rows on
    // Jan 1 and May 1 fall outside every bin.
    expect(bins.map((bin) => bin.value)).toEqual([22, 28, 31, 15])
  })

  it("spans the time axis over the boundaries unless timeExtent is set", async () => {
    const { scales } = await mount({})
    expect(scales().x.domain().map(Number)).toEqual([utc(0, 10), utc(3, 15)])

    const extent: [number, number] = [utc(0, 1), utc(4, 1)]
    const pinned = await mount({ timeExtent: extent })
    expect(pinned.scales().x.domain().map(Number)).toEqual(extent)
  })

  it("sorts the boundaries and drops repeats and non-finite ones", async () => {
    const shuffled = [utc(3, 15), utc(0, 10), utc(2, 1), utc(1, 1), utc(1, 1), Number.NaN, utc(3, 1)]
    const { scales } = await mount({ binBoundaries: shuffled })
    expect(scales().xBins!.map((bin) => bin.start)).toEqual(monthBoundaries.slice(0, -1))
  })

  it("replaces binSize", async () => {
    const { scales } = await mount({ binSize: DAY })
    expect(scales().xBins).toHaveLength(4)
  })

  it("stacks categories within each boundary bin", async () => {
    const stacked = daily.map((row, i) => ({ ...row, part: i % 2 === 0 ? "even" : "odd" }))
    const { scales } = await mount({ data: stacked, categoryAccessor: "part" })
    const february = scales().xBins![1]
    expect(february.categories).toEqual({ even: 14, odd: 14 })
  })

  it.each([
    { edges: [0, 50, 100], timeExtent: [0, 100], expected: [[0, 50, "Earlier"], [50, 100, 1]] },
    { edges: [0, 40, 75, 100], timeExtent: [55, 100], expected: [[40, 75, "Earlier"], [75, 100, 1]] }
  ])("reports the zone at each explicit bin's start ($edges)", async ({ edges, timeExtent, expected }) => {
    const props = {
      ...base,
      data: [10, 45, 60, 80].map(time => ({ time, value: 1 })),
      binBoundaries: edges,
      timeExtent: [timeExtent[0], timeExtent[1]] as [number, number],
      xZones: [{ to: 50, label: "Earlier", binSize: 5 }, { binSize: 10 }],
      styleRules: [
        { when: { field: "zone", eq: "Earlier" }, style: { fill: "#a13240" } },
        { when: { field: "zone", eq: 1 }, style: { fill: "#3c72a1" } }
      ]
    }
    const { scales } = await mount(props)
    expect(scales().xBins!.map(bin => [bin.start, bin.end, bin.zone])).toEqual(expected)
    const { svg } = renderChartWithEvidence("TemporalHistogram", props)
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    expect(doc.querySelectorAll('rect[fill="#a13240"]')).toHaveLength(1)
    expect(doc.querySelectorAll('rect[fill="#3c72a1"]')).toHaveLength(1)
  })

  it("draws one bar per boundary bin on the server", () => {
    const evidence = renderChartWithEvidence("TemporalHistogram", { ...base, binBoundaries: monthBoundaries }).evidence
    expect(evidence.markCountByType.rect).toBe(4)
  })

  it("snaps a bin brush to the boundaries, empty bins included", async () => {
    // Rows only in the first and last bins: the bars alone have no edge at 200.
    const sparse = [{ time: 50, value: 1 }, { time: 450, value: 1 }]
    const onBrush = vi.fn()
    const { view } = await mount({
      data: sparse,
      binBoundaries: [300, 0, 200, NaN, 600, 100, 200],
      brush: { dimension: "x", snap: "bin" },
      onBrush
    })
    // The plot is 400 px over 600 units: drag from 15 to 150.
    await dragD3Brush(view.container, ".brush-g .overlay", { clientX: 10, clientY: 50 }, [{ clientX: 100, clientY: 60 }])
    expect(onBrush.mock.calls.at(-1)?.[0]?.x).toEqual([0, 200])
  })

  it("steps a bin brush from the keyboard along the boundaries", async () => {
    const onBrush = vi.fn()
    const { view } = await mount({
      data: [{ time: 50, value: 1 }, { time: 450, value: 1 }],
      binBoundaries: [0, 100, 200, 300, 600],
      brush: { dimension: "x", snap: "bin" },
      onBrush
    })
    const region = view.container.querySelector("svg[role='region']")!
    // The first step widens the middle fifth, [240, 360], to [200, 600], then moves it one bin.
    act(() => { fireEvent.keyDown(region, { key: "ArrowRight" }) })
    expect(onBrush.mock.calls.at(-1)?.[0]?.x).toEqual([300, 600])
    act(() => { fireEvent.keyDown(region, { key: "ArrowLeft" }) })
    expect(onBrush.mock.calls.at(-1)?.[0]?.x).toEqual([200, 300])
  })
})

describe("TemporalHistogram binSize or binBoundaries", () => {
  it("accepts binBoundaries in place of binSize", () => {
    const result = validateProps("TemporalHistogram", { data: [{ time: 1, value: 2 }], binBoundaries: [0, 5, 10] })
    expect(result.errors).toHaveLength(0)
  })

  it.each([[], [10], [10, 10], [NaN, Infinity]].map(edges => ({ edges })))("rejects boundaries that form no bin ($edges)", ({ edges }) => {
    const result = validateProps("TemporalHistogram", { data: daily, binBoundaries: edges })
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "INVALID_PROP_VALUE", path: "binBoundaries" }))
  })

  it("requires one of them", () => {
    const result = validateProps("TemporalHistogram", { data: [{ time: 1, value: 2 }] })
    expect(result.errors.some((error) => error.includes('"binSize" is required'))).toBe(true)
  })
})
