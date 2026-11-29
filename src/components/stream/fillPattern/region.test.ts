import { describe, expect, it } from "vitest"
import {
  flattenPathToRings,
  placedPointMap,
  regionBounds,
  regionContains,
  regionSpans,
  roundedRectRegion,
  sectorRegion,
  type FillRegion,
  type PolygonRegion
} from "./region"

const polygon = (points: number[][], extra: Partial<PolygonRegion> = {}): PolygonRegion => ({
  kind: "polygon",
  rings: [points.flat()],
  ...extra
})

describe("regionSpans", () => {
  it("returns a rect's full width only for bands inside it", () => {
    const rect: FillRegion = { kind: "rect", x: 10, y: 20, width: 30, height: 40 }
    expect(regionSpans(rect, 25, 30)).toEqual([10, 40])
    expect(regionSpans(rect, 15, 30)).toEqual([])
    expect(regionSpans(rect, 55, 65)).toEqual([])
  })

  it("narrows a circle to the chord at the band's far edge", () => {
    const circle: FillRegion = { kind: "circle", cx: 0, cy: 0, r: 5 }
    const [left, right] = regionSpans(circle, -3, 4)
    expect(left).toBeCloseTo(-3)
    expect(right).toBeCloseTo(3)
    expect(regionSpans(circle, 4, 6)).toEqual([])
  })

  it("takes the narrower end of a sloped polygon band", () => {
    // Right triangle: hypotenuse from (0, 0) to (10, 10), filled below-left.
    const triangle = polygon([[0, 0], [10, 10], [0, 10]])
    const [left, right] = regionSpans(triangle, 4, 6)
    expect(left).toBeCloseTo(0)
    expect(right).toBeCloseTo(4)
  })

  it("shrinks a band around a vertex that pokes into it", () => {
    // A notch whose tip at (5, 5) sits inside the band [4, 6].
    const notched = polygon([[0, 0], [10, 0], [10, 10], [5, 5], [0, 10]])
    const spans = regionSpans(notched, 4, 6)
    // Left and right of the notch are separate intervals; neither spans x = 5.
    expect(spans.length).toBe(4)
    expect(spans[1]).toBeLessThanOrEqual(5)
    expect(spans[2]).toBeGreaterThanOrEqual(5)
  })

  it("does not pair intervals from different trapezoids", () => {
    // Two slanted bars. At the top they cover [0,10] and [20,30]; at the
    // bottom [12,22] and [32,42]. No x is inside for the whole band.
    const bars: PolygonRegion = {
      kind: "polygon",
      rings: [
        [0, 0, 10, 0, 22, 10, 12, 10],
        [20, 0, 30, 0, 42, 10, 32, 10]
      ]
    }
    expect(regionSpans(bars, 0, 10)).toEqual([])
    const middle = regionSpans(bars, 4, 6)
    expect(middle.length).toBe(4)
    expect(middle[0]).toBeCloseTo(7.2)
    expect(middle[1]).toBeCloseTo(14.8)
  })

  it("excludes a hole", () => {
    const donut = sectorRegion(0, 0, 4, 10, 0, Math.PI * 2)!
    expect(regionContains(donut, 0, 0)).toBe(false)
    expect(regionContains(donut, 7, 0)).toBe(true)
    const spans = regionSpans(donut, -1, 1)
    expect(spans.length).toBe(4)
    expect(spans[1]).toBeLessThan(-3.9)
    expect(spans[2]).toBeGreaterThan(3.9)
  })

  it("applies a clip rect on both axes", () => {
    const rect: FillRegion = {
      kind: "rect", x: 0, y: 0, width: 100, height: 100,
      clip: { x: 40, y: 10, width: 20, height: 50 }
    }
    expect(regionSpans(rect, 20, 30)).toEqual([40, 60])
    expect(regionSpans(rect, 5, 30)).toEqual([])
    expect(regionBounds(rect)).toEqual({ x: 40, y: 10, width: 20, height: 50 })
  })
})

describe("region builders", () => {
  it("builds a pie wedge that contains its interior and not its complement", () => {
    const wedge = sectorRegion(0, 0, 0, 10, 0, Math.PI / 2)!
    expect(regionContains(wedge, 5, 5)).toBe(true)
    expect(regionContains(wedge, -5, 5)).toBe(false)
    expect(regionContains(wedge, 9, 9)).toBe(false)
    expect(wedge.anchor).toEqual([0, 0])
  })

  it("reduces a full pie to a circle", () => {
    expect(sectorRegion(3, 4, 0, 10, 0, Math.PI * 2)).toMatchObject({ kind: "circle", cx: 3, cy: 4, r: 10 })
  })

  it("cuts the rounded corners off a rect", () => {
    const rounded = roundedRectRegion(0, 0, 40, 40, { tl: 10, tr: 10 })
    expect(regionContains(rounded, 1, 1)).toBe(false)
    expect(regionContains(rounded, 39, 1)).toBe(false)
    expect(regionContains(rounded, 1, 39)).toBe(true)
    expect(regionContains(rounded, 20, 1)).toBe(true)
  })

  it("keeps a plain rect when no corner is rounded", () => {
    expect(roundedRectRegion(1, 2, 3, 4, {})).toEqual({ kind: "rect", x: 1, y: 2, width: 3, height: 4 })
  })

  it("flattens every subpath, closing open ones, and maps points", () => {
    const rings = flattenPathToRings(
      "M0,0 L10,0 L10,10 Z M20,0 C20,10 30,10 30,0",
      placedPointMap(100, 200)
    )
    expect(rings.length).toBe(2)
    expect(rings[0]).toEqual([100, 200, 110, 200, 110, 210])
    // The curve is sampled, starts at its M point and ends at its endpoint.
    expect(rings[1].slice(0, 2)).toEqual([120, 200])
    expect(rings[1].slice(-2)).toEqual([130, 200])
    expect(rings[1].length).toBeGreaterThan(8)
  })

  it("flattens SVG arcs", () => {
    const [ring] = flattenPathToRings("M10,0 A10,10 0 1 1 -10,0 A10,10 0 1 1 10,0 Z")
    for (let i = 0; i < ring.length; i += 2) {
      expect(Math.hypot(ring[i], ring[i + 1])).toBeCloseTo(10, 1)
    }
  })
})
