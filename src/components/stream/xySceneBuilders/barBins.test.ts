import { describe, expect, it } from "vitest"
import { boundarySpans, pickBinSize, planBins, type BinSpan } from "./barBins"

/** One row per unit of x, each worth 1, so a bin's total is its width. */
const rows = (from: number, to: number) =>
  Array.from({ length: to - from }, (_unused, i) => ({ time: from + i + 0.5, value: 1 }))

function plan(spans: BinSpan[], data = rows(0, 100), aggregation: "sum" | "mean" = "sum") {
  const bins = planBins({
    data,
    getTime: (d) => d.time as number,
    getValue: (d) => d.value as number,
    spans,
    aggregation,
    trackRows: false
  })
  return [...bins.values()]
    .sort((a, b) => a.start - b.start)
    .map((bin) => ({ start: bin.start, end: bin.end, total: bin.total, gridStart: bin.gridStart, zone: bin.zone }))
}

describe("pickBinSize", () => {
  const ladder = [1, 2, 5, 10, 20, 50]

  it("takes the smallest size at least minWidth wide", () => {
    // 100 units over 400 px: 4 px per unit.
    expect(pickBinSize(ladder, 100, 400, 20)).toBe(5)
    expect(pickBinSize(ladder, 100, 400, 21)).toBe(10)
  })

  it("falls back to the largest size when none is wide enough", () => {
    expect(pickBinSize(ladder, 100_000, 400, 20)).toBe(50)
  })

  it("keeps the size in use inside the band around the wanted width", () => {
    // 5 units = 16 px (0.8x) and = 44 px (2.2x): both inside [0.78, 2.3].
    expect(pickBinSize(ladder, 100, 320, 20, 5)).toBe(5)
    expect(pickBinSize(ladder, 100, 880, 20, 5)).toBe(5)
    // 15 px (0.75x) and 50 px (2.5x): outside it.
    expect(pickBinSize(ladder, 100, 300, 20, 5)).toBe(10)
    expect(pickBinSize(ladder, 100, 1000, 20, 5)).toBe(2)
  })

  it("ignores a size in use that is no longer on the ladder", () => {
    expect(pickBinSize(ladder, 100, 400, 20, 7)).toBe(5)
  })
})

describe("planBins", () => {
  it("bins each span on its own grid and never crosses a span edge", () => {
    const bins = plan([
      { from: 0, to: 60, size: 20, zone: "Past" },
      { from: 60, to: 100, size: 10, zone: "Forecast" }
    ])
    expect(bins.map((bin) => [bin.start, bin.end, bin.zone])).toEqual([
      [0, 20, "Past"], [20, 40, "Past"], [40, 60, "Past"],
      [60, 70, "Forecast"], [70, 80, "Forecast"], [80, 90, "Forecast"], [90, 100, "Forecast"]
    ])
  })

  it("clips an end bin that is at least half a bin wide", () => {
    // The edge at 55 leaves [40, 55): 15 of 20.
    const bins = plan([{ from: 0, to: 55, size: 20 }, { from: 55, to: 100, size: 20 }])
    expect(bins.map((bin) => [bin.start, bin.end])).toEqual([
      [0, 20], [20, 40], [40, 55],
      // The second span starts with [55, 60): 5 of 20, joined to [60, 80).
      [55, 80], [80, 100]
    ])
  })

  it("joins an end bin under half a bin wide to its neighbour, on either side", () => {
    const bins = plan([{ from: 0, to: 43, size: 20 }, { from: 43, to: 100, size: 20 }])
    expect(bins.map((bin) => [bin.start, bin.end, bin.total])).toEqual([
      // [40, 43) joins [20, 40).
      [0, 20, 20], [20, 43, 23],
      // [43, 60) is 17 of 20: it stays.
      [43, 60, 17], [60, 80, 20], [80, 100, 20]
    ])
  })

  it("keeps every row in exactly one bin", () => {
    for (const edge of [41, 43, 47, 50, 53, 57, 59]) {
      const bins = plan([{ from: 0, to: edge, size: 20 }, { from: edge, to: 100, size: 20 }])
      expect(bins.reduce((sum, bin) => sum + bin.total, 0)).toBe(100)
      // Bins tile the axis: each starts where the last one ended.
      bins.forEach((bin, i) => expect(bin.start).toBe(i === 0 ? 0 : bins[i - 1].end))
    }
  })

  it("keeps a joined bin's identity on its own grid start as the edge slides", () => {
    const at = (edge: number) => plan([{ from: 0, to: edge, size: 20 }]).map((bin) => bin.gridStart)
    // [40, 45) joins [20, 40); once the edge passes 50 it is a bin of its own.
    expect(at(45)).toEqual([0, 20])
    expect(at(49)).toEqual([0, 20])
    expect(at(51)).toEqual([0, 20, 40])
  })

  it("makes one bin of a span with a sliver at both ends of two bins", () => {
    // Grid bins [0, 20) and [20, 40), cut to [14, 20) and [20, 25).
    const bins = plan([{ from: 14, to: 25, size: 20 }])
    expect(bins.map((bin) => [bin.start, bin.end, bin.total])).toEqual([[14, 25, 11]])
  })

  it("joins a sliver at each end into the bins beside them", () => {
    const bins = plan([{ from: 15, to: 65, size: 20 }])
    expect(bins.map((bin) => [bin.start, bin.end])).toEqual([[15, 40], [40, 65]])
  })

  it("leaves a span shorter than one bin as a single clipped bin", () => {
    const bins = plan([{ from: 22, to: 27, size: 20 }])
    expect(bins.map((bin) => [bin.start, bin.end, bin.total])).toEqual([[22, 27, 5]])
  })

  it("does not join bins on an unbounded span", () => {
    const bins = plan([{ from: -Infinity, to: Infinity, size: 20 }], rows(15, 65))
    expect(bins.map((bin) => [bin.start, bin.end])).toEqual([[0, 20], [20, 40], [40, 60], [60, 80]])
  })

  it("makes one bin between each pair of boundaries, whatever its width", () => {
    const data = [...rows(0, 100), { time: 100, value: 1 }, { time: -1, value: 1 }, { time: 101, value: 1 }]
    const bins = plan(boundarySpans([0, 10, 35, 100]), data)
    // A row on an inner boundary starts the next bin, one on the last closes the last bin, and rows
    // outside the boundaries are left out.
    expect(bins.map((bin) => [bin.start, bin.end, bin.total, bin.gridStart])).toEqual([
      [0, 10, 10, 0], [10, 35, 25, 10], [35, 100, 66, 35]
    ])
  })

  it("keeps a boundary bin whole, never clipping or joining a short one", () => {
    const bins = plan(boundarySpans([0, 1, 99, 100]))
    expect(bins.map((bin) => [bin.start, bin.end, bin.total])).toEqual([[0, 1, 1], [1, 99, 98], [99, 100, 1]])
  })

  it("averages over every row of a joined bin", () => {
    const data = [
      { time: 25, value: 10 }, { time: 35, value: 20 },
      // In the sliver [40, 43).
      { time: 41, value: 60 }
    ]
    const bins = plan([{ from: 0, to: 43, size: 20 }], data, "mean")
    expect(bins).toHaveLength(1)
    expect(bins[0].total).toBe(30)
  })
})
