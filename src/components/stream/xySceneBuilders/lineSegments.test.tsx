import { scaleLinear } from "d3-scale"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { createMockCanvasContext, type CanvasContextMock } from "../../../test-utils/canvasMock"
import { findAllNodesAtX, findNearestNode } from "../CanvasHitTester"
import { extractXYNavPoints } from "../keyboardNav"
import { remapXYScene } from "../pipelineSceneResize"
import { renderCanvasLines } from "../renderers/lineCanvasRenderer"
import { xySceneNodeToSVG } from "../SceneToSVGXY"
import type { LineSceneNode, SceneNode, StreamScales, Style } from "../types"
import { segmentSeriesNodesByX, type XStyleSegments } from "./areaSegments"
import type { XYSceneContext } from "./types"

type MockContext = CanvasContextMock & CanvasRenderingContext2D
const calls = (ctx: MockContext, method: string) =>
  (ctx[method as keyof MockContext] as unknown as ReturnType<typeof vi.fn>).mock.calls

const rows = [0, 2, 4, 6, 8, 10].map((x) => ({ x, y: x }))
const line = (group = "a", style: Style = { stroke: "blue", strokeWidth: 2 }): LineSceneNode => ({
  type: "line",
  path: rows.map((row) => [row.x * 10, 50 - row.y] as [number, number]),
  style,
  datum: rows,
  accessibleDatum: rows,
  group
})

const solidThenDashed: XStyleSegments["styleAt"] = (_sample, _group, x) =>
  x >= 5 ? { stroke: "blue", strokeWidth: 2, dataState: "projected" } : { stroke: "blue", strokeWidth: 2 }

const context = (breakpoints: number[], styleAt = solidThenDashed, range: [number, number] = [0, 100]) =>
  ({
    scales: { x: scaleLinear().domain([0, 10]).range(range), y: scaleLinear() },
    config: { xStyleSegments: { breakpoints, styleAt } },
    resolveGroupColor: () => "green"
  }) as unknown as Pick<XYSceneContext, "scales" | "config" | "resolveGroupColor">

const groups = [{ key: "a", data: rows }]
const split = (ctx = context([5]), nodes = [line()]) => segmentSeriesNodesByX(ctx, nodes, groups)

describe("splitting a line series along x", () => {
  it("returns the nodes untouched when nothing splits the series", () => {
    const nodes = [line()]
    const ctx = { ...context([]), config: {} } as unknown as Parameters<typeof segmentSeriesNodesByX>[0]
    expect(segmentSeriesNodesByX(ctx, nodes, groups)).toBe(nodes)
  })

  it("makes one clipped part per interval, each with its own style", () => {
    const parts = split()
    expect(parts).toHaveLength(2)
    expect(parts.map((part) => part.style.dataState)).toEqual([undefined, "projected"])
    // The parts abut at the cut: 5 on a 0-10 domain over 100 px.
    expect(parts[0].clipRect!.x + parts[0].clipRect!.width).toBe(50)
    expect(parts[1].clipRect!.x).toBe(50)
  })

  it("keeps the whole path on every part, so curves and joins match across the cut", () => {
    const [first, second] = split()
    expect(second.path).toBe(first.path)
  })

  it("gives a part with no stroke of its own the group's color", () => {
    const parts = split(context([5], (_s, _g, x) => (x >= 5 ? { strokeDasharray: "4 4" } : {})))
    expect(parts.map((part) => part.style.stroke)).toEqual(["green", "green"])
  })

  it("keeps a series the cut does not cross as one node, styled for where it sits", () => {
    // The cut is past the end of the data: the whole series is before it.
    const parts = split(context([50], (_s, _g, x) => (x >= 50 ? { stroke: "blue", dataState: "projected" } : { stroke: "blue" })))
    expect(parts).toHaveLength(1)
    expect(parts[0].clipRect).toBeUndefined()
    expect(parts[0].style.dataState).toBeUndefined()
  })

  it("merges neighbours that resolve to the same style", () => {
    const parts = split(context([3, 5, 7], (_s, _g, x) => (x >= 5 ? { stroke: "blue", dataState: "projected" } : { stroke: "blue" })))
    expect(parts).toHaveLength(2)
  })

  it("counts a split series once in the data table and gives later parts their own key", () => {
    const [first, second] = split()
    expect(first.accessibleDatum).toBe(rows)
    expect(second.accessibleDatum).toEqual([])
    expect(second._transitionKey).toBe("lx:a:5")
  })

  it("follows a reversed x scale", () => {
    const parts = split(context([5], solidThenDashed, [100, 0]))
    expect(parts).toHaveLength(2)
    // Pixel order is reversed, so the projected part is on the left.
    expect(parts[0].style.dataState).toBe("projected")
  })
})

describe("a split line on canvas, in SVG and under the pointer", () => {
  it("clips each part on canvas and restores the context", () => {
    const ctx = createMockCanvasContext() as MockContext
    renderCanvasLines(ctx, split(), { width: 100, height: 60 })
    expect(calls(ctx, "clip")).toHaveLength(2)
    expect(calls(ctx, "save")).toHaveLength(2)
    expect(calls(ctx, "restore")).toHaveLength(2)
    const clipRects = calls(ctx, "rect")
    expect(clipRects[0][0] + clipRects[0][2]).toBe(50)
    expect(clipRects[1][0]).toBe(50)
  })

  it("reuses native stroke and fill paths for both intervals and replaces them after a resize", () => {
    const paths: string[] = []
    vi.stubGlobal("Path2D", class {
      constructor(d: string) { paths.push(d) }
    })
    try {
      const ctx = createMockCanvasContext() as MockContext
      const parts = split()
      for (const part of parts) part.style = { ...part.style, fill: "blue", fillOpacity: 0.3 }
      const layout = { width: 100, height: 60 }
      renderCanvasLines(ctx, parts, layout)
      expect(paths).toHaveLength(2)
      expect(calls(ctx, "fill")[0][0]).toBe(calls(ctx, "fill")[1][0])
      expect(calls(ctx, "stroke")[0][0]).toBe(calls(ctx, "stroke")[1][0])
      expect(calls(ctx, "lineTo")).toHaveLength(0)
      const scales = { x: scaleLinear(), y: scaleLinear() } as StreamScales
      const wider = { ...layout, width: 200 }
      remapXYScene(parts, scales, layout, wider)
      renderCanvasLines(ctx, parts, wider)
      expect(paths).toHaveLength(4)
      expect(paths[2]).not.toBe(paths[0])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("draws an unsplit line with no clip, as before", () => {
    const ctx = createMockCanvasContext() as MockContext
    renderCanvasLines(ctx, [line()], { width: 100, height: 60 })
    expect(calls(ctx, "clip")).toHaveLength(0)
    expect(calls(ctx, "save")).toHaveLength(0)
  })

  it("intersects the split clip with an intro reveal", () => {
    const ctx = createMockCanvasContext() as MockContext
    const parts = split()
    parts[0]._introClipFraction = 0.4
    renderCanvasLines(ctx, [parts[0]], { width: 100, height: 60 })
    expect(calls(ctx, "clip")).toHaveLength(2)
    expect(calls(ctx, "save")).toHaveLength(1)
    expect(calls(ctx, "restore")).toHaveLength(1)
  })

  it("serializes each part inside its own clip path, with ids unique per chart", () => {
    const markup = renderToStaticMarkup(
      <svg>{split().map((part, i) => xySceneNodeToSVG(part as SceneNode, i, "chart-a"))}</svg>
    )
    expect(markup.match(/<clipPath id="chart-a-line-clip-\d"/g)).toHaveLength(2)
    expect(markup).toContain('clip-path="url(#chart-a-line-clip-0)"')
    expect(markup).toContain('clip-path="url(#chart-a-line-clip-1)"')
    const plain = renderToStaticMarkup(<svg>{xySceneNodeToSVG(line() as SceneNode, 0, "chart-a")}</svg>)
    expect(plain).not.toContain("clip")
  })

  it("answers a hover once per series, from the part under the pointer", () => {
    const scene = split() as SceneNode[]
    expect(findAllNodesAtX(scene, 20)).toHaveLength(1)
    expect(findAllNodesAtX(scene, 80)).toHaveLength(1)
    expect(findAllNodesAtX(scene, 20)[0].node).toBe(scene[0])
    expect(findAllNodesAtX(scene, 80)[0].node).toBe(scene[1])
  })

  it("hits the part under the pointer, not its hidden twin", () => {
    const scene = split() as SceneNode[]
    const left = findNearestNode(scene, 20, 48, 10)
    const right = findNearestNode(scene, 80, 42, 10)
    expect(left?.node).toBe(scene[0])
    expect(right?.node).toBe(scene[1])
  })

  it("keeps one keyboard stop per vertex", () => {
    expect(extractXYNavPoints(split() as SceneNode[])).toHaveLength(rows.length)
  })

  it("scales the clip with the path on resize", () => {
    const scene = split() as SceneNode[]
    const scales = {
      x: scaleLinear().domain([0, 10]).range([0, 100]),
      y: scaleLinear().domain([0, 10]).range([60, 0])
    } as unknown as StreamScales
    remapXYScene(scene, scales, { width: 100, height: 60 }, { width: 200, height: 60 })
    const [first, second] = scene as LineSceneNode[]
    expect(first.clipRect!.x + first.clipRect!.width).toBe(100)
    expect(second.clipRect!.x).toBe(100)
    expect(second.path[5][0]).toBe(200)
  })
})
