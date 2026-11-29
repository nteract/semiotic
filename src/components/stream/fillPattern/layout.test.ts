import { describe, expect, it } from "vitest"
import { symbolPathString } from "../symbolPath"
import { forEachPlacedCell, layoutCells, symbolArea, type CellLayout } from "./layout"
import { flattenPathToRings, regionContains, sectorRegion, type FillRegion } from "./region"
import { resolveFillPattern, type FillPattern, type ResolvedFillPattern } from "./types"

const resolve = (pattern: FillPattern = {}): ResolvedFillPattern => resolveFillPattern(pattern)!

/** Every cell center of a layout. */
function centers(layout: CellLayout): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const run of layout.runs) {
    for (let i = 0; i < run.count; i++) out.push([run.x + i * layout.pitchX, run.y])
  }
  return out
}

/** Does the square mark of half-extent `half` around every cell lie inside the region? */
function everyMarkInside(region: FillRegion, layout: CellLayout, half: number): boolean {
  const reach = half - 1e-6
  return centers(layout).every(([x, y]) =>
    [-1, 0, 1].every((dx) =>
      [-1, 0, 1].every((dy) => regionContains(region, x + dx * reach, y + dy * reach))
    )
  )
}

describe("layoutCells", () => {
  it("fills a rect that is a whole number of cells", () => {
    const layout = layoutCells(
      { kind: "rect", x: 10, y: 20, width: 40, height: 20 },
      resolve({ pitch: 4, size: 2 })
    )
    expect(layout.count).toBe(10 * 5)
    expect(layout.runs.length).toBe(5)
    expect(layout.runs[0]).toMatchObject({ x: 12, y: 22, count: 10 })
  })

  it("centers leftover space on a rect", () => {
    // 43 px across holds 10 cells of 4 px; the 3 px left over splits evenly.
    const layout = layoutCells(
      { kind: "rect", x: 0, y: 0, width: 43, height: 8 },
      resolve({ pitch: 4, size: 2 })
    )
    expect(layout.runs[0].count).toBe(10)
    expect(layout.runs[0].x).toBeCloseTo(3.5)
    const last = layout.runs[0].x + 9 * 4
    expect(43 - last).toBeCloseTo(3.5)
  })

  it("shares one lattice across marks when anchored to the plot", () => {
    const pattern = resolve({ pitch: 4, size: 2, anchor: "plot" })
    const a = layoutCells({ kind: "rect", x: 1, y: 3, width: 30, height: 30 }, pattern)
    const b = layoutCells({ kind: "rect", x: 33, y: 9, width: 30, height: 30 }, pattern)
    for (const layout of [a, b]) {
      for (const [x, y] of centers(layout)) {
        expect((x - 2) % 4).toBeCloseTo(0)
        expect((y - 2) % 4).toBeCloseTo(0)
      }
    }
  })

  it.each<[string, FillRegion]>([
    ["a circle", { kind: "circle", cx: 50, cy: 50, r: 23.4 }],
    ["a pie wedge", sectorRegion(50, 50, 0, 40, 0.3, 2.1)!],
    ["a donut wedge", sectorRegion(50, 50, 18, 40, -1, 1.4)!],
    ["a full donut", sectorRegion(50, 50, 14, 40, 0, Math.PI * 2)!],
    ["a sloped area", { kind: "polygon", rings: [[0, 40, 30, 12, 60, 25, 100, 5, 100, 80, 0, 80]] }],
    [
      "a concave polygon",
      { kind: "polygon", rings: [[0, 0, 60, 0, 60, 60, 30, 20, 0, 60]] }
    ]
  ])("never lets a cell mark cross the edge of %s", (_name, region) => {
    const pattern = resolve({ pitch: 3.5, size: 2.5 })
    const layout = layoutCells(region, pattern)
    expect(layout.count).toBeGreaterThan(20)
    expect(everyMarkInside(region, layout, 1)).toBe(true)
  })

  it("keeps cells clear of the outline by half the stroke width", () => {
    const region: FillRegion = { kind: "rect", x: 0, y: 0, width: 40, height: 40 }
    const pattern = resolve({ pitch: 4, size: 4, anchor: "plot" })
    expect(layoutCells(region, pattern).count).toBe(100)
    // A 2 px stroke leaves 1 px on each side: the edge rows no longer fit.
    expect(layoutCells(region, pattern, 2).count).toBe(64)
    expect(layoutCells(region, resolve({ pitch: 4, size: 4, anchor: "plot", padding: 0 }), 2).count).toBe(100)
  })

  it("keeps a cell whose center is inside under the center fit", () => {
    const circle: FillRegion = { kind: "circle", cx: 0, cy: 0, r: 10 }
    const whole = layoutCells(circle, resolve({ pitch: 4, size: 3.5 }))
    const center = layoutCells(circle, resolve({ pitch: 4, size: 3.5, fit: "center" }))
    expect(center.count).toBeGreaterThan(whole.count)
    for (const [x, y] of centers(center)) expect(Math.hypot(x, y)).toBeLessThan(10)
  })

  it("respects a clip rect", () => {
    const layout = layoutCells(
      { kind: "rect", x: 0, y: 0, width: 80, height: 40, lattice: "plot", clip: { x: 40, y: 0, width: 40, height: 40 } },
      resolve({ pitch: 4, size: 2 })
    )
    expect(layout.count).toBe(100)
    for (const [x] of centers(layout)) expect(x).toBeGreaterThan(40)
  })

  it("centers on a transition's target bounds", () => {
    const pattern = resolve({ pitch: 4, size: 2 })
    const target = { x: 0, y: 0, width: 43, height: 40 }
    const settled = layoutCells({ kind: "rect", ...target }, pattern)
    const growing = layoutCells(
      { kind: "rect", x: 0, y: 30, width: 43, height: 10, anchorBounds: target },
      pattern
    )
    // The partial rect reveals cells of the settled lattice, not shifted ones.
    const settledKeys = new Set(centers(settled).map(([x, y]) => `${x},${y}`))
    expect(growing.count).toBeGreaterThan(0)
    for (const [x, y] of centers(growing)) expect(settledKeys.has(`${x},${y}`)).toBe(true)
  })

  it("coarsens instead of laying out millions of cells", () => {
    const layout = layoutCells(
      { kind: "rect", x: 0, y: 0, width: 4000, height: 4000 },
      resolve({ pitch: 1, size: 0.5 })
    )
    expect(layout.scale).toBeGreaterThan(1)
    expect(layout.count).toBeLessThanOrEqual(400_000)
  })

  it("returns no cells for an empty region", () => {
    expect(layoutCells({ kind: "rect", x: 0, y: 0, width: 0, height: 10 }, resolve()).count).toBe(0)
  })
})

describe("symbolArea", () => {
  /** The farthest a shape drawn at this area reaches from its center. */
  const reach = (shape: string, area: number) => {
    let farthest = 0
    for (const ring of flattenPathToRings(symbolPathString(shape, area))) {
      for (let i = 0; i + 1 < ring.length; i += 2) {
        farthest = Math.max(farthest, Math.hypot(ring[i], ring[i + 1]))
      }
    }
    return farthest
  }

  it.each(["square", "triangle", "diamond", "star", "cross", "wye", "chevron"])(
    "sizes a %s to span the cell mark's size",
    (shape) => {
      // Whatever its outline, the shape reaches exactly half of `size`.
      expect(reach(shape, symbolArea(shape, 12))).toBeCloseTo(6, 1)
    }
  )

  it("sizes a dot by its diameter", () => {
    expect(symbolArea("dot", 10)).toBeCloseTo(Math.PI * 25)
  })
})

describe("forEachPlacedCell", () => {
  const region: FillRegion = { kind: "rect", x: 0, y: 0, width: 64, height: 64 }
  const count = (pattern: ResolvedFillPattern, where?: (y: number) => boolean) => {
    let total = 0
    forEachPlacedCell(layoutCells(region, pattern), pattern, null, (cell) => {
      if (!where || where(cell.y)) total++
    })
    return total
  }

  it("keeps every cell at full density", () => {
    expect(count(resolve({ pitch: 4, size: 2, cell: () => ({}) }))).toBe(256)
  })

  it("keeps an exact share under ordered thinning", () => {
    expect(count(resolve({ pitch: 4, size: 2, density: 0.5 }))).toBe(128)
    expect(count(resolve({ pitch: 4, size: 2, density: 0.25 }))).toBe(64)
  })

  it("thins toward the top of an upward ramp", () => {
    const pattern = resolve({ pitch: 4, size: 2, density: { from: 1, to: 0 } })
    const bottom = count(pattern, (y) => y > 48)
    const top = count(pattern, (y) => y < 16)
    expect(bottom).toBeGreaterThan(top * 3)
    expect(top).toBeGreaterThan(0)
  })

  it("reverses with the direction", () => {
    const pattern = resolve({ pitch: 4, size: 2, density: { from: 1, to: 0, direction: "down" } })
    expect(count(pattern, (y) => y < 16)).toBeGreaterThan(count(pattern, (y) => y > 48) * 3)
  })

  it("is deterministic for random thinning", () => {
    const pattern = resolve({ pitch: 4, size: 2, density: { from: 0.4, to: 0.4, order: "random" } })
    const kept = count(pattern)
    expect(kept).toBe(count(pattern))
    expect(kept).toBeGreaterThan(60)
    expect(kept).toBeLessThan(150)
  })

  it("checks the callback's final size and glyph footprint against the inset region", () => {
    const region: FillRegion = { kind: "rect", x: 0, y: 0, width: 20, height: 20 }
    const glyph = { viewBox: [20, 10] as [number, number], parts: [{ d: "M0 0H20V10H0Z" }] }
    const pattern = resolve({ pitch: 4, size: 2, padding: 1, cell: () => ({ shape: glyph, size: 6 }) })
    const positions: number[][] = []
    forEachPlacedCell(layoutCells(region, pattern), pattern, null, cell => positions.push([cell.x, cell.y]))
    expect(positions).toEqual([[10, 6], [10, 10], [10, 14]])
    const enlarged = resolve({ pitch: 4, size: 2, cell: () => ({ size: 10 }) })
    let count = 0
    forEachPlacedCell(layoutCells({ ...region, width: 8, height: 8 }, enlarged), enlarged, null, () => count++)
    expect(count).toBe(0)
  })

  it("passes position, datum and a stable random to a per-cell recipe", () => {
    const seen: number[] = []
    const datum = { id: 1 }
    const pattern = resolve({
      pitch: 16,
      size: 4,
      cell: (cell) => {
        expect(cell.datum).toBe(datum)
        expect(cell.u).toBeGreaterThanOrEqual(0)
        expect(cell.v).toBeLessThanOrEqual(1)
        seen.push(cell.random)
        return cell.col % 2 === 0 ? { color: "red", size: 8 } : null
      }
    })
    const marks: Array<{ color?: string; size: number }> = []
    forEachPlacedCell(layoutCells(region, pattern), pattern, datum, (cell) => marks.push(cell))
    expect(seen.length).toBe(16)
    expect(new Set(seen).size).toBe(16)
    expect(marks.length).toBe(8)
    expect(marks[0]).toMatchObject({ color: "red", size: 8 })
  })
})
