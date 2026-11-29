import { describe, expect, it } from "vitest"
import {
  fillRegionFromPath,
  fillRegionFromSector,
  layoutCellGrid,
  type FillRegion
} from "./cellGrid"

const rect: FillRegion = { kind: "rect", x: 0, y: 0, width: 100, height: 40 }

describe("layoutCellGrid", () => {
  it("returns positioned cells with the resolved pitch, size and bounds", () => {
    const grid = layoutCellGrid(rect, { pitch: 10, size: 6 })
    expect(grid.pitch).toEqual([10, 10])
    expect(grid.size).toBe(6)
    expect(grid.bounds).toEqual({ x: 0, y: 0, width: 100, height: 40 })
    expect(grid.cells).toHaveLength(40)
    const columns = new Set(grid.cells.map((cell) => cell.col))
    const rows = new Set(grid.cells.map((cell) => cell.row))
    expect([columns.size, rows.size]).toEqual([10, 4])
  })

  it("keeps every mark whole inside a rect", () => {
    const { cells, size } = layoutCellGrid(rect, { pitch: 7, size: 5 })
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) {
      expect(cell.x - size / 2).toBeGreaterThanOrEqual(0)
      expect(cell.x + size / 2).toBeLessThanOrEqual(100)
      expect(cell.y - size / 2).toBeGreaterThanOrEqual(0)
      expect(cell.y + size / 2).toBeLessThanOrEqual(40)
    }
  })

  it("keeps every mark whole inside a circle", () => {
    const circle: FillRegion = { kind: "circle", cx: 50, cy: 50, r: 40 }
    const { cells, size } = layoutCellGrid(circle, { pitch: 8, size: 6 })
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) {
      // The far corner of the mark's box is the worst case for a round edge.
      expect(Math.hypot(Math.abs(cell.x - 50) + size / 2, Math.abs(cell.y - 50) + size / 2))
        .toBeLessThanOrEqual(40 + 1e-9)
    }
  })

  it("reports where each cell sits across the region and a stable random", () => {
    const first = layoutCellGrid(rect, { pitch: 10, size: 6 }).cells
    const again = layoutCellGrid(rect, { pitch: 10, size: 6 }).cells
    expect(again).toEqual(first)
    for (const cell of first) {
      expect(cell.u).toBeGreaterThanOrEqual(0)
      expect(cell.u).toBeLessThanOrEqual(1)
      expect(cell.v).toBeGreaterThanOrEqual(0)
      expect(cell.v).toBeLessThanOrEqual(1)
      expect(cell.random).toBeGreaterThanOrEqual(0)
      expect(cell.random).toBeLessThan(1)
    }
    const leftmost = first.reduce((a, b) => (a.x < b.x ? a : b))
    const rightmost = first.reduce((a, b) => (a.x > b.x ? a : b))
    expect(leftmost.u).toBeLessThan(rightmost.u)
  })

  it("places more cells under the center fit than the whole fit", () => {
    const circle: FillRegion = { kind: "circle", cx: 50, cy: 50, r: 30 }
    const whole = layoutCellGrid(circle, { pitch: 12, size: 10 }).cells.length
    const center = layoutCellGrid(circle, { pitch: 12, size: 10, fit: "center" }).cells.length
    expect(center).toBeGreaterThan(whole)
  })

  it("scales pitch and size together", () => {
    const grid = layoutCellGrid(rect, { pitch: 5, size: 3, scale: 2 })
    expect(grid.pitch).toEqual([10, 10])
    expect(grid.size).toBe(6)
  })

  it("thins coverage with a density and leaves an empty region empty", () => {
    const full = layoutCellGrid(rect, { pitch: 5, size: 3 }).cells.length
    const half = layoutCellGrid(rect, { pitch: 5, size: 3, density: 0.5 }).cells.length
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan(full)
    // A region too small for one mark holds no cells.
    expect(layoutCellGrid({ kind: "rect", x: 0, y: 0, width: 2, height: 2 }, { pitch: 10, size: 6 }).cells)
      .toEqual([])
  })

  it("holds a padding gap between the edge and every mark", () => {
    const { cells, size } = layoutCellGrid(rect, { pitch: 10, size: 6, padding: 5 })
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) {
      expect(cell.x - size / 2).toBeGreaterThanOrEqual(5)
      expect(cell.y - size / 2).toBeGreaterThanOrEqual(5)
      expect(cell.x + size / 2).toBeLessThanOrEqual(95)
      expect(cell.y + size / 2).toBeLessThanOrEqual(35)
    }
  })
})

describe("fillRegionFromPath", () => {
  it("turns each subpath into a ring and keeps cells out of a hole", () => {
    const frame = fillRegionFromPath(
      "M0,0L100,0L100,100L0,100Z M30,30L70,30L70,70L30,70Z",
      "evenodd"
    )
    expect(frame.kind).toBe("polygon")
    const { cells, size } = layoutCellGrid(frame, { pitch: 10, size: 6 })
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) {
      const insideHole =
        cell.x + size / 2 > 30 && cell.x - size / 2 < 70 &&
        cell.y + size / 2 > 30 && cell.y - size / 2 < 70
      expect(insideHole).toBe(false)
    }
  })

  it("follows a sloped edge", () => {
    const triangle = fillRegionFromPath("M0,100L100,100L100,0Z")
    const { cells, size } = layoutCellGrid(triangle, { pitch: 8, size: 6 })
    expect(cells.length).toBeGreaterThan(0)
    // Inside the triangle, x + y >= 100 for every corner of the mark's box.
    for (const cell of cells) {
      expect(cell.x - size / 2 + (cell.y - size / 2)).toBeGreaterThanOrEqual(100 - 1e-9)
    }
  })
})

describe("fillRegionFromSector", () => {
  it("keeps cells between the inner and outer radius of a wedge", () => {
    const wedge = fillRegionFromSector(100, 100, 40, 90, 0, Math.PI / 2)
    expect(wedge).not.toBeNull()
    const { cells, size } = layoutCellGrid(wedge!, { pitch: 9, size: 6 })
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) {
      // The whole dot, not just its center, sits inside the ring.
      const radius = Math.hypot(cell.x - 100, cell.y - 100)
      expect(radius - size / 2).toBeGreaterThanOrEqual(40 - 1e-9)
      expect(radius + size / 2).toBeLessThanOrEqual(90 + 1e-9)
      // Canvas convention: 0 at 3 o'clock, clockwise, so this is the lower right.
      expect(cell.x).toBeGreaterThan(100)
      expect(cell.y).toBeGreaterThan(100)
    }
  })

  it("returns null for an empty wedge", () => {
    expect(fillRegionFromSector(0, 0, 0, 50, 1, 1)).toBeNull()
    expect(fillRegionFromSector(0, 0, 0, 0, 0, 1)).toBeNull()
  })
})
