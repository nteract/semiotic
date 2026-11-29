import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { createMockCanvasContext, recordCanvasOps, type CanvasContextMock } from "../../../test-utils/canvasMock"
import { idlePatternMotion, notePatternPaint, patternFrameDue } from "../patternFrameRefresh"
import { paintSceneWithBackend } from "../renderBackend"
import type { Style } from "../types"
import { fillPatternEngine } from "./engine"
import { forEachPlacedCell, layoutCells, type CellLayout } from "./layout"
import type { FillRegion } from "./region"
import { FILL_PATTERN_MOTION_STEP_MS, fillPatternMotionClock, installFillPatternEngine } from "./runtime"
import { fillPatternToSVG } from "./svg"
import {
  fillPatternBackdropStyle,
  pulseAt,
  resolveFillPattern,
  type FillPattern,
  type FillPatternSpec,
  type ResolvedFillPattern
} from "./types"

type MockContext = CanvasContextMock & CanvasRenderingContext2D
const mockContext = () => createMockCanvasContext() as MockContext
const calls = (ctx: MockContext, method: string) =>
  (ctx[method as keyof MockContext] as unknown as ReturnType<typeof vi.fn>).mock.calls

const resolve = (pattern: FillPatternSpec): ResolvedFillPattern => resolveFillPattern(pattern)!

interface Seen { col: number; row: number; y: number; opacity: number }

function cells(region: FillRegion, pattern: ResolvedFillPattern, time?: number): Seen[] {
  const out: Seen[] = []
  forEachPlacedCell(layoutCells(region, pattern), pattern, null, (cell, context) => {
    out.push({ col: context.col, row: context.row, y: cell.y, opacity: cell.opacity })
  }, time)
  return out
}

const id = (cell: Seen) => `${cell.col},${cell.row}`
const column: FillRegion = { kind: "rect", x: 0, y: 0, width: 32, height: 96 }

describe("presets and options", () => {
  it("resolves the grid preset: whole squares on a regular lattice, still", () => {
    expect(resolve("grid")).toMatchObject({ shape: "square", pitchX: 4, pitchY: 4, size: 3, shade: null, motion: null })
  })

  it("resolves the pulse preset: the same lattice, shaded upward and pulsing", () => {
    expect(resolve("pulse")).toMatchObject({
      shape: "square",
      size: 3,
      shade: { from: 1, to: 0.35, direction: "up" },
      motion: { period: 1600, amount: 0.5 }
    })
    // One lattice for both: neighbouring marks in different states line up.
    expect(resolve("pulse").pitchX).toBe(resolve("grid").pitchX)
  })

  it("reads opacity as a number or a ramp", () => {
    expect(resolve({ opacity: 0.4 })).toMatchObject({ opacity: 0.4, shade: null })
    expect(resolve({ opacity: { from: 0.2, to: 0.9, direction: "right" } })).toMatchObject({
      opacity: 1,
      shade: { from: 0.2, to: 0.9, direction: "right" }
    })
    // A flat ramp is a plain opacity.
    expect(resolve({ opacity: { from: 0.5, to: 0.5 } })).toMatchObject({ opacity: 0.5, shade: null })
    expect(resolve({ opacity: { from: 1, to: 0, direction: "sideways" as never } }).shade?.direction).toBe("up")
  })

  it("reads motion as true, a config, or nothing, and keeps a zero amount for a recipe's clock", () => {
    expect(resolve({ motion: true }).motion).toEqual({ period: 1600, amount: 0.5 })
    expect(resolve({ motion: { period: 800, amount: 0.2 } }).motion).toEqual({ period: 800, amount: 0.2 })
    expect(resolve({ motion: { amount: 0 } }).motion).toEqual({ period: 1600, amount: 0 })
    expect(resolve({ motion: false }).motion).toBeNull()
    expect(resolve({}).motion).toBeNull()
  })

  it("anchors each axis on its own", () => {
    expect(resolve({ anchor: "plot" })).toMatchObject({ anchorX: "plot", anchorY: "plot" })
    expect(resolve({ anchor: ["mark", "plot"] })).toMatchObject({ anchorX: "mark", anchorY: "plot" })
    expect(resolve({ anchor: ["sideways", "plot"] as never })).toMatchObject({ anchorX: "auto", anchorY: "plot" })
  })

  it("gives patterns that differ only in shade, motion or edge different keys", () => {
    const base: FillPattern = { density: { from: 1, to: 0.2 } }
    const keys = [
      resolve(base).key,
      resolve({ ...base, motion: true }).key,
      resolve({ ...base, motion: { period: 900 } }).key,
      resolve({ ...base, motion: { amount: 0 } }).key,
      resolve({ ...base, opacity: { from: 1, to: 0.3 } }).key,
      resolve({ ...base, opacity: { from: 1, to: 0.3, direction: "down" } }).key,
      resolve({ density: { from: 1, to: 0.2, edge: true } }).key,
      resolve({ ...base, anchor: ["mark", "plot"] }).key
    ]
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe("a shaded lattice", () => {
  const shaded = resolve({ opacity: { from: 1, to: 0.3, direction: "up" } })

  it("keeps every cell and shades them from the ramp's start to its end", () => {
    const drawn = cells(column, shaded)
    expect(drawn).toHaveLength(cells(column, resolve("grid")).length)
    const byRow = new Map<number, number>()
    for (const cell of drawn) byRow.set(cell.y, cell.opacity)
    const rows = [...byRow.entries()].sort((a, b) => b[0] - a[0]).map(([, opacity]) => opacity)
    // Bottom row full, top row near the ramp's end, never brighter going up.
    expect(rows[0]).toBe(1)
    expect(rows[rows.length - 1]).toBeLessThanOrEqual(0.4)
    for (let i = 1; i < rows.length; i++) expect(rows[i]).toBeLessThanOrEqual(rows[i - 1])
  })

  it("rounds the shade to tenths, so cells batch and group", () => {
    const levels = new Set(cells(column, shaded).map((cell) => cell.opacity))
    expect(levels.size).toBeLessThanOrEqual(11)
    for (const level of levels) expect(Math.round(level * 10) / 10).toBe(level)
  })

  it("runs the way the ramp points", () => {
    const right = cells(column, resolve({ opacity: { from: 0.2, to: 1, direction: "right" } }))
    const first = right.filter((cell) => cell.col === 0).map((cell) => cell.opacity)
    const last = right.filter((cell) => cell.col === 7).map((cell) => cell.opacity)
    expect(Math.max(...first)).toBeLessThan(Math.min(...last))
  })
})

describe("per-axis anchoring", () => {
  // 30 px wide at pitch 4: seven columns with 1 px left over on each side.
  const bar: FillRegion = { kind: "rect", x: 101, y: 13, width: 30, height: 40 }
  const origin = (anchor: FillPattern["anchor"]) => {
    const layout = layoutCells(bar, resolve({ pitch: 4, size: 2, anchor }))
    return [layout.originX, layout.originY]
  }

  it("centers both axes on the mark by default, and puts both on the plot when asked", () => {
    expect(origin("mark")).toEqual([102, 13])
    expect(origin("plot")).toEqual([0, 0])
  })

  it("centers columns in the bar while rows stay on the plot's lattice", () => {
    expect(origin(["mark", "plot"])).toEqual([102, 0])
    expect(origin(["plot", "mark"])).toEqual([0, 13])
  })

  it("gives neighbouring bars the same rows", () => {
    const pattern = resolve({ pitch: 4, size: 2, anchor: ["mark", "plot"] })
    const rowsOf = (region: FillRegion) =>
      new Set(layoutCells(region, pattern).runs.map((run) => run.y))
    const short: FillRegion = { kind: "rect", x: 140, y: 31, width: 30, height: 22 }
    for (const y of rowsOf(short)) expect(rowsOf(bar).has(y)).toBe(true)
  })
})

describe("a ramp's edge row", () => {
  const ramp = (edge: boolean, direction: "up" | "down" | "left" | "right" = "up") =>
    resolve({ pitch: 4, size: 2, density: { from: 1, to: 0, direction, order: "random", edge } })

  it("keeps every cell of the row the ramp ends on", () => {
    const top = Math.min(...cells(column, ramp(true)).map((cell) => cell.y))
    const onTop = (edge: boolean) => cells(column, ramp(edge)).filter((cell) => cell.y === top).length
    expect(onTop(true)).toBe(8)
    // Without it the ramp has thinned the top row almost away.
    expect(onTop(false)).toBeLessThan(3)
  })

  it("leaves the rest of the ramp as it was", () => {
    const top = Math.min(...cells(column, ramp(true)).map((cell) => cell.y))
    const below = (edge: boolean) => cells(column, ramp(edge)).filter((cell) => cell.y !== top).map(id)
    expect(below(true)).toEqual(below(false))
  })

  it("follows the ramp's direction", () => {
    const down = cells(column, ramp(true, "down"))
    const bottom = Math.max(...down.map((cell) => cell.y))
    expect(down.filter((cell) => cell.y === bottom)).toHaveLength(8)
    const right = cells(column, ramp(true, "right"))
    const lastCol = Math.max(...right.map((cell) => cell.col))
    expect(right.filter((cell) => cell.col === lastCol)).toHaveLength(24)
  })

  it("follows the top of a shape that is not flat", () => {
    // A column with a step: the left half is 32 px shorter than the right.
    const stepped: FillRegion = {
      kind: "polygon",
      rings: [[0, 32, 16, 32, 16, 0, 32, 0, 32, 96, 0, 96]]
    }
    const pattern = ramp(true)
    const drawn = new Set(cells(stepped, pattern).map(id))
    const layout: CellLayout = layoutCells(stepped, pattern)
    const present = new Set<string>()
    for (const run of layout.runs) for (let i = 0; i < run.count; i++) present.add(`${run.col + i},${run.row}`)
    // Every cell with nothing above it is drawn, on both steps.
    let edges = 0
    for (const key of present) {
      const [col, row] = key.split(",").map(Number)
      if (present.has(`${col},${row - 1}`)) continue
      edges++
      expect(drawn.has(key)).toBe(true)
    }
    expect(edges).toBe(8)
  })
})

describe("thinning on neighbouring marks", () => {
  const pattern = resolve({ pitch: 4, size: 2, density: { from: 0.5, to: 0.5, order: "random" } })
  const kept = (x: number) =>
    cells({ kind: "rect", x, y: 0, width: 32, height: 96 }, pattern).map(id).join(" ")

  it("scatters each mark its own way, where the same indexes would repeat one stamp", () => {
    expect(kept(0)).not.toBe(kept(40))
    expect(kept(40)).not.toBe(kept(80))
  })

  it("is the same for a mark that has not moved", () => {
    expect(kept(40)).toBe(kept(40))
  })

  it("does not change on a lattice the whole plot shares", () => {
    const shared = resolve({ pitch: 4, size: 2, anchor: "plot", density: { from: 0.5, to: 0.5, order: "random" } })
    const at = (x: number) => new Set(
      cells({ kind: "rect", x, y: 0, width: 32, height: 96 }, shared).map((cell) => `${cell.col},${cell.row}`)
    )
    // Two overlapping marks keep the same cells where they overlap.
    const [left, right] = [at(0), at(16)]
    const overlap = [...left].filter((key) => Number(key.split(",")[0]) >= 4)
    expect(overlap.length).toBeGreaterThan(20)
    for (const key of overlap) expect(right.has(key)).toBe(true)
  })
})

describe("a ramp on a mark in transition", () => {
  it("measures the ramp against where the mark is going, so growing does not re-thin it", () => {
    const pattern = resolve({ pitch: 4, size: 2, density: { from: 1, to: 0.1, order: "random" } })
    const target = { x: 0, y: 0, width: 32, height: 96 }
    const settled = new Set(cells({ kind: "rect", ...target }, pattern).map(id))
    // Half grown, from the baseline: the cells it shows are cells it will keep.
    const growing = cells({ kind: "rect", x: 0, y: 48, width: 32, height: 48, anchorBounds: target }, pattern)
    expect(growing.length).toBeGreaterThan(20)
    for (const cell of growing) expect(settled.has(id(cell))).toBe(true)
  })
})

describe("a pulse", () => {
  const pulse = resolve("pulse")

  it("draws the same still frame at time 0 as when no time is given", () => {
    expect(cells(column, pulse, 0)).toEqual(cells(column, pulse))
  })

  it("fades every cell by the same factor, down to 1 - amount at the bottom of a pulse", () => {
    expect(pulseAt(pulse.motion, 0)).toBe(1)
    expect(pulseAt(pulse.motion, 800)).toBeCloseTo(0.5)
    expect(pulseAt(pulse.motion, 1600)).toBeCloseTo(1)
    const still = cells(column, pulse)
    const low = cells(column, pulse, 800)
    expect(low.map(id)).toEqual(still.map(id))
    low.forEach((cell, index) => expect(cell.opacity).toBeCloseTo(still[index].opacity * 0.5))
  })

  it("repeats for the same time", () => {
    expect(cells(column, pulse, 700)).toEqual(cells(column, pulse, 700))
    expect(cells(column, pulse, 700)).not.toEqual(cells(column, pulse, 0))
  })

  it("hands the clock to a per-cell recipe, and with amount 0 changes nothing itself", () => {
    const times = new Set<number>()
    const pattern = resolve({
      pitch: 16,
      size: 4,
      motion: { amount: 0 },
      cell: (cell) => { times.add(cell.time); return { opacity: cell.time > 0 ? 0.5 : 1 } }
    })
    const drawn: number[] = []
    forEachPlacedCell(layoutCells(column, pattern), pattern, null, (cell) => drawn.push(cell.opacity), 330)
    expect([...times]).toEqual([330])
    // Only the recipe moved the cells.
    expect(new Set(drawn)).toEqual(new Set([0.5]))
  })
})

describe("a recipe's view of its cell", () => {
  it("is told which sides of the cell are open, including the top of each column", () => {
    const seen: Array<{ col: number; row: number; edge: { top: boolean; bottom: boolean; left: boolean; right: boolean } }> = []
    const pattern = resolve({ pitch: 4, size: 2, cell: (cell) => { seen.push({ col: cell.col, row: cell.row, edge: cell.edge }); return {} } })
    // A step: the left half of the column is 32 px shorter than the right.
    const stepped: FillRegion = { kind: "polygon", rings: [[0, 32, 16, 32, 16, 0, 32, 0, 32, 96, 0, 96]] }
    forEachPlacedCell(layoutCells(stepped, pattern), pattern, null, () => {})
    const tops = new Map<number, number>()
    for (const { col, row } of seen) tops.set(col, Math.min(tops.get(col) ?? Infinity, row))
    for (const cell of seen) {
      expect(cell.edge.top, `col ${cell.col} row ${cell.row}`).toBe(cell.row === tops.get(cell.col))
    }
    const cols = seen.map((cell) => cell.col)
    for (const cell of seen) {
      if (cell.col === Math.min(...cols)) expect(cell.edge.left).toBe(true)
      if (cell.col === Math.max(...cols)) expect(cell.edge.right).toBe(true)
    }
    // The flags are shared, frozen objects: a repaint allocates none.
    expect(Object.isFrozen(seen[0].edge)).toBe(true)
  })
})

describe("the motion clock", () => {
  it("steps time to the redraw rate", () => {
    expect(fillPatternMotionClock(0)?.time).toBe(0)
    expect(fillPatternMotionClock(FILL_PATTERN_MOTION_STEP_MS - 1)?.time).toBe(0)
    expect(fillPatternMotionClock(FILL_PATTERN_MOTION_STEP_MS * 3 + 5)?.time).toBe(FILL_PATTERN_MOTION_STEP_MS * 3)
  })

  it("is absent for a still frame", () => {
    expect(fillPatternMotionClock(undefined)).toBeUndefined()
    expect(fillPatternMotionClock(NaN)).toBeUndefined()
  })

  it("tells a frame when its moving patterns are due a repaint", () => {
    const frame = idlePatternMotion()
    expect(patternFrameDue(frame, 1000)).toBe(false)
    expect(notePatternPaint(frame, 1000, true)).toBe(true)
    expect(patternFrameDue(frame, 1000 + FILL_PATTERN_MOTION_STEP_MS - 1)).toBe(false)
    expect(patternFrameDue(frame, 1000 + FILL_PATTERN_MOTION_STEP_MS)).toBe(true)
    notePatternPaint(frame, 1100, false)
    expect(patternFrameDue(frame, 5000)).toBe(false)
  })
})

describe("painting a scene with moving patterns", () => {
  beforeAll(() => installFillPatternEngine(fillPatternEngine))

  const bar = (style: Style, extra: Record<string, unknown> = {}) => ({
    type: "rect" as const, x: 0, y: 0, w: 32, h: 96, style, datum: { id: 1 }, ...extra
  })
  const paint = (nodes: Array<ReturnType<typeof bar>>, now?: number) => {
    const ctx = mockContext()
    const ops = recordCanvasOps(ctx)
    const fills: unknown[] = []
    const animating = paintSceneWithBackend({
      context: ctx,
      nodes,
      renderMode: undefined,
      pixelRatio: 1,
      now,
      paintBuiltIn: (painted) => { for (const node of painted) fills.push(node.style.fill) }
    })
    // Square cells are drawn one rect each, a batch per opacity.
    return { animating, fills, rects: calls(ctx, "rect").map((call) => call.join(",")), alphas: ops.fillAlphas, ctx }
  }
  const pending: Style = { fill: "#2563eb", fillPattern: "pulse" }

  it("reports a moving pattern only when it is given the clock", () => {
    expect(paint([bar(pending)], 1000).animating).toBe(true)
    // Reduced motion and still frames pass no clock.
    expect(paint([bar(pending)]).animating).toBe(false)
    expect(paint([bar({ fill: "#2563eb", fillPattern: "grid" })], 1000).animating).toBe(false)
    expect(paint([bar({ fill: "#2563eb" })], 1000).animating).toBe(false)
  })

  it("paints the still frame without the clock, and the same frame within one step", () => {
    const still = paint([bar(pending)])
    expect(paint([bar(pending)], 0).alphas).toEqual(still.alphas)
    const start = FILL_PATTERN_MOTION_STEP_MS * 20
    expect(paint([bar(pending)], start + 1).alphas).toEqual(paint([bar(pending)], start + 60).alphas)
    // Half a period on, every cell is fainter; the cells themselves stay put.
    const later = paint([bar(pending)], 800)
    expect(later.rects).toEqual(still.rects)
    expect(Math.max(...later.alphas)).toBeLessThan(Math.max(...still.alphas))
  })

  it("holds a mark past the cell budget still, and stops asking for frames", () => {
    // 1000 x 1000 px at the default pitch is 62,500 cells: over the budget.
    const vast = bar(pending, { w: 1000, h: 1000 })
    const result = paint([vast], 5000)
    expect(result.animating).toBe(false)
    expect(result.alphas).toEqual(paint([bar(pending, { w: 1000, h: 1000 })]).alphas)
  })

  it("spends the budget in scene order", () => {
    const vast = bar(pending, { w: 1000, h: 1000 })
    // The small mark fits and moves; the vast one after it does not.
    expect(paint([bar(pending), vast], 5000).animating).toBe(true)
  })

  it("never paints a growing patterned bar solid before its first cell fits", () => {
    const sliver = { h: 1, y: 95, _targetX: 0, _targetY: 0, _targetW: 32, _targetH: 96 }
    expect(paint([bar({ fill: "#2563eb", fillPattern: "grid" }, sliver)]).fills).toEqual(["none"])
    // A bar that is simply too small for a cell, and going nowhere, stays solid.
    expect(paint([bar({ fill: "#2563eb", fillPattern: "grid" }, { h: 1, y: 95 })]).fills).toEqual(["#2563eb"])
  })

  it("serializes the still frame in SVG, cell for cell, one group per shade", () => {
    const region: FillRegion = { kind: "rect", x: 0, y: 0, width: 32, height: 96 }
    const markup = renderToStaticMarkup(
      <svg>{fillPatternToSVG(region, resolve("pulse"), pending, { key: "p" })}</svg>
    )
    const drawn = cells(region, resolve("pulse"))
    const levels = new Set(drawn.map((cell) => cell.opacity))
    // The still frame is the pulse at rest: the bottom row at full strength.
    expect(levels.has(1)).toBe(true)
    expect((markup.match(/<path /g) ?? []).length).toBe(levels.size)
    for (const level of levels) if (level !== 1) expect(markup).toContain(`opacity="${level}"`)
    const segments = (markup.match(/M[\d.-]+ [\d.-]+h3/g) ?? []).length
    expect(segments).toBe(drawn.length)
  })
})

describe("the backdrop under a pattern", () => {
  it("follows a fade that rewrites the mark's opacity in place", () => {
    const pattern = resolve("grid")
    const style: Style = { fill: "#2563eb", stroke: "#2563eb", opacity: 0, fillPattern: "grid" }
    expect(fillPatternBackdropStyle(style, pattern).opacity).toBe(0)
    style.opacity = 0.5
    const backdrop = fillPatternBackdropStyle(style, pattern)
    expect(backdrop.opacity).toBe(0.5)
    // Still one cached object per style: a repaint allocates nothing.
    style.opacity = 1
    expect(fillPatternBackdropStyle(style, pattern)).toBe(backdrop)
    expect(backdrop.opacity).toBe(1)
  })
})
