import { scaleLinear, scaleUtc, type ScaleLinear } from "d3-scale"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { generateXYTicks } from "../xyAxisTicks"
import { resolveAutoDateTickFormatter } from "../xyDateTicks"
import { xScaleExtension } from "../xScaleExtension"
import type { XZone } from "../xZoneTypes"
import { createZonedScale } from "./zonedScale"
import { placeZones, visibleZoneSpans, zoneShares, zoneSignature } from "./zoneLayout"

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

/** Lay zones out over `domain` and `range`, and build the scale for them. */
function layout(zones: XZone[], domain: [number, number], range: [number, number] = [0, 1000]) {
  const spans = visibleZoneSpans(zones, domain)
  const shares = zoneShares(spans)
  const placed = placeZones(spans, shares, range)
  const inner = scaleLinear().domain(placed.stops).range(placed.pixels) as ScaleLinear<number, number>
  const scale = createZonedScale(inner, placed.zones, {
    separators: spans.map((span) => span.zone.separator),
    labels: spans.map((span) => span.zone.showLabel !== false)
  })
  return { spans, shares, ...placed, scale }
}

describe("visibleZoneSpans", () => {
  it("makes consecutive spans, with the last zone running to the axis end", () => {
    const spans = visibleZoneSpans([{ to: 60 }, { to: 80 }, {}], [0, 100])
    expect(spans.map((span) => [span.index, span.from, span.to])).toEqual([[0, 0, 60], [1, 60, 80], [2, 80, 100]])
  })

  it("clips to the visible extent and drops zones outside it", () => {
    const spans = visibleZoneSpans([{ to: 60 }, { to: 80 }, {}], [70, 100])
    expect(spans.map((span) => [span.index, span.from, span.to])).toEqual([[1, 70, 80], [2, 80, 100]])
  })

  it("treats an out-of-order boundary as an empty zone", () => {
    const spans = visibleZoneSpans([{ to: 60 }, { to: 40 }, {}], [0, 100])
    expect(spans.map((span) => span.index)).toEqual([0, 2])
  })
})

describe("zoneShares", () => {
  it("follows the visible spans when nothing else is set", () => {
    const shares = zoneShares(visibleZoneSpans([{ to: 50, minShare: 0 }, { minShare: 0 }], [0, 100]))
    expect(shares).toEqual([0.5, 0.5])
  })

  it("floors a short zone at its minimum share and takes the width from the rest", () => {
    const shares = zoneShares(visibleZoneSpans([{ to: 90 }, { to: 92 }, {}], [0, 100]))
    expect(shares[1]).toBeCloseTo(0.15)
    expect(shares[2]).toBeCloseTo(0.15)
    expect(sum(shares)).toBeCloseTo(1)
    expect(shares[0]).toBeCloseTo(0.7)
  })

  it("uses weights in place of spans", () => {
    const shares = zoneShares(visibleZoneSpans([
      { to: 10, weight: 1, minShare: 0 }, { weight: 3, minShare: 0 }
    ], [0, 100]))
    expect(shares).toEqual([0.25, 0.75])
  })

  it("gives a focused zone 60% and shrinks a distant zone more than a neighbour", () => {
    const zones: XZone[] = [{ to: 46 }, { to: 61 }, { focus: true }]
    const rest = zoneShares(visibleZoneSpans(zones.map((zone) => ({ ...zone, focus: undefined })), [0, 100]))
    const focused = zoneShares(visibleZoneSpans(zones, [0, 100]))
    expect(focused[2]).toBeCloseTo(0.6)
    expect(sum(focused)).toBeCloseTo(1)
    // The neighbour (index 1) keeps a larger part of its resting share than
    // the far zone (index 0) does.
    expect(focused[1] / rest[1]).toBeGreaterThan(focused[0] / rest[0])
    expect(focused[1]).toBeGreaterThanOrEqual(0.15 - 1e-9)
  })

  it("takes a numeric focus as the share, never shrinking a zone that is already wider", () => {
    const partial = zoneShares(visibleZoneSpans([{ to: 50, minShare: 0 }, { focus: 0.7, minShare: 0 }], [0, 100]))
    expect(partial[1]).toBeCloseTo(0.7)
    const wide = zoneShares(visibleZoneSpans([{ to: 10, minShare: 0 }, { focus: 0.5, minShare: 0 }], [0, 100]))
    expect(wide[1]).toBeCloseTo(0.9)
  })

  it("scales floors down together when they cannot all fit", () => {
    const shares = zoneShares(visibleZoneSpans([
      { to: 1, minShare: 0.6 }, { to: 2, minShare: 0.6 }, { minShare: 0.6 }
    ], [0, 100]))
    expect(sum(shares)).toBeCloseTo(1)
    expect(shares[0]).toBeCloseTo(1 / 3)
    expect(shares[1]).toBeCloseTo(1 / 3)
  })

  it("has a signature that changes with focus and weights but not with the extent", () => {
    const zones: XZone[] = [{ to: 50 }, {}]
    const a = zoneSignature(visibleZoneSpans(zones, [0, 100]))
    expect(zoneSignature(visibleZoneSpans(zones, [10, 100]))).toBe(a)
    expect(zoneSignature(visibleZoneSpans([{ to: 50, focus: true }, {}], [0, 100]))).not.toBe(a)
    expect(zoneSignature(visibleZoneSpans([{ to: 50, weight: 2 }, {}], [0, 100]))).not.toBe(a)
  })
})

describe("placeZones", () => {
  it("lays zones edge to edge across the range", () => {
    const { zones, stops, pixels } = layout([{ to: 50, minShare: 0 }, { minShare: 0 }], [0, 100])
    expect(stops).toEqual([0, 50, 100])
    expect(pixels).toEqual([0, 500, 1000])
    expect(zones.map((zone) => [zone.x, zone.width, zone.share])).toEqual([[0, 500, 0.5], [500, 500, 0.5]])
  })

  it("reports left edges when the axis runs right to left", () => {
    const { zones, pixels } = layout([{ to: 25, minShare: 0 }, { minShare: 0 }], [0, 100], [1000, 0])
    expect(pixels).toEqual([1000, 750, 0])
    expect(zones.map((zone) => [zone.x, zone.width])).toEqual([[750, 250], [0, 750]])
  })
})

describe("createZonedScale", () => {
  const zones: XZone[] = [{ to: 80, weight: 1, minShare: 0 }, { weight: 1, minShare: 0 }]

  it("maps each zone's span linearly onto its own share", () => {
    const { scale } = layout(zones, [0, 100])
    expect(scale(0)).toBe(0)
    expect(scale(40)).toBe(250)
    expect(scale(80)).toBe(500)
    expect(scale(90)).toBe(750)
    expect(scale(100)).toBe(1000)
  })

  it("reports a two-value domain and range, as every consumer expects", () => {
    const { scale } = layout(zones, [0, 100])
    expect(scale.domain()).toEqual([0, 100])
    expect(scale.range()).toEqual([0, 1000])
  })

  it("inverts across zones, including when the method is detached", () => {
    const { scale } = layout(zones, [0, 100])
    const invert = scale.invert
    for (const value of [0, 12, 40, 80, 85, 99, 100]) {
      expect(invert(scale(value))).toBeCloseTo(value, 9)
    }
  })

  it("keeps each zone's share when the range changes, on the scale and its copies", () => {
    const { scale } = layout(zones, [0, 100])
    const copy = scale.copy()
    copy.range([0, 400])
    expect(copy(80)).toBeCloseTo(200)
    expect(copy.range()).toEqual([0, 400])
    expect(scale(80)).toBe(500)
    expect(xScaleExtension(copy)?.zones).toHaveLength(2)
  })

  it("ignores setters that would lose the zones", () => {
    const { scale } = layout(zones, [0, 100])
    expect(scale.domain([0, 10])).toBe(scale)
    expect(scale.nice()).toBe(scale)
    expect(scale.domain()).toEqual([0, 100])
  })

  it("wraps a time scale the same way", () => {
    const day = 86_400_000
    const spans = visibleZoneSpans([{ to: day, minShare: 0, weight: 1 }, { minShare: 0, weight: 3 }], [0, 2 * day])
    const placed = placeZones(spans, zoneShares(spans), [0, 800])
    const inner = scaleUtc().domain(placed.stops).range(placed.pixels) as unknown as ScaleLinear<number, number>
    const scale = createZonedScale(inner, placed.zones, { separators: [], labels: [] })
    expect(scale(day)).toBe(200)
    expect(+scale.invert(500)).toBeCloseTo(day * 1.5)
  })
})

describe("zone ticks and chrome", () => {
  it("spaces ticks by each zone's own width and keeps them off zone edges", () => {
    const { scale, zones } = layout([{ to: 900, weight: 1, minShare: 0 }, { weight: 1, minShare: 0 }], [0, 1000])
    const ticks = xScaleExtension(scale)!.ticks(10, false)
    const inZone = (index: number) => ticks.filter((value) => value >= zones[index].from && value <= zones[index].to)
    // Both zones are 500 px wide, so both get ticks although one spans 900
    // units and the other 100.
    expect(inZone(0).length).toBeGreaterThan(1)
    expect(inZone(1).length).toBeGreaterThan(1)
    for (const value of ticks) {
      const px = scale(value)
      const zone = zones.find((candidate) => px >= candidate.x && px <= candidate.x + candidate.width)!
      expect(px - zone.x).toBeGreaterThanOrEqual(16)
      expect(zone.x + zone.width - px).toBeGreaterThanOrEqual(16)
    }
  })

  it("gives a zone too narrow for a label no ticks", () => {
    const { scale, zones } = layout([{ to: 50, weight: 1, minShare: 0 }, { weight: 19, minShare: 0 }], [0, 100])
    expect(zones[0].width).toBe(50)
    const ticks = xScaleExtension(scale)!.ticks(8, false)
    expect(ticks.every((value) => value > 50)).toBe(true)
  })

  it("draws a separator at each zone after the first, and labels that fit", () => {
    const { scale } = layout([
      { to: 50, label: "Past", minShare: 0, weight: 1 },
      { label: "Forecast", minShare: 0, weight: 1 }
    ], [0, 100])
    const markup = renderToStaticMarkup(<svg>{xScaleExtension(scale)!.chrome({ height: 200, labels: true })}</svg>)
    expect(markup.match(/class="semiotic-zone-separator"/g)).toHaveLength(1)
    expect(markup).toContain('x1="500"')
    expect(markup).toContain(">Past<")
    expect(markup).toContain(">Forecast<")
  })

  it("honors per-zone separator and label switches, and the frame's label switch", () => {
    const { scale } = layout([
      { to: 50, label: "Past", minShare: 0, weight: 1 },
      { label: "Forecast", minShare: 0, weight: 1, separator: false, showLabel: false }
    ], [0, 100])
    const extension = xScaleExtension(scale)!
    const markup = renderToStaticMarkup(<svg>{extension.chrome({ height: 200, labels: true })}</svg>)
    expect(markup).not.toContain('class="semiotic-zone-separator"')
    expect(markup).toContain(">Past<")
    expect(markup).not.toContain(">Forecast<")
    expect(renderToStaticMarkup(<svg>{extension.chrome({ height: 200, labels: false })}</svg>)).toBe("<svg></svg>")
  })

  it("drops a label wider than its zone", () => {
    const { scale } = layout([
      { to: 2, label: "A long zone name", minShare: 0, weight: 1 },
      { minShare: 0, weight: 30 }
    ], [0, 100])
    const markup = renderToStaticMarkup(<svg>{xScaleExtension(scale)!.chrome({ height: 200, labels: true })}</svg>)
    expect(markup).not.toContain("A long zone name")
  })
})

describe("zone tick budgets", () => {
  // Three zones of 400, 100 and 500 px over 1000 units.
  const zones: XZone[] = [
    { to: 800, weight: 4, minShare: 0 },
    { to: 900, weight: 1, minShare: 0 },
    { weight: 5, minShare: 0 }
  ]
  const perZone = (ticks: number[]) => [
    ticks.filter((value) => value < 800).length,
    ticks.filter((value) => value >= 800 && value < 900).length,
    ticks.filter((value) => value >= 900).length
  ]

  it("ticks each zone as its own short axis when no count is asked for", () => {
    const { scale } = layout(zones, [0, 1000])
    const counts = perZone(xScaleExtension(scale)!.ticks(undefined, false))
    // The narrow zone has room for one label; the wide ones for several.
    expect(counts[0]).toBeGreaterThanOrEqual(3)
    expect(counts[1]).toBe(1)
    expect(counts[2]).toBeGreaterThanOrEqual(3)
  })

  it("shares a requested count out by width", () => {
    const { scale } = layout(zones, [0, 1000])
    const few = perZone(xScaleExtension(scale)!.ticks(4, false))
    const auto = perZone(xScaleExtension(scale)!.ticks(undefined, false))
    expect(few[0]).toBeLessThan(auto[0])
    expect(few[0]).toBeGreaterThan(0)
    expect(few[2]).toBeGreaterThan(0)
  })

  it("draws no ticks for a count of zero", () => {
    const { scale } = layout(zones, [0, 1000])
    expect(xScaleExtension(scale)!.ticks(0, false)).toEqual([])
  })

  it("asks for more ticks when round steps miss a short zone", () => {
    const hour = 3_600_000
    const start = Date.UTC(2026, 10, 24, 12, 37)
    // Two hours in 150 px: one tick asks for a 3-hour step, which has no
    // boundary in the zone. Two ask for hours, and 13:00 and 14:00 land.
    const { scale } = layout([{ minShare: 0 }], [start, start + 2 * hour], [0, 150])
    const ticks = xScaleExtension(scale)!.ticks(1, true)
    expect(ticks.map((value) => new Date(value).toISOString().slice(11, 16))).toEqual(["13:00", "14:00"])
  })
})

describe("axis ticks on a zoned time axis", () => {
  const minute = 60_000
  const start = Date.UTC(2026, 10, 24, 0, 0)
  const now = Date.UTC(2026, 10, 24, 14, 37)
  const end = Date.UTC(2026, 10, 25, 0, 0)
  const zones: XZone[] = [
    { to: now - 120 * minute, label: "Past" },
    { to: now, label: "Live" },
    { label: "Forecast" }
  ]
  const { scale } = layout(zones, [start, end], [0, 976])
  const labels = (options: Partial<Parameters<typeof generateXYTicks>[0]> = {}) =>
    generateXYTicks({ scale, size: 976, horizontal: true, ...options }).map((tick) => tick.label)

  it("labels each tick by its own precision, where the day-long formatter would repeat the date", () => {
    // The frame's automatic formatter for this extent prints "Nov 24" for
    // every tick, and repeated labels are dropped: one label on the axis.
    const format = resolveAutoDateTickFormatter({ xIsDate: false, streaming: true, domain: [start, end] })
    const shown = labels({ format })
    expect(shown).toEqual(["03:00", "06:00", "09:00", "12:00", "14:00", "18:00", "21:00"])
  })

  it("places ticks on the calendar for an epoch axis with no formatter", () => {
    expect(labels()).toEqual(["03:00", "06:00", "09:00", "12:00", "14:00", "18:00", "21:00"])
  })

  it("keeps a caller's formatter, on calendar-aligned ticks", () => {
    const shown = labels({ format: (value) => `t${new Date(Number(value)).getUTCHours()}` })
    expect(shown).toEqual(["t3", "t6", "t9", "t12", "t14", "t18", "t21"])
  })

  it("honors explicit tick values", () => {
    const ticks = generateXYTicks({
      scale, size: 976, horizontal: true, axis: { orient: "bottom", tickValues: [now] }
    })
    expect(ticks).toHaveLength(1)
    expect(ticks[0].label).toBe("14:37")
  })

  it("leaves a plain numeric zoned axis numeric", () => {
    const numeric = layout([{ to: 80, minShare: 0, weight: 1 }, { minShare: 0, weight: 1 }], [0, 100])
    const ticks = generateXYTicks({ scale: numeric.scale, size: 1000, horizontal: true })
    expect(ticks.length).toBeGreaterThan(2)
    for (const tick of ticks) expect(String(tick.label)).toMatch(/^\d+$/)
  })
})
