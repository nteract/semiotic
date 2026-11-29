import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { createMockCanvasContext, type CanvasContextMock } from "../../../test-utils/canvasMock"
import { paintSceneWithBackend, renderSceneWithBackend } from "../renderBackend"
import { resolveCurveFactory } from "../renderers/canvasRenderHelpers"
import type { Style } from "../types"
import { paintFillPattern } from "./canvas"
import { layoutCells } from "./layout"
import type { FillRegion } from "./region"
import { fillPatternEngine } from "./engine"
import { installFillPatternEngine } from "./runtime"
import { fillRegionForSceneNode } from "./sceneRegions"
import { fillPatternToSVG } from "./svg"
import { resolveFillPattern, type FillPattern } from "./types"

type MockContext = CanvasContextMock & CanvasRenderingContext2D
const mockContext = () => createMockCanvasContext() as MockContext
const calls = (ctx: MockContext, method: string) =>
  (ctx[method as keyof MockContext] as unknown as ReturnType<typeof vi.fn>).mock.calls

const rect: FillRegion = { kind: "rect", x: 0, y: 0, width: 40, height: 20 }
const svg = (region: FillRegion, pattern: FillPattern | "grid", style: Style = { fill: "#3366ff" }) =>
  renderToStaticMarkup(
    <svg>{fillPatternToSVG(region, resolveFillPattern(pattern)!, style, { key: "p" })}</svg>
  )

describe("canvas and SVG draw the same cells", () => {
  it.each<[string, FillRegion]>([
    ["a rect", rect],
    ["a circle", { kind: "circle", cx: 30, cy: 30, r: 21 }],
    ["a triangle", { kind: "polygon", rings: [[0, 60, 30, 0, 60, 60]] }]
  ])("for %s", (_name, region) => {
    const pattern = resolveFillPattern({ cell: "dot", pitch: 4, size: 3 })!
    const layout = layoutCells(region, pattern)

    // The mock context cannot build a CanvasPattern, so cells are drawn one by one.
    const ctx = mockContext()
    paintFillPattern(ctx, region, pattern, { fill: "#3366ff" })
    expect(calls(ctx, "arc").length).toBe(layout.count)

    // SVG draws each row run as one dashed segment: a dash per cell.
    const markup = svg(region, { cell: "dot", pitch: 4, size: 3 })
    const d = markup.match(/ d="([^"]+)"/)![1]
    const dashesPerRun = d
      .split("M")
      .filter(Boolean)
      .map((run) => Math.round((Number(run.split("h")[1]) - 0.01) / 4) + 1)
    expect(dashesPerRun.reduce((sum, count) => sum + count, 0)).toBe(layout.count)
    expect(dashesPerRun.length).toBe(layout.runs.length)
  })

  it("places canvas cells at the SVG run positions", () => {
    const pattern = resolveFillPattern({ cell: "dot", pitch: 4, size: 3, snap: false })!
    const ctx = mockContext()
    paintFillPattern(ctx, rect, pattern, { fill: "#3366ff" })
    const firstArc = calls(ctx, "arc")[0]
    expect(firstArc.slice(0, 3)).toEqual([2, 2, 1.5])
    expect(svg(rect, { cell: "dot", pitch: 4, size: 3, snap: false })).toContain('d="M2 2h36.01')
  })
})

describe("paintFillPattern", () => {
  it("paints in the mark's color with the mark's opacity, not its fillOpacity", () => {
    const ctx = mockContext()
    let fillStyle: unknown
    let alpha = 0
    ;(ctx.fill as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => {
      fillStyle = ctx.fillStyle
      alpha = ctx.globalAlpha
    })
    paintFillPattern(ctx, rect, resolveFillPattern({ opacity: 0.5 })!, {
      fill: "#3366ff",
      fillOpacity: 0.2,
      opacity: 0.8
    })
    expect(fillStyle).toBe("#3366ff")
    expect(alpha).toBeCloseTo(0.4)
  })

  it("draws marks of two device pixels or less as squares", () => {
    const ctx = mockContext()
    paintFillPattern(ctx, rect, resolveFillPattern({ cell: "dot", pitch: 5, size: 2 })!, { fill: "#3366ff" })
    expect(calls(ctx, "arc").length).toBe(0)
    expect(calls(ctx, "rect").length).toBeGreaterThan(0)
    // Whole device pixels: every square sits on integer coordinates.
    for (const [x, y, w, h] of calls(ctx, "rect")) {
      expect([x, y, w, h].every((value: number) => Number.isInteger(value))).toBe(true)
    }
  })

  it("rounds a fractional pitch to whole device pixels so every gap is equal", () => {
    const ctx = mockContext()
    paintFillPattern(ctx, rect, resolveFillPattern({ cell: "dot", pitch: 2.5, size: 2 })!, { fill: "#3366ff" })
    const xs = [...new Set(calls(ctx, "rect").map(([x]) => x as number))].sort((a, b) => a - b)
    const steps = new Set(xs.slice(1).map((x, i) => x - xs[i]))
    // 2.5 px would step 2, 3, 2, 3; the snapped lattice steps 3 every time.
    expect([...steps]).toEqual([3])
  })

  it("keeps the exact pitch when snapping is off", () => {
    const ctx = mockContext()
    paintFillPattern(ctx, rect, resolveFillPattern({ cell: "dot", pitch: 2.5, snap: false })!, { fill: "#3366ff" })
    const xs = [...new Set(calls(ctx, "arc").map(([x]) => x as number))].sort((a, b) => a - b)
    expect(xs[1] - xs[0]).toBeCloseTo(2.5)
  })

  it("fills a tiled pattern through whole-cell rects when the canvas supports it", () => {
    const ctx = mockContext()
    const setTransform = vi.fn()
    const canvasPattern = { setTransform }
    ;(ctx.createPattern as unknown as ReturnType<typeof vi.fn>).mockReturnValue(canvasPattern)
    const tileContext = createMockCanvasContext()
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = (() => tileContext) as never
    try {
      paintFillPattern(ctx, rect, resolveFillPattern({ pitch: 4, size: 2 })!, { fill: "#3366ff" })
    } finally {
      HTMLCanvasElement.prototype.getContext = original
    }
    // One rect per row run, not one draw per cell.
    expect(calls(ctx, "rect")).toEqual([
      [0, 0, 40, 4],
      [0, 4, 40, 4],
      [0, 8, 40, 4],
      [0, 12, 40, 4],
      [0, 16, 40, 4]
    ])
    expect(ctx.fillStyle).toBe(canvasPattern)
    expect(setTransform).toHaveBeenCalledWith({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
  })

  it("does nothing when the region holds no cell", () => {
    const ctx = mockContext()
    paintFillPattern(ctx, { kind: "rect", x: 0, y: 0, width: 1, height: 1 }, resolveFillPattern("grid")!, {
      fill: "#3366ff"
    })
    expect(calls(ctx, "fill").length).toBe(0)
    expect(calls(ctx, "save").length).toBe(0)
  })
})

describe("fillPatternToSVG", () => {
  it("draws uniform dots as one dashed round-cap stroke", () => {
    const markup = svg(rect, { cell: "dot", pitch: 5, size: 3 })
    expect(markup).toContain('data-semiotic-fill-pattern=""')
    expect(markup).toContain('pointer-events="none"')
    expect(markup).toContain('stroke="#3366ff"')
    expect(markup).toContain('stroke-width="3"')
    expect(markup).toContain('stroke-linecap="round"')
    expect(markup).toContain('stroke-dasharray="0.01 4.99"')
    expect((markup.match(/<path/g) ?? []).length).toBe(1)
  })

  it("draws squares with butt caps the width of one mark", () => {
    const markup = svg(rect, { cell: "square", pitch: 4, size: 2 })
    expect(markup).toContain('stroke-linecap="butt"')
    expect(markup).toContain('stroke-dasharray="2 2"')
    expect(markup).toContain('d="M1 2h38')
  })

  it("draws a thinned pattern as one short segment per kept cell", () => {
    const markup = svg(rect, { pitch: 4, size: 2, density: 0.5 })
    const d = markup.match(/ d="([^"]+)"/)![1]
    expect(d.split("M").filter(Boolean).length).toBe(25)
    expect(markup).not.toContain("stroke-dasharray")
  })

  it("colors per-cell recipes into separate paths", () => {
    const markup = svg(rect, {
      pitch: 4,
      size: 2,
      cell: (cell) => ({ color: cell.col % 2 ? "red" : "blue" })
    })
    expect(markup).toContain('stroke="red"')
    expect(markup).toContain('stroke="blue"')
    expect((markup.match(/<path/g) ?? []).length).toBe(2)
  })

  it("repeats symbols and pictograms through a pattern over whole-cell rects", () => {
    const star = svg(rect, { cell: "star", pitch: 10, size: 8 })
    expect(star).toMatch(/<pattern id="sfp[a-z0-9]+" width="10" height="10" patternUnits="userSpaceOnUse"/)
    expect(star).toMatch(/fill="url\(#sfp[a-z0-9]+\)"/)

    const glyph = svg(rect, {
      cell: { viewBox: [10, 10], parts: [{ d: "M0,0H10V10H0Z" }] },
      pitch: 10,
      size: 8
    })
    expect(glyph).toContain("<pattern")
    expect(glyph).toContain('d="M0,0H10V10H0Z"')
  })

  it("applies the mark's opacity and the pattern's own", () => {
    expect(svg(rect, { opacity: 0.5 }, { fill: "#3366ff", opacity: 0.5, fillOpacity: 0.1 })).toContain(
      'opacity="0.25"'
    )
  })

  it("returns nothing for a region with no cell", () => {
    expect(svg({ kind: "rect", x: 0, y: 0, width: 1, height: 1 }, "grid")).toBe("<svg></svg>")
  })
})

describe("scene painting", () => {
  // The engine loads on first use in the browser; these tests want it now.
  beforeAll(() => installFillPatternEngine(fillPatternEngine))

  const bar = (style: Style) => ({
    type: "rect" as const,
    x: 0,
    y: 0,
    w: 40,
    h: 20,
    style,
    datum: { id: 1 }
  })

  it("paints the outline with a backdrop style, then the cells, and restores the style", () => {
    const ctx = mockContext()
    const style: Style = { fill: "#3366ff", stroke: "#3366ff", fillPattern: { cell: "dot", pitch: 4, size: 3 } }
    const node = bar(style)
    const painted: Array<{ fill: unknown; pattern: unknown; arcsBefore: number }> = []
    paintSceneWithBackend({
      context: ctx,
      nodes: [node],
      renderMode: undefined,
      pixelRatio: 1,
      paintBuiltIn: (nodes) => {
        for (const n of nodes) {
          painted.push({
            fill: n.style.fill,
            pattern: n.style.fillPattern,
            arcsBefore: calls(ctx, "arc").length
          })
        }
      }
    })
    expect(painted).toEqual([{ fill: "none", pattern: undefined, arcsBefore: 0 }])
    expect(node.style).toBe(style)
    expect(calls(ctx, "arc").length).toBeGreaterThan(0)
  })

  it("keeps scene order: a later mark paints after an earlier mark's cells", () => {
    const ctx = mockContext()
    const order: string[] = []
    ;(ctx.arc as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => {
      if (order[order.length - 1] !== "cells") order.push("cells")
    })
    const nodes = [
      { ...bar({ fill: "red" }), id: "a" },
      { ...bar({ fill: "blue", fillPattern: { cell: "dot", pitch: 4, size: 3 } }), id: "b" },
      { ...bar({ fill: "green" }), id: "c" }
    ]
    paintSceneWithBackend({
      context: ctx,
      nodes,
      renderMode: undefined,
      pixelRatio: 1,
      paintBuiltIn: (run) => order.push(run.map((n) => n.id).join("+"))
    })
    expect(order).toEqual(["a", "b", "cells", "c"])
  })

  it("leaves an unpatterned scene on the single built-in pass", () => {
    const paintBuiltIn = vi.fn()
    const nodes = [bar({ fill: "red" }), bar({ fill: "blue", fillPattern: "none" })]
    paintSceneWithBackend({ context: mockContext(), nodes, renderMode: undefined, pixelRatio: 1, paintBuiltIn })
    expect(paintBuiltIn).toHaveBeenCalledTimes(1)
    expect(paintBuiltIn).toHaveBeenCalledWith(nodes)
  })

  it("paints a mark with no fillable region as a solid, with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const line = { type: "line" as const, path: [[0, 0], [1, 1]], style: { stroke: "red", fillPattern: "grid" as const }, datum: [] }
    const paintBuiltIn = vi.fn()
    paintSceneWithBackend({ context: mockContext(), nodes: [line], renderMode: undefined, pixelRatio: 1, paintBuiltIn })
    expect(paintBuiltIn).toHaveBeenCalledWith([line])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('fillPattern does not apply to scene node "line"'))
    warn.mockRestore()
  })

  it("keeps a mark too small for any cell solid, on canvas and in SVG", () => {
    const tiny = { type: "point" as const, x: 10, y: 10, r: 2, style: { fill: "#3366ff", fillPattern: { pitch: 6, size: 4 } }, datum: {} }
    const ctx = mockContext()
    const fills: unknown[] = []
    paintSceneWithBackend({
      context: ctx,
      nodes: [tiny],
      renderMode: undefined,
      pixelRatio: 1,
      paintBuiltIn: (nodes) => fills.push(...nodes.map((n) => n.style.fill))
    })
    // The ordinary solid paint, and no cells.
    expect(fills).toEqual(["#3366ff"])
    expect(calls(ctx, "arc").length + calls(ctx, "rect").length).toBe(0)

    const markup = renderToStaticMarkup(
      <svg>
        {renderSceneWithBackend({
          node: tiny,
          index: 0,
          renderMode: undefined,
          fallback: (n) => <circle key="c" r={n.r} fill={String(n.style.fill)} />
        })}
      </svg>
    )
    expect(markup).toBe('<svg><circle r="2" fill="#3366ff"></circle></svg>')
  })

  it("stays quiet about a fillable mark with degenerate geometry", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    // A chord arc with no sweep is a supported mark with nothing to tile.
    const arc = {
      type: "arc" as const, cx: 0, cy: 0, innerR: 40, outerR: 50, startAngle: 1, endAngle: 1,
      style: { fill: "#3366ff", fillPattern: "grid" as const }, datum: {}
    }
    const paintBuiltIn = vi.fn()
    paintSceneWithBackend({ context: mockContext(), nodes: [arc], renderMode: undefined, pixelRatio: 1, paintBuiltIn })
    expect(paintBuiltIn).toHaveBeenCalledWith([arc])
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it("serializes the backdrop mark followed by its cells", () => {
    const node = bar({ fill: "#3366ff", stroke: "#000", fillPattern: "grid" })
    const markup = renderToStaticMarkup(
      <svg>
        {renderSceneWithBackend({
          node,
          index: 0,
          renderMode: undefined,
          fallback: (n) => <rect key="r" width={n.w} height={n.h} fill={String(n.style.fill)} stroke={n.style.stroke} />
        })}
      </svg>
    )
    expect(markup).toMatch(/<rect[^>]*fill="none"[^>]*stroke="#000"[^>]*><\/rect><g data-semiotic-fill-pattern/)
    expect(markup).toContain('stroke="#3366ff"')
  })
})

describe("fillRegionForSceneNode", () => {
  const kind = (node: object) => fillRegionForSceneNode(node)?.kind ?? null

  it("maps every fillable mark type to a region", () => {
    expect(kind({ type: "rect", x: 0, y: 0, w: 10, h: 10 })).toBe("rect")
    expect(kind({ type: "rect", x: 0, y: 0, w: 10, h: 10, roundedTop: 3, roundedEdge: "top" })).toBe("polygon")
    expect(kind({ type: "rect", x: 0, y: 0, w: 10, h: 10, cornerRadii: { tl: 2 } })).toBe("polygon")
    expect(kind({ type: "point", x: 0, y: 0, r: 5 })).toBe("circle")
    expect(kind({ type: "circle", cx: 0, cy: 0, r: 5 })).toBe("circle")
    expect(kind({ type: "symbol", x: 0, y: 0, size: 100 })).toBe("circle")
    expect(kind({ type: "symbol", cx: 0, cy: 0, size: 100, symbolType: "square" })).toBe("polygon")
    expect(kind({ type: "wedge", cx: 0, cy: 0, innerRadius: 5, outerRadius: 10, startAngle: 0, endAngle: 1 })).toBe("polygon")
    expect(kind({ type: "arc", cx: 0, cy: 0, innerR: 5, outerR: 10, startAngle: 0, endAngle: 1 })).toBe("polygon")
    expect(kind({ type: "area", topPath: [[0, 0], [10, 0]], bottomPath: [[0, 10], [10, 10]] })).toBe("polygon")
    expect(kind({ type: "geoarea", pathData: "M0,0L10,0L10,10Z" })).toBe("polygon")
    expect(kind({ type: "ribbon", pathD: "M0,0L10,0L10,10Z" })).toBe("polygon")
    expect(kind({ type: "violin", pathString: "M0,0L10,0L10,10Z", translateX: 5, translateY: 5 })).toBe("polygon")
    expect(kind({ type: "boxplot", x: 10, y: 0, projection: "vertical", columnWidth: 8, q1Pos: 30, q3Pos: 10 })).toBe("rect")
    expect(kind({ type: "trapezoid", points: [[0, 0], [10, 0], [8, 10], [2, 10]] })).toBe("polygon")
  })

  it.each(["line", "candlestick", "glyph", "heatcell", "connector"])("has no region for %s", (type) => {
    expect(kind({ type, x: 0, y: 0, w: 10, h: 10 })).toBeNull()
  })

  it("normalizes a rect with a negative extent", () => {
    expect(fillRegionForSceneNode({ type: "rect", x: 10, y: 10, w: -6, h: -4 })).toMatchObject({
      x: 4, y: 6, width: 6, height: 4
    })
  })

  it("puts areas and geographic features on the plot lattice", () => {
    expect(fillRegionForSceneNode({ type: "geoarea", pathData: "M0,0L10,0L10,10Z" })).toMatchObject({ lattice: "plot" })
    const area = fillRegionForSceneNode({
      type: "area",
      topPath: [[0, 0], [10, 0]],
      bottomPath: [[0, 10], [10, 10]],
      clipRect: { x: 4, y: -100, width: 100, height: 200 }
    })
    expect(area).toMatchObject({ lattice: "plot", clip: { x: 4, y: -100, width: 100, height: 200 } })
  })

  it("follows a curved area's drawn outline, not its straight vertices", () => {
    const base = { type: "area", topPath: [[0, 40], [50, 0], [100, 40]], bottomPath: [[0, 50], [50, 50], [100, 50]] }
    const straight = fillRegionForSceneNode(base, resolveCurveFactory) as { rings: number[][] }
    const curved = fillRegionForSceneNode(
      { ...base, curve: "monotoneX" },
      resolveCurveFactory
    ) as { rings: number[][] }
    expect(curved.rings[0].length).toBeGreaterThan(straight.rings[0].length)
  })

  it("says so once when a curved area arrives without a curve resolver", () => {
    // The engine imports no curve code; the paint path hands the resolver in.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const base = { type: "area", topPath: [[0, 40], [50, 0], [100, 40]], bottomPath: [[0, 50], [50, 50], [100, 50]] }
    const linear = fillRegionForSceneNode({ ...base, curve: "linear" }) as { rings: number[][] }
    expect(warn).not.toHaveBeenCalled()
    const unresolved = fillRegionForSceneNode({ ...base, curve: "monotoneX" }) as { rings: number[][] }
    fillRegionForSceneNode({ ...base, curve: "basis" })
    expect(unresolved.rings).toEqual(linear.rings)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0][0])).toContain("curve resolver")
    warn.mockRestore()
  })

  it("centers a rect's lattice on its transition target", () => {
    expect(
      fillRegionForSceneNode({ type: "rect", x: 0, y: 30, w: 10, h: 10, _targetX: 0, _targetY: 0, _targetW: 10, _targetH: 40 })
    ).toMatchObject({ anchorBounds: { x: 0, y: 0, width: 10, height: 40 } })
  })

  it("leaves perspective pieces with side walls to the built-in painter", () => {
    expect(kind({ type: "rect", x: 0, y: 0, w: 10, h: 10, pathD: "M0,0L10,0L10,10Z", faces: [{ pathD: "M0,0", shade: 0 }] })).toBeNull()
    expect(kind({ type: "rect", x: 0, y: 0, w: 10, h: 10, pathD: "M0,0L10,0L10,10Z" })).toBe("polygon")
  })
})
