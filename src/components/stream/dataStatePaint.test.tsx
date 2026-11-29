import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { createMockCanvasContext, type CanvasContextMock } from "../../test-utils/canvasMock"
import type { DataStateLooks } from "./dataStateStyle"
import { fillPatternEngine } from "./fillPattern/engine"
import { installFillPatternEngine } from "./fillPattern/runtime"
import { paintSceneWithBackend, renderSceneWithBackend } from "./renderBackend"
import type { Style } from "./types"

type MockContext = CanvasContextMock & CanvasRenderingContext2D
const mockContext = () => createMockCanvasContext() as MockContext
const calls = (ctx: MockContext, method: string) =>
  (ctx[method as keyof MockContext] as unknown as ReturnType<typeof vi.fn>).mock.calls

interface Node { type: string; style: Style; datum: unknown; [key: string]: unknown }
const rect = (style: Style): Node => ({ type: "rect", x: 0, y: 0, w: 40, h: 60, style, datum: { id: 1 } })
const point = (style: Style): Node => ({ type: "point", x: 10, y: 10, r: 5, style, datum: { id: 2 } })
const symbol = (style: Style): Node => ({ type: "symbol", x: 10, y: 10, size: 100, style, datum: { id: 3 } })
const line = (style: Style): Node => ({ type: "line", path: [[0, 0], [10, 10]], style, datum: [{ id: 4 }] })

/** A consumer's looks, unrelated to the defaults: star cells, larger points, a square-capped line. */
const CUSTOM: DataStateLooks = {
  pending: {
    fill: { fillPattern: { cell: "star", pitch: 10, size: 8 }, fillOpacity: 0.2 },
    point: { radius: 1.5, fillOpacity: 0.4 }
  },
  projected: { line: { strokeLinecap: "square", strokeOpacity: 0.3 } }
}

/** Paint a scene and record what the built-in renderer was handed for each node. */
function paint(nodes: Node[], now?: number, dataStateLooks?: DataStateLooks) {
  const ctx = mockContext()
  const seen: Array<{ type: string; style: Style; r: unknown; size: unknown }> = []
  const animating = paintSceneWithBackend({
    context: ctx,
    nodes,
    renderMode: undefined,
    pixelRatio: 1,
    now,
    dataStateLooks,
    paintBuiltIn: (painted) => {
      for (const node of painted) seen.push({ type: node.type, style: { ...node.style }, r: node.r, size: node.size })
    }
  })
  return { ctx, seen, animating }
}

describe("painting marks with a data state on canvas", () => {
  beforeAll(() => installFillPatternEngine(fillPatternEngine))

  it("hands the built-in renderer each mark's look, never the token", () => {
    const { seen } = paint([
      line({ stroke: "#3366ff", dataState: "projected" }),
      point({ fill: "#3366ff", dataState: "projected" })
    ])
    expect(seen[0].style).toMatchObject({ strokeDasharray: "4 4" })
    expect(seen[1].style).toMatchObject({ fill: "#3366ff", fillOpacity: 0.2, stroke: "#3366ff", strokeDasharray: "2 2" })
    for (const { style } of seen) expect(style.dataState).toBeUndefined()
  })

  it("puts every node back as it was", () => {
    const style: Style = { fill: "#3366ff", dataState: "pending" }
    const nodes = [point(style), symbol(style), rect(style)]
    paint(nodes, undefined, CUSTOM)
    for (const node of nodes) expect(node.style).toBe(style)
    expect(nodes[0].r).toBe(5)
    expect(nodes[1].size).toBe(100)
  })

  it("puts nodes back even when a renderer throws", () => {
    const style: Style = { fill: "#3366ff", dataState: "pending" }
    const node = point(style)
    expect(() => paintSceneWithBackend({
      context: mockContext(),
      nodes: [node],
      renderMode: undefined,
      pixelRatio: 1,
      dataStateLooks: CUSTOM,
      paintBuiltIn: () => { throw new Error("renderer failed") }
    })).toThrow("renderer failed")
    expect(node.style).toBe(style)
    expect(node.r).toBe(5)
  })

  it("scales a point by its look: radius for a point, area for a symbol", () => {
    const pending: Style = { fill: "#3366ff", dataState: "pending" }
    const { seen } = paint([point(pending), symbol(pending)], undefined, CUSTOM)
    expect(seen[0].r).toBeCloseTo(7.5)
    expect(seen[1].size).toBeCloseTo(100 * 1.5 * 1.5)
    // The defaults leave the size alone.
    expect(paint([point(pending)]).seen[0].r).toBe(5)
  })

  it("draws a projected bar as a dashed outline with cells on top", () => {
    const { ctx, seen } = paint([rect({ fill: "#3366ff", dataState: "projected" })])
    // The outline pass: an empty interior and the dash.
    expect(seen).toHaveLength(1)
    expect(seen[0].style).toMatchObject({ fill: "none", stroke: "#3366ff", strokeDasharray: "4 4" })
    // Then the cells: a shaded lattice is drawn one by one.
    expect(calls(ctx, "rect").length).toBeGreaterThan(0)
  })

  it("draws a pending bar as a pulsing grid, and keeps the frame running for it", () => {
    const { ctx, seen, animating } = paint([rect({ fill: "#3366ff", dataState: "pending" })], 1000)
    expect(seen[0].style.fill).toBe("none")
    expect(calls(ctx, "rect").length).toBeGreaterThan(0)
    expect(animating).toBe(true)
    // Settled and projected marks never ask for frames.
    expect(paint([rect({ fill: "#3366ff", dataState: "projected" }), rect({ fill: "#3366ff" })], 1000).animating).toBe(false)
  })

  it("draws a theme's look instead of the default", () => {
    const { ctx, animating } = paint([rect({ fill: "#3366ff", dataState: "pending" })], 1000, CUSTOM)
    // Star cells repeat through a tile or draw as paths; nothing moves.
    expect(calls(ctx, "arc").length).toBe(0)
    expect(animating).toBe(false)
    const projected = paint([line({ stroke: "#3366ff", dataState: "projected" })], undefined, CUSTOM).seen[0].style
    expect(projected).toMatchObject({ strokeLinecap: "square", strokeOpacity: 0.3 })
    expect(projected.strokeDasharray).toBeUndefined()
  })

  it("shows the look's faint interior for a mark too small to hold a cell", () => {
    const sliver: Node = { ...rect({ fill: "#3366ff", dataState: "pending" }), w: 1, h: 1 }
    const { seen } = paint([sliver])
    expect(seen[0].style).toMatchObject({ fill: "#3366ff", fillOpacity: 0.3 })
    expect(paint([sliver], undefined, CUSTOM).seen[0].style).toMatchObject({ fillOpacity: 0.2 })
    const projected: Node = { ...rect({ fill: "#3366ff", dataState: "projected" }), w: 1, h: 1 }
    expect(paint([projected]).seen[0].style).toMatchObject({ fillOpacity: 0, strokeDasharray: "4 4" })
  })

  it("leaves a scene with no state on the single built-in pass", () => {
    const nodes = [rect({ fill: "#3366ff" }), point({ fill: "#3366ff" })]
    const { seen } = paint(nodes)
    expect(seen.map((entry) => entry.style)).toEqual([{ fill: "#3366ff" }, { fill: "#3366ff" }])
  })

  it("drops the token from a mark type with no look", () => {
    const cell: Node = { type: "heatcell", x: 0, y: 0, w: 10, h: 10, style: { fill: "#3366ff", dataState: "projected" }, datum: {} }
    const { seen } = paint([cell])
    expect(seen[0].style).toEqual({ fill: "#3366ff", dataState: undefined })
  })
})

describe("serializing marks with a data state", () => {
  beforeAll(() => installFillPatternEngine(fillPatternEngine))

  const render = (node: Node, dataStateLooks?: DataStateLooks) => {
    const handed: Node[] = []
    const markup = renderToStaticMarkup(
      <svg>{renderSceneWithBackend({
        node,
        index: 0,
        renderMode: undefined,
        dataStateLooks,
        fallback: (view) => {
          handed.push(view)
          return <path data-type={view.type} />
        }
      })}</svg>
    )
    return { markup, handed }
  }

  it("serializes the look, on a copy: the scene's node is untouched", () => {
    const style: Style = { fill: "#3366ff", dataState: "pending" }
    const node = point(style)
    const { handed } = render(node, CUSTOM)
    expect(handed[0].style).toMatchObject({ fillOpacity: 0.4 })
    expect(handed[0].r).toBeCloseTo(7.5)
    expect(handed[0].style.dataState).toBeUndefined()
    expect(node.style).toBe(style)
    expect(node.r).toBe(5)
  })

  it("serializes a projected bar as its dashed outline followed by cells", () => {
    const { markup, handed } = render(rect({ fill: "#3366ff", dataState: "projected" }))
    expect(handed[0].style).toMatchObject({ fill: "none", stroke: "#3366ff", strokeDasharray: "4 4" })
    expect(markup).toContain("data-semiotic-fill-pattern")
  })

  it("serializes a pending bar's still frame: a grid shaded upward at full pulse", () => {
    const { markup } = render(rect({ fill: "#3366ff", dataState: "pending" }))
    expect(markup).toContain("data-semiotic-fill-pattern")
    expect(markup).toMatch(/opacity="0\.4"/)
    expect(markup).toMatch(/opacity="0\.9"/)
  })

  it("serializes a theme's look", () => {
    const { markup } = render(rect({ fill: "#3366ff", dataState: "pending" }), CUSTOM)
    // Stars repeat through a pattern tile.
    expect(markup).toContain("<pattern")
    expect(markup).not.toMatch(/opacity="0\.4"/)
  })
})
