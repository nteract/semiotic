import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { createMockCanvasContext, type CanvasContextMock } from "../../../test-utils/canvasMock"
import { pointOrRectSceneNodeToSVG } from "../sceneToSVGShared"
import type { RectSceneNode, StreamScales } from "../types"
import { barCanvasRenderer } from "./barCanvasRenderer"
import { resolveRectCorners } from "./cornerRadii"

type MockContext = CanvasContextMock & CanvasRenderingContext2D
const calls = (ctx: MockContext, method: string) =>
  (ctx[method as keyof MockContext] as unknown as ReturnType<typeof vi.fn>).mock.calls

const bar = (extra: Partial<RectSceneNode> = {}): RectSceneNode => ({
  type: "rect", x: 10, y: 20, w: 30, h: 80, style: { fill: "#3366ff" }, datum: { binStart: 0 }, ...extra
})
const svg = (node: RectSceneNode) => renderToStaticMarkup(<svg>{pointOrRectSceneNodeToSVG(node, 0, "t")}</svg>)
const paint = (node: RectSceneNode) => {
  const ctx = createMockCanvasContext() as MockContext
  barCanvasRenderer(ctx, [node], {} as StreamScales, { width: 200, height: 200 })
  return ctx
}

describe("resolveRectCorners", () => {
  it("is null for a square rect", () => {
    expect(resolveRectCorners(bar())).toBeNull()
    expect(resolveRectCorners(bar({ roundedTop: 0 }))).toBeNull()
  })

  it("rounds the two corners of the tip edge", () => {
    expect(resolveRectCorners(bar({ roundedTop: 8 }))).toEqual({ tl: 8, tr: 8, br: 0, bl: 0 })
    expect(resolveRectCorners(bar({ roundedTop: 8, roundedEdge: "bottom" }))).toEqual({ tl: 0, tr: 0, br: 8, bl: 8 })
    expect(resolveRectCorners(bar({ roundedTop: 8, roundedEdge: "left" }))).toEqual({ tl: 8, tr: 0, br: 0, bl: 8 })
    expect(resolveRectCorners(bar({ roundedTop: 8, roundedEdge: "right" }))).toEqual({ tl: 0, tr: 8, br: 8, bl: 0 })
  })

  it("clamps to half the shorter side, as the canvas renderer does", () => {
    expect(resolveRectCorners(bar({ roundedTop: 40 }))).toEqual({ tl: 15, tr: 15, br: 0, bl: 0 })
    expect(resolveRectCorners(bar({ roundedTop: 40, h: 10 }))).toEqual({ tl: 5, tr: 5, br: 0, bl: 0 })
  })

  it("prefers explicit per-corner radii", () => {
    expect(resolveRectCorners(bar({ roundedTop: 8, cornerRadii: { br: 4 } }))).toEqual({ tl: 0, tr: 0, br: 4, bl: 0 })
  })
})

describe("a rounded XY bar is the same shape on canvas and in SVG", () => {
  it("serializes a rounded top as a path, where it used to be a square rect", () => {
    const markup = svg(bar({ roundedTop: 8 }))
    expect(markup).not.toContain("<rect")
    // Top corners arc; the base stays square.
    expect(markup).toContain('d="M18,20 L32,20 A8,8 0 0 1 40,28 L40,100 L10,100 L10,28 A8,8 0 0 1 18,20 Z"')
    expect(markup).toContain('fill="#3366ff"')
  })

  it("keeps a plain rect for a square bar", () => {
    const markup = svg(bar())
    expect(markup).toContain('<rect x="10" y="20" width="30" height="80"')
    expect(markup).not.toContain("<path")
  })

  it("serializes explicit corner radii too", () => {
    expect(svg(bar({ cornerRadii: { br: 6 } }))).toContain("A6,6 0 0 1 34,100")
  })

  it("traces the same corners on canvas", () => {
    const ctx = paint(bar({ roundedTop: 8 }))
    expect(calls(ctx, "arcTo")).toEqual([[10, 20, 18, 20, 8], [40, 20, 40, 28, 8]])
    expect(calls(ctx, "fill")).toHaveLength(1)
  })
})

describe("a rounded bar keeps its value bands", () => {
  const banded = bar({
    roundedTop: 8,
    fillBands: [{ y0: 100, y1: 60, fill: "#2563eb" }, { y0: 60, y1: 20, fill: "#f59e0b" }]
  })

  it("on canvas: bands are filled through the rounded outline", () => {
    const ctx = paint(banded)
    expect(calls(ctx, "clip")).toHaveLength(1)
    expect(calls(ctx, "fillRect")).toEqual([[10, 60, 30, 40], [10, 20, 30, 40]])
    // The outline is clipped, not filled solid over the bands.
    expect(calls(ctx, "fill")).toHaveLength(0)
  })

  it("in SVG: bands sit inside a clip path of the same outline", () => {
    const markup = svg(banded)
    expect(markup).toMatch(/<clipPath id="[^"]+-shape"><path d="M18,20 /)
    expect(markup).toMatch(/<g clip-path="url\(#[^)]+-shape\)"><rect /)
    expect(markup).toContain('fill="#2563eb"')
    expect(markup).toContain('fill="#f59e0b"')
  })

  it("a square banded bar is unchanged", () => {
    const markup = svg(bar({ fillBands: [{ y0: 100, y1: 20, fill: "#2563eb" }] }))
    expect(markup).not.toContain("clipPath")
  })
})
