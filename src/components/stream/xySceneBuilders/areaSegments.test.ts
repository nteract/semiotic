import { scaleLinear } from "d3-scale"
import { describe, expect, it } from "vitest"
import { findAllNodesAtX } from "../CanvasHitTester"
import { extractXYNavPoints } from "../keyboardNav"
import type { PipelineConfig } from "../pipelineConfig"
import { resolvePipelineAreaStyle } from "../pipelineStyleResolvers"
import { clipOwnsX } from "../sceneClip"
import type { AreaSceneNode, SceneNode, Style } from "../types"
import { segmentAreaNodesByX, type XStyleSegments } from "./areaSegments"
import type { XYSceneContext } from "./types"

const rows = [0, 2, 4, 6, 8, 10].map((x) => ({ x, y: x }))
const area = (group = "a"): AreaSceneNode => ({
  type: "area",
  topPath: rows.map((row) => [row.x * 10, 50 - row.y] as [number, number]),
  bottomPath: rows.map((row) => [row.x * 10, 60] as [number, number]),
  style: { fill: "blue" },
  datum: rows,
  accessibleDatum: rows,
  group
})

const context = (
  breakpoints: number[],
  styleAt: XStyleSegments["styleAt"] = (_sample, _group, x) =>
    x >= 5 ? { fill: "blue", fillPattern: "grid" } : { fill: "blue" },
  range: [number, number] = [0, 100]
) =>
  ({
    scales: { x: scaleLinear().domain([0, 10]).range(range), y: scaleLinear() },
    config: { xStyleSegments: { breakpoints, styleAt } },
    resolveGroupColor: () => "green"
  }) as unknown as Pick<XYSceneContext, "scales" | "config" | "resolveGroupColor">

const groups = [{ key: "a", data: rows }]
const split = (ctx = context([5]), nodes = [area()]) => segmentAreaNodesByX(ctx, nodes, groups)

describe("segmentAreaNodesByX", () => {
  it("returns the nodes untouched when the frame has no segments", () => {
    const nodes = [area()]
    const ctx = { ...context([5]), config: {} } as Pick<XYSceneContext, "scales" | "config" | "resolveGroupColor">
    expect(segmentAreaNodesByX(ctx, nodes, groups)).toBe(nodes)
  })

  it("makes one clipped, styled part per interval", () => {
    const parts = split()
    expect(parts.length).toBe(2)
    expect(parts.map((part) => part.style)).toEqual([
      { fill: "blue" },
      { fill: "blue", fillPattern: "grid" }
    ])
    // The parts share one edge, at the breakpoint's pixel, and never overlap.
    const [before, after] = parts.map((part) => part.clipRect!)
    expect(before.x + before.width).toBe(50)
    expect(after.x).toBe(50)
    expect(before.x).toBeLessThan(-1e5)
    expect(after.x + after.width).toBeGreaterThan(1e5)
    expect(before.y).toBeLessThan(-1e5)
  })

  it("rounds the shared edge to a whole pixel", () => {
    const parts = split(context([3.33]))
    expect(parts[0].clipRect!.x + parts[0].clipRect!.width).toBe(33)
    expect(parts[1].clipRect!.x).toBe(33)
  })

  it("gives later parts their own path arrays", () => {
    const [first, second] = split()
    expect(second.topPath).not.toBe(first.topPath)
    expect(second.bottomPath).not.toBe(first.bottomPath)
    expect(second.topPath).toEqual(first.topPath)
    // Scaling one part's points in place (as a resize does) leaves the other alone.
    second.topPath[0][0] = 999
    expect(first.topPath[0][0]).toBe(0)
  })

  it("keeps one accessible row set and distinct transition keys", () => {
    const [first, second] = split()
    expect(first.accessibleDatum).toBe(rows)
    expect(second.accessibleDatum).toEqual([])
    expect(first._transitionKey).toBeUndefined()
    expect(second._transitionKey).toBe("ax:a:5")
  })

  it("keeps neighbors with the same style as one part", () => {
    const parts = split(context([3, 5, 7]))
    expect(parts.length).toBe(2)
    expect(parts[1].clipRect!.x).toBe(50)
  })

  it("re-styles a series with no breakpoint inside it, without clipping", () => {
    const parts = split(context([-20]))
    expect(parts.length).toBe(1)
    expect(parts[0].clipRect).toBeUndefined()
    expect(parts[0].style).toEqual({ fill: "blue", fillPattern: "grid" })
  })

  it("orders parts by pixel on a reversed x scale", () => {
    const parts = split(context([5], undefined, [100, 0]))
    expect(parts.length).toBe(2)
    // Pixels left of the cut are data x above 5 once the scale is reversed.
    expect(parts[0].style.fillPattern).toBe("grid")
    expect(parts[1].style.fillPattern).toBeUndefined()
  })

  it("fills a missing fill from the group color", () => {
    const parts = split(context([5], (_sample, _group, x): Style => (x >= 5 ? { opacity: 0.5 } : {})))
    expect(parts.map((part) => part.style.fill)).toEqual(["green", "green"])
  })

  it("colors a part the way the unsplit resolver colors a whole series", () => {
    // The fallback is written twice so this module stays out of the bundle
    // every XY chart loads; the two copies must agree.
    const groupColor = () => "green"
    for (const style of [{}, { opacity: 0.5 }, { stroke: "black" }, { fill: "red" }] as Style[]) {
      const [part] = split(context([], () => style))
      const whole = resolvePipelineAreaStyle(
        { areaStyle: () => style } as unknown as PipelineConfig,
        "a",
        rows[0],
        groupColor
      )
      expect(part.style).toEqual(whole)
    }
  })

  it("intersects an existing clip", () => {
    const node = { ...area(), clipRect: { x: 20, y: 0, width: 60, height: 60 } }
    const parts = split(context([5]), [node])
    expect(parts[0].clipRect).toEqual({ x: 20, y: 0, width: 30, height: 60 })
    expect(parts[1].clipRect).toEqual({ x: 50, y: 0, width: 30, height: 60 })
  })
})

describe("a split series stays one series to interaction", () => {
  it("clipOwnsX is half-open, so abutting clips never both own an edge", () => {
    const left = { x: 0, y: 0, width: 50, height: 10 }
    const right = { x: 50, y: 0, width: 50, height: 10 }
    expect([clipOwnsX(left, 50), clipOwnsX(right, 50)]).toEqual([false, true])
    expect(clipOwnsX(undefined, 50)).toBe(true)
  })

  it("answers the multi-series tooltip once per series", () => {
    const scene = split() as SceneNode[]
    for (const px of [10, 49, 50, 90]) {
      expect(findAllNodesAtX(scene, px).length).toBe(1)
    }
    expect(findAllNodesAtX(scene, 10)[0].node.style?.fillPattern).toBeUndefined()
    expect(findAllNodesAtX(scene, 90)[0].node.style?.fillPattern).toBe("grid")
  })

  it("gives keyboard navigation one stop per vertex", () => {
    const stops = extractXYNavPoints(split() as SceneNode[])
    expect(stops.map((stop) => stop.x)).toEqual([0, 20, 40, 60, 80, 100])
  })
})
