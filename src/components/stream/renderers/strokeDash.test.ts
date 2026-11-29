import { describe, expect, it, vi } from "vitest"
import { createMockCanvasContext, type CanvasContextMock } from "../../../test-utils/canvasMock"
import type { OrdinalLayout, OrdinalScales, WedgeSceneNode } from "../ordinalTypes"
import type { AreaSceneNode, PointSceneNode, RectSceneNode, StreamLayout, StreamScales } from "../types"
import { areaCanvasRenderer } from "./areaCanvasRenderer"
import { barCanvasRenderer } from "./barCanvasRenderer"
import { parseStrokeDasharray, strokeWithDash } from "./canvasRenderHelpers"
import { pointCanvasRenderer } from "./pointCanvasRenderer"
import { wedgeCanvasRenderer } from "./wedgeCanvasRenderer"

type MockContext = CanvasContextMock & CanvasRenderingContext2D
const mock = () => createMockCanvasContext() as MockContext
const dashCalls = (ctx: MockContext) =>
  (ctx.setLineDash as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([dash]) => dash)
const scales = {} as StreamScales
const layout = { width: 100, height: 100 } as StreamLayout
const dashed = { fill: "#369", stroke: "#369", strokeWidth: 2, strokeDasharray: "6 4" }

describe("parseStrokeDasharray", () => {
  it("reads space- and comma-separated dashes", () => {
    expect(parseStrokeDasharray("6 4")).toEqual([6, 4])
    expect(parseStrokeDasharray("4,2, 1")).toEqual([4, 2, 1])
  })

  it.each([undefined, null, "", "none", "0 0", "a b"])("names no dash for %j", (value) => {
    expect(parseStrokeDasharray(value)).toBeNull()
  })
})

describe("strokeWithDash", () => {
  it("dashes the stroke, then clears the dash", () => {
    const ctx = mock()
    const order: string[] = []
    ;(ctx.setLineDash as unknown as ReturnType<typeof vi.fn>).mockImplementation((dash: number[]) =>
      order.push(`dash:${dash.join(",")}`)
    )
    strokeWithDash(ctx, { strokeDasharray: "6 4" }, () => order.push("stroke"))
    expect(order).toEqual(["dash:6,4", "stroke", "dash:"])
  })

  it("leaves the context alone for a solid stroke", () => {
    const ctx = mock()
    const stroke = vi.fn()
    strokeWithDash(ctx, {}, stroke)
    expect(stroke).toHaveBeenCalledTimes(1)
    expect(dashCalls(ctx)).toEqual([])
  })
})

describe("mark outlines honor strokeDasharray on canvas", () => {
  it("bars", () => {
    const ctx = mock()
    const bar: RectSceneNode = { type: "rect", x: 0, y: 0, w: 20, h: 40, style: dashed, datum: {} }
    barCanvasRenderer(ctx, [bar], scales, layout)
    expect(dashCalls(ctx)).toEqual([[6, 4], []])
  })

  it("rounded bars", () => {
    const ctx = mock()
    const bar: RectSceneNode = {
      type: "rect", x: 0, y: 0, w: 20, h: 40, roundedTop: 4, roundedEdge: "top", style: dashed, datum: {}
    }
    barCanvasRenderer(ctx, [bar], scales, layout)
    expect(dashCalls(ctx)).toEqual([[6, 4], []])
  })

  it("area top lines", () => {
    const ctx = mock()
    const area: AreaSceneNode = {
      type: "area",
      topPath: [[0, 10], [50, 20], [100, 5]],
      bottomPath: [[0, 60], [50, 60], [100, 60]],
      style: dashed,
      datum: []
    }
    areaCanvasRenderer(ctx, [area], scales, layout)
    expect(dashCalls(ctx)).toEqual([[6, 4], []])
  })

  it("points", () => {
    const ctx = mock()
    const point: PointSceneNode = { type: "point", x: 10, y: 10, r: 8, style: dashed, datum: {} }
    pointCanvasRenderer(ctx, [point], scales, layout)
    expect(dashCalls(ctx)).toEqual([[6, 4], []])
  })

  it("wedges", () => {
    const ctx = mock()
    const wedge: WedgeSceneNode = {
      type: "wedge", cx: 0, cy: 0, innerRadius: 0, outerRadius: 40, startAngle: 0, endAngle: 1, style: dashed, datum: {}
    }
    wedgeCanvasRenderer(ctx, [wedge], {} as OrdinalScales, layout as OrdinalLayout)
    expect(dashCalls(ctx)).toEqual([[6, 4], []])
  })

  it("solid outlines never set a dash on bars, points or wedges", () => {
    const ctx = mock()
    const solid = { fill: "#369", stroke: "#369", strokeWidth: 2 }
    barCanvasRenderer(ctx, [{ type: "rect", x: 0, y: 0, w: 20, h: 40, style: solid, datum: {} }], scales, layout)
    pointCanvasRenderer(ctx, [{ type: "point", x: 10, y: 10, r: 8, style: solid, datum: {} }], scales, layout)
    wedgeCanvasRenderer(
      ctx,
      [{ type: "wedge", cx: 0, cy: 0, innerRadius: 0, outerRadius: 40, startAngle: 0, endAngle: 1, style: solid, datum: {} }],
      {} as OrdinalScales,
      layout as OrdinalLayout
    )
    expect(dashCalls(ctx)).toEqual([])
  })
})
