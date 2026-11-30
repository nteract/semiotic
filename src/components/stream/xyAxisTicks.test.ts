import { describe, expect, it, vi } from "vitest"
import { scaleLinear, scaleUtc } from "d3-scale"
import { isAxisLandmark, generateXYTicks } from "./xyAxisTicks"
import { resolveAutoDateTickFormatter } from "./xyDateTicks"
import { heatmapBandDomain, heatmapBandScale, heatmapBandTicks } from "./heatmapBandTicks"
import { adaptiveTimeTicks } from "../charts/shared/formatUtils"

const HOUR = 3_600_000
const start = Date.UTC(2026, 8, 27, 12)
const everyHours = (hours: number, count: number, from = start) =>
  Array.from({ length: count }, (_, i) => from + i * hours * HOUR)
const labelsOf = (ticks: ReturnType<typeof generateXYTicks>) => ticks.map((tick) => tick.label)
const valuesOf = (ticks: ReturnType<typeof generateXYTicks>) => ticks.map((tick) => tick.value.valueOf())

describe("generateXYTicks with built-in formatters", () => {
  // Pinned to the output on main before index-aware relabeling existed.
  const numeric = scaleLinear().domain([0, 97]).range([0, 400])
  const day = scaleUtc().domain([start, start + 24 * HOUR]).range([0, 400])

  it("keeps numeric labels on both orientations", () => {
    const horizontal = generateXYTicks({ scale: numeric, size: 400, horizontal: true })
    expect(horizontal.map((tick) => [tick.value, tick.label])).toEqual([[0, "0"], [20, "20"], [40, "40"], [60, "60"], [80, "80"]])
    expect(labelsOf(generateXYTicks({ scale: numeric, size: 400 }))).toEqual(["0", "20", "40", "60", "80"])
    const withMax = generateXYTicks({ scale: numeric, size: 400, horizontal: true, axis: { orient: "bottom", includeMax: true } })
    expect(labelsOf(withMax)).toEqual(["0", "20", "40", "60", "80", "97"])
  })

  it("skips string keys on a linear scale", () => {
    const mixed = generateXYTicks({
      scale: numeric,
      size: 400,
      horizontal: true,
      axis: { orient: "bottom", tickValues: ["low", 40] },
    })
    expect(mixed.map((tick) => [tick.value, tick.pixel, tick.label])).toEqual([[40, numeric(40), "40"]])
  })

  it("keeps date labels for explicit UTC ticks", () => {
    const ticks = generateXYTicks({
      scale: day,
      size: 400,
      horizontal: true,
      axis: { orient: "bottom", tickValues: everyHours(4, 7) },
    })
    // Repeated day labels collapse to the first tick of each day.
    expect(valuesOf(ticks)).toEqual(everyHours(12, 2))
    expect(labelsOf(ticks)).toEqual(["Sep 27", "Sep 28"])
  })

  it("excludes unplaceable ticks before passing the rendered dates to a zoned formatter", () => {
    const end = start + 24 * HOUR
    const ticks = generateXYTicks({
      scale: day, size: 400, horizontal: true,
      format: adaptiveTimeTicks("days", { timeZone: "America/New_York" }),
      axis: { orient: "bottom", tickValues: [end, new Date(NaN), start] },
    })
    expect(valuesOf(ticks)).toEqual([start, end])
    expect(labelsOf(ticks)).toEqual(["Sep 27, 2026", "28"])
  })
})

describe("generateXYTicks with index-aware formatters", () => {
  const day = scaleUtc().domain([start, start + 24 * HOUR]).range([0, 400])

  it("labels the rendered ticks, so thinning cannot hide a date change", () => {
    const ticks = generateXYTicks({
      scale: day,
      size: 400,
      horizontal: true,
      format: adaptiveTimeTicks(),
      axis: { orient: "bottom", tickValues: everyHours(4, 7) },
    })
    expect(valuesOf(ticks)).toEqual(everyHours(8, 4))
    expect(labelsOf(ticks)).toEqual(["Sep 27, 2026 12:00", "20:00", "Sep 28 04:00", "12:00"])
  })

  it("drops duplicates by rendered label, keeping ticks that only looked alike before thinning", () => {
    // Every fourth half-hour survives; each was ":30" against its dropped neighbour.
    const from = Date.UTC(2026, 8, 27, 12, 30)
    const scale = scaleUtc().domain([from, from + 6 * HOUR]).range([0, 400])
    const ticks = generateXYTicks({
      scale,
      size: 400,
      horizontal: true,
      format: adaptiveTimeTicks(),
      axis: { orient: "bottom", tickValues: everyHours(0.5, 13, from) },
    })
    expect(labelsOf(ticks)).toEqual(["Sep 27, 2026 12:30", "14:30", "16:30", "18:30"])
  })

  it("hands the formatter rendered indices and rendered tick values", () => {
    const format = vi.fn((value: number | Date | string, _index?: number, _allTicks?: number[]) => String(value))
    const ticks = generateXYTicks({
      scale: day,
      size: 400,
      horizontal: true,
      format,
      axis: { orient: "bottom", tickValues: everyHours(4, 7) },
    })
    const rendered = valuesOf(ticks)
    const finalCalls = format.mock.calls.slice(-rendered.length)
    expect(finalCalls.map(([value, index, allTicks]) => [Number(value), index, allTicks])).toEqual(
      rendered.map((value, index) => [value, index, rendered])
    )
  })

  it("labels an includeMax tick against the tick before it", () => {
    const scale = scaleUtc().domain([start, start + 44 * HOUR]).range([0, 600])
    const ticks = generateXYTicks({
      scale,
      size: 600,
      horizontal: true,
      format: adaptiveTimeTicks("hours"),
      axis: { orient: "bottom", includeMax: true },
    })
    expect(valuesOf(ticks).at(-1)).toBe(start + 44 * HOUR)
    expect(labelsOf(ticks)).toEqual(["Sep 27, 2026 12:00", "Sep 28 00:00", "12:00", "Sep 29 08:00"])
  })

  it("spaces each pair of labels by their own widths, so one long label keeps its neighbours", () => {
    const domain = [Date.UTC(2026, 10, 29, 16, 56), Date.UTC(2026, 10, 30, 16, 56)]
    const ticks = generateXYTicks({
      scale: scaleUtc().domain(domain).range([0, 308]),
      size: 308,
      horizontal: true,
      format: adaptiveTimeTicks(undefined, { includeYear: "auto", includeDate: "auto", deltaStyle: "clock", referenceTime: Date.UTC(2026, 0, 5) }),
      axis: { orient: "bottom", tickValues: everyHours(6, 4, Date.UTC(2026, 10, 29, 18)) },
    })
    expect(labelsOf(ticks)).toEqual(["Nov 29 18:00", "Nov 30", "06:00", "12:00"])
  })

  it("keeps explicit ticks whose centred labels fit, and thins them when an edge-anchored end label does not", () => {
    const scale = scaleLinear().domain([0, 100]).range([0, 300])
    const wide = (value: number | Date | string) => (value === 0 ? "a very long first label" : String(value))
    const tickValues = [0, 30, 60, 100]
    expect(valuesOf(generateXYTicks({ scale, size: 300, horizontal: true, format: wide, axis: { orient: "bottom", tickValues } }))).toEqual([0, 30, 60, 100])
    expect(valuesOf(generateXYTicks({ scale, size: 300, horizontal: true, format: wide, axis: { orient: "bottom", tickValues, tickAnchor: "edges" } }))).toEqual([0, 100])
  })

  it("calls vertical formatters with the value only", () => {
    const format = vi.fn((value: number | Date | string) => String(value))
    generateXYTicks({ scale: scaleLinear().domain([0, 10]).range([100, 0]), size: 100, format })
    expect(format.mock.calls.every((call) => call.length === 1)).toBe(true)
  })
})

describe("generateXYTicks with heatmap band scales", () => {
  it("labels categorical ticks with the keys and does not add the domain end", () => {
    const scale = heatmapBandScale(["low", "high"], [0, 100])
    const format = vi.fn((value: number | Date | string) => `fmt:${value}`)
    const ticks = generateXYTicks({
      scale,
      size: 100,
      format,
      axis: { orient: "left", includeMax: true },
    })
    expect(ticks.map((tick) => tick.value)).toEqual([0, 1])
    expect(ticks.map((tick) => tick.dataValue)).toEqual(["low", "high"])
    expect(labelsOf(ticks)).toEqual(["fmt:low", "fmt:high"])
    expect(format.mock.calls.map((call) => call[0])).toEqual(["low", "high"])
  })

  it("passes date keys, not cell indexes, to landmark detection", () => {
    const jan31 = new Date(Date.UTC(2024, 0, 31, 12))
    const feb1 = new Date(Date.UTC(2024, 1, 1, 12))
    const feb2 = new Date(Date.UTC(2024, 1, 2, 12))
    const scale = heatmapBandScale([jan31, feb1, feb2], [0, 300])
    const automatic = generateXYTicks({ scale, size: 300, horizontal: true })
    expect(automatic.map((tick) => tick.value)).toEqual([0, 1, 2])
    expect(automatic.map((tick) => tick.pixel)).toEqual([scale(0), scale(1), scale(2)])
    expect(automatic.map((tick) => tick.dataValue)).toEqual([jan31, feb1, feb2])
    expect(isAxisLandmark(true, automatic[1], 1, automatic)).toBe(true)
    expect(isAxisLandmark(true, automatic[2], 2, automatic)).toBe(false)
    const seen: unknown[] = []
    isAxisLandmark((value) => {
      seen.push(value)
      return false
    }, automatic[1], 1, automatic)
    expect(seen).toEqual([feb1])

    const explicit = generateXYTicks({
      scale,
      size: 300,
      horizontal: true,
      axis: { orient: "bottom", tickValues: [jan31, feb1, feb2] },
    })
    expect(explicit.map((tick) => tick.dataValue)).toEqual([jan31, feb1, feb2])
    expect(explicit.map((tick) => tick.pixel)).toEqual([scale(0), scale(1), scale(2)])
    expect(isAxisLandmark(true, explicit[1], 1, explicit)).toBe(true)
    expect(isAxisLandmark(true, explicit[2], 2, explicit)).toBe(false)
  })

  it("formats a long date axis without spreading every key", () => {
    const count = 200_000
    const start = Date.UTC(2020, 0, 1)
    const dates = new Array<Date>(count)
    for (let i = 0; i < count; i++) dates[i] = new Date(start + i * 86_400_000)
    const scale = heatmapBandScale(dates, [0, 1000])
    const ticks = generateXYTicks({ scale, size: 1000, horizontal: true })
    expect(ticks.length).toBeGreaterThan(0)
    expect(ticks.every((tick) => /^\d{4}$/.test(String(tick.label)))).toBe(true)
    expect(String(ticks[0].label)).toBe("2020")
  })

  it("formats date keys from the dates rather than the index domain", () => {
    const scale = heatmapBandScale(
      [new Date(Date.UTC(2024, 0, 1)), new Date(Date.UTC(2024, 0, 2))],
      [0, 200]
    )
    const ticks = generateXYTicks({ scale, size: 200, horizontal: true })
    expect(labelsOf(ticks).join(" ")).not.toContain("1970")
    expect(labelsOf(ticks)).toEqual(["Jan 1", "Jan 2"])
  })

  it("formats numeric keys once, without looking the label up as an index", () => {
    const scale = heatmapBandScale([1, 2, 10], [0, 300])
    const ticks = generateXYTicks({ scale, size: 300, horizontal: true })
    expect(labelsOf(ticks)).toEqual(["1", "2", "10"])
    expect(ticks.map((tick) => tick.pixel)).toEqual([scale(0), scale(1), scale(2)])
  })

  it("places explicit categorical tick values on cell centers", () => {
    const scale = heatmapBandScale(["low", "high"], [0, 100])
    const format = vi.fn((value: number | Date | string) => `fmt:${value}`)
    const ticks = generateXYTicks({
      scale,
      size: 100,
      horizontal: true,
      format,
      axis: { orient: "bottom", tickValues: ["low", "high"] },
    })
    expect(ticks.map((tick) => tick.value)).toEqual(["low", "high"])
    expect(ticks.map((tick) => tick.dataValue)).toEqual(["low", "high"])
    expect(labelsOf(ticks)).toEqual(["fmt:low", "fmt:high"])
    expect(ticks.map((tick) => tick.pixel)).toEqual([scale(0), scale(1)])
    expect(format.mock.calls.every((call) => call[0] === "low" || call[0] === "high")).toBe(true)
    expect(generateXYTicks({
      scale,
      size: 100,
      horizontal: true,
      axis: { orient: "bottom", tickValues: [0, 1] },
    })).toEqual([])
  })

  it("places explicit numeric and date tick values on cell centers", () => {
    const numeric = heatmapBandScale([0, 1, 10], [0, 300])
    const numericTicks = generateXYTicks({
      scale: numeric,
      size: 300,
      horizontal: true,
      axis: { orient: "bottom", tickValues: [0, 1, 10] },
    })
    expect(labelsOf(numericTicks)).toEqual(["0", "1", "10"])
    expect(numericTicks.map((tick) => tick.pixel)).toEqual([
      numeric(0),
      numeric(1),
      numeric(2),
    ])

    const first = new Date(Date.UTC(2024, 0, 1))
    const second = new Date(Date.UTC(2024, 0, 2))
    const dates = heatmapBandScale([first, second], [0, 200])
    const dateTicks = generateXYTicks({
      scale: dates,
      size: 200,
      horizontal: true,
      axis: { orient: "bottom", tickValues: [new Date(first), new Date(second)] },
    })
    expect(labelsOf(dateTicks)).toEqual(["Jan 1", "Jan 2"])
    expect(dateTicks.map((tick) => tick.pixel)).toEqual([dates(0), dates(1)])

    const timestampTicks = generateXYTicks({
      scale: dates,
      size: 200,
      horizontal: true,
      axis: { orient: "bottom", tickValues: [first.getTime(), second.getTime()] },
    })
    expect(labelsOf(timestampTicks)).toEqual(["Jan 1", "Jan 2"])
    expect(timestampTicks.map((tick) => tick.pixel)).toEqual([dates(0), dates(1)])
  })

  it("drops automatic band ticks that sit outside a cropped extent", () => {
    const labels = [10, 20, 30]
    const scale = heatmapBandScale(
      labels,
      [0, 300],
      heatmapBandDomain(labels, [20, 30])
    )
    expect(scale.domain()).toEqual([1, 2])
    const ticks = generateXYTicks({ scale, size: 300, horizontal: true })
    expect(ticks.map((tick) => tick.dataValue)).toEqual([20, 30])
    expect(ticks.every((tick) => tick.pixel >= 0 && tick.pixel <= 300)).toBe(true)

    const explicit = generateXYTicks({
      scale,
      size: 300,
      horizontal: true,
      axis: { orient: "bottom", tickValues: [10, 20, 30] },
    })
    expect(explicit.map((tick) => tick.dataValue)).toEqual([10, 20, 30])
    expect(explicit[0].pixel).toBeCloseTo(-300)
  })

  it("drops band labels when ticks or tickCount is zero", () => {
    const scale = heatmapBandScale([10, 20, 30], [0, 300])
    expect(generateXYTicks({
      scale,
      size: 300,
      horizontal: true,
      axis: { orient: "bottom", ticks: 0 },
    })).toEqual([])
    expect(generateXYTicks({
      scale,
      size: 300,
      horizontal: true,
      axis: { orient: "bottom", tickCount: 0 },
    })).toEqual([])
    expect(labelsOf(generateXYTicks({
      scale,
      size: 300,
      horizontal: true,
      axis: { orient: "bottom", ticks: 0, tickValues: [10, 30] },
    }))).toEqual(["10", "30"])
  })

  it("keeps band labels on copies of copies", () => {
    const scale = heatmapBandScale(["b", "a"], [0, 100])
    const once = scale.copy().range([0, 200])
    const twice = once.copy().range([0, 50])
    expect(heatmapBandTicks(twice)?.map((tick) => tick.label)).toEqual(["b", "a"])
    expect(twice.range()).toEqual([0, 50])
    expect(labelsOf(generateXYTicks({ scale: twice, size: 50, horizontal: true }))).toEqual(["b", "a"])
  })
})

describe("generateXYTicks on streaming epoch-ms time axes", () => {
  const epochFormat = (domain: [number, number]) =>
    resolveAutoDateTickFormatter({ xIsDate: false, streaming: true, domain })

  it("keeps sub-second labels distinct instead of collapsing them", () => {
    const domain: [number, number] = [start + 123, start + 198]
    const ticks = generateXYTicks({
      scale: scaleLinear().domain(domain).range([0, 500]),
      size: 500,
      horizontal: true,
      format: epochFormat(domain)
    })
    const labels = labelsOf(ticks)
    expect(labels.length).toBeGreaterThan(1)
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels.every((label) => /^12:00:00\.\d{3}$/.test(String(label)))).toBe(true)
  })

  it("places ticks on UTC calendar boundaries like a time scale", () => {
    const domain: [number, number] = [start + 16_123, start + 3 * HOUR + 16_123]
    const linear = generateXYTicks({
      scale: scaleLinear().domain(domain).range([0, 600]),
      size: 600,
      horizontal: true,
      format: epochFormat(domain)
    })
    const utc = generateXYTicks({
      scale: scaleUtc().domain(domain).range([0, 600]),
      size: 600,
      horizontal: true,
      format: epochFormat(domain)
    })
    expect(valuesOf(linear)).toEqual(valuesOf(utc))
    expect(labelsOf(linear)).toEqual(["12:30", "13:00", "13:30", "14:00", "14:30", "15:00"])
  })
})
