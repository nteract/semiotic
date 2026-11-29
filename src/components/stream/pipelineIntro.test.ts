import { describe, expect, it } from "vitest"
import { introProgress, orderFractions } from "./introPlan"
import {
  advanceTransition,
  startTransition,
  synthesizeIntro,
  type PrevPath,
  type PrevPosition,
  type TransitionContext,
  type TransitionState
} from "./pipelineTransitions"
import { DEFAULT_INTRO, type ResolvedIntro } from "./pipelineTransitionUtils"
import type {
  AreaSceneNode,
  CandlestickSceneNode,
  HeatcellSceneNode,
  LineSceneNode,
  PointSceneNode,
  RectSceneNode,
  SceneNode,
  SymbolSceneNode,
  TransitionConfig
} from "./types"

const ctx: TransitionContext = {
  runtimeMode: "bounded",
  getX: (d) => d?.x ?? 0,
  getY: (d) => d?.y ?? 0
}
const transition: TransitionConfig = { duration: 1000, easing: "linear" }
const BASELINE = 100

const intro = (overrides: Partial<ResolvedIntro> = {}): ResolvedIntro => ({ ...DEFAULT_INTRO, ...overrides })

const bar = (x: number, h: number, extra: Partial<RectSceneNode> = {}): RectSceneNode => ({
  type: "rect", x, y: BASELINE - h, w: 10, h, style: { fill: "#36f" }, datum: { binStart: x }, ...extra
})
const point = (x: number, y: number, id: string): PointSceneNode => ({
  type: "point", x, y, r: 4, style: { fill: "#36f" }, datum: { x, y }, pointId: id
})
const cell = (x: number, y: number): HeatcellSceneNode => ({
  type: "heatcell", x, y, w: 10, h: 10, fill: "#36f", datum: { x, y }
})

/** Synthesize an intro for `scene`, start it at t=0, and return its moving parts. */
function start(scene: SceneNode[], settings: ResolvedIntro) {
  const prevPos = new Map<string, PrevPosition>()
  const prevPath = new Map<string, PrevPath>()
  synthesizeIntro(ctx, scene, settings, BASELINE, prevPos, prevPath)
  const state: TransitionState = startTransition(
    ctx, transition, { scene, exitNodes: [], activeTransition: null }, prevPos, prevPath, 0, settings
  )
  const at = (now: number) => advanceTransition(now, transition, state, prevPos, prevPath)
  return { state, prevPos, prevPath, at }
}

describe("introProgress", () => {
  it("is the shared easing when nothing is staggered", () => {
    expect(introProgress(0.5, 0.9, 0, "linear")).toBe(0.5)
    expect(introProgress(0.5, 0, 0)).toBeCloseTo(1 - 0.5 ** 3)
  })

  it("reproduces ease(t * 1.4 - u * 0.4) for a stagger of 0.4 / 1.4", () => {
    const stagger = 0.4 / 1.4
    const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3
    for (const t of [0, 0.1, 0.35, 0.6, 0.85, 1]) {
      for (const u of [0, 0.25, 0.5, 1]) {
        expect(introProgress(t, u, stagger)).toBeCloseTo(ease(t * 1.4 - u * 0.4), 10)
      }
    }
  })

  it("holds a late mark at zero and finishes every mark by the end", () => {
    expect(introProgress(0.2, 1, 0.5, "linear")).toBe(0)
    expect(introProgress(1, 1, 0.5, "linear")).toBe(1)
    expect(introProgress(0.5, 0, 0.5, "linear")).toBe(1)
  })
})

describe("orderFractions", () => {
  it("scales to the extent, and maps equal or unusable values to zero", () => {
    expect(orderFractions([10, 20, 30])).toEqual([0, 0.5, 1])
    expect(orderFractions([5, 5, 5])).toEqual([0, 0, 0])
    expect(orderFractions([0, Number.NaN, 4])).toEqual([0, 0, 1])
  })
})

describe("XY intro kinds", () => {
  it("auto: bars grow from the baseline at full opacity", () => {
    const scene = [bar(0, 40), bar(20, 60)]
    const { at } = start(scene, intro())
    expect(scene.map((node) => [(node as RectSceneNode).y, (node as RectSceneNode).h])).toEqual([[100, 0], [100, 0]])
    at(500)
    expect((scene[0] as RectSceneNode).h).toBeCloseTo(20)
    expect((scene[0] as RectSceneNode).y).toBeCloseTo(80)
    expect(scene[0].style?.opacity).toBe(1)
    expect(at(1000)).toBe(false)
    expect([(scene[1] as RectSceneNode).y, (scene[1] as RectSceneNode).h]).toEqual([40, 60])
  })

  it("auto: a log value axis has no zero pixel, so a bar grows from its own base", () => {
    const scene = [bar(0, 40)]
    const prevPos = new Map<string, PrevPosition>()
    synthesizeIntro(ctx, scene, intro(), Number.NaN, prevPos, new Map())
    expect([...prevPos.values()][0]).toMatchObject({ y: 100, h: 0 })
  })

  it("fade: marks keep their geometry and start transparent", () => {
    const scene: SceneNode[] = [bar(0, 40), point(5, 5, "a")]
    const { at } = start(scene, intro({ kind: "fade" }))
    expect(scene.map((node) => node.style?.opacity)).toEqual([0, 0])
    expect((scene[0] as RectSceneNode).h).toBe(40)
    expect((scene[1] as PointSceneNode).r).toBe(4)
    at(250)
    expect(scene[0].style?.opacity).toBeCloseTo(0.25)
    at(1000)
    expect(scene.map((node) => node.style?.opacity)).toEqual([1, 1])
  })

  it("scale: a bar starts at 90% about its center and fades in", () => {
    const scene = [bar(0, 40)]
    start(scene, intro({ kind: "scale" }))
    const node = scene[0] as RectSceneNode
    expect(node.w).toBeCloseTo(9)
    expect(node.h).toBeCloseTo(36)
    expect(node.x + node.w / 2).toBeCloseTo(5)
    expect(node.y + node.h / 2).toBeCloseTo(80)
    expect(node.style.opacity).toBe(0)
  })

  it("points and symbols scale up from nothing", () => {
    const symbol: SymbolSceneNode = {
      type: "symbol", x: 10, y: 10, size: 64, symbolType: "diamond", style: { fill: "#36f" }, datum: { x: 1, y: 1 }, pointId: "s"
    }
    const scene: SceneNode[] = [point(5, 5, "a"), symbol]
    const { at } = start(scene, intro())
    expect((scene[0] as PointSceneNode).r).toBe(0)
    expect((scene[1] as SymbolSceneNode).size).toBe(0)
    at(1000)
    expect((scene[0] as PointSceneNode).r).toBe(4)
    expect((scene[1] as SymbolSceneNode).size).toBe(64)
  })

  it("a heatmap intro runs: cells start transparent on the first frame", () => {
    // Regression: opacity-only starts set no geometry target, so no transition
    // began and the cells painted at full opacity.
    const scene = [cell(0, 0), cell(10, 0)]
    const { state, at } = start(scene, intro())
    expect(state.activeTransition).not.toBeNull()
    expect(scene.map((node) => node.style?.opacity)).toEqual([0, 0])
    at(500)
    expect(scene[0].style?.opacity).toBeCloseTo(0.5)
    expect(at(1000)).toBe(false)
    expect(scene.map((node) => node.style?.opacity)).toEqual([1, 1])
  })

  it("range bars grow up from their low end", () => {
    const candle: CandlestickSceneNode = {
      type: "candlestick", x: 10, openY: 60, closeY: 30, highY: 30, lowY: 60, bodyWidth: 6,
      upColor: "#36f", downColor: "#36f", wickColor: "#36f", wickWidth: 1, isUp: true,
      datum: { x: 1, y: 1 }, style: {}
    }
    const scene: SceneNode[] = [candle]
    const { at } = start(scene, intro())
    expect([candle.openY, candle.closeY, candle.highY, candle.lowY]).toEqual([60, 60, 60, 60])
    at(500)
    expect(candle.highY).toBeCloseTo(45)
    at(1000)
    expect([candle.openY, candle.closeY, candle.highY, candle.lowY]).toEqual([60, 30, 30, 60])
  })

  it("lines and areas are revealed by a clip fraction, or fade when asked", () => {
    const line = (): LineSceneNode => ({
      type: "line", path: [[0, 10], [50, 20]], style: { stroke: "#36f" }, datum: [], group: "a"
    })
    const area = (): AreaSceneNode => ({
      type: "area", topPath: [[0, 10], [50, 20]], bottomPath: [[0, 90], [50, 90]],
      style: { fill: "#36f" }, datum: [], group: "a"
    })
    const clipped: SceneNode[] = [line(), area()]
    const reveal = start(clipped, intro())
    expect(clipped.map((node) => (node as LineSceneNode)._introClipFraction)).toEqual([0, 0])
    reveal.at(400)
    expect((clipped[0] as LineSceneNode)._introClipFraction).toBeCloseTo(0.4)

    const faded: SceneNode[] = [line(), area()]
    const fade = start(faded, intro({ kind: "fade" }))
    expect(faded.map((node) => (node as LineSceneNode)._introClipFraction)).toEqual([undefined, undefined])
    expect(faded.map((node) => node.style?.opacity)).toEqual([0, 0])
    fade.at(1000)
    expect(faded.map((node) => node.style?.opacity)).toEqual([1, 1])
  })

  it("reveal: no mark moves, but a transition runs for the frame to clip against", () => {
    const scene = [bar(0, 40), bar(20, 60)]
    const { state, prevPos, at } = start(scene, intro({ kind: "reveal" }))
    expect(prevPos.size).toBe(0)
    expect((scene[0] as RectSceneNode).h).toBe(40)
    expect(state.activeTransition).toMatchObject({ startTime: 0, duration: 1000, intro: true })
    expect(at(500)).toBe(true)
    expect(at(1000)).toBe(false)
    expect(state.activeTransition).toBeNull()
  })
})

describe("XY intro timing", () => {
  it("staggers by x: the left bar leads, and a stacked column moves as one", () => {
    const scene = [bar(0, 40), bar(50, 40, { group: "a" }), bar(50, 40, { group: "b", datum: { binStart: 50 } }), bar(100, 40)]
    const { prevPos, at } = start(scene, intro({ stagger: 0.5 }))
    expect([...prevPos.values()].map((prev) => prev.u)).toEqual([0, 0.5, 0.5, 1])
    at(300)
    const heights = scene.map((node) => (node as RectSceneNode).h)
    // u = 0 is 60% along, u = 0.5 is 10% along, u = 1 has not started.
    expect(heights[0]).toBeCloseTo(24)
    expect(heights[1]).toBeCloseTo(4)
    expect(heights[2]).toBeCloseTo(4)
    expect(heights[3]).toBe(0)
    expect(at(1000)).toBe(false)
    expect(scene.map((node) => (node as RectSceneNode).h)).toEqual([40, 40, 40, 40])
  })

  it("orders by y or by draw order when asked", () => {
    const scene = [point(0, 90, "a"), point(10, 10, "b"), point(20, 50, "c")]
    const byY = new Map<string, PrevPosition>()
    synthesizeIntro(ctx, scene, intro({ stagger: 0.5, order: "y" }), BASELINE, byY, new Map())
    expect([...byY.values()].map((prev) => prev.u)).toEqual([1, 0, 0.5])
    const byIndex = new Map<string, PrevPosition>()
    synthesizeIntro(ctx, scene, intro({ stagger: 0.5, order: "index" }), BASELINE, byIndex, new Map())
    expect([...byIndex.values()].map((prev) => prev.u)).toEqual([0, 0.5, 1])
  })

  it("gives staggered marks their own style objects", () => {
    const shared = { fill: "#36f" }
    const scene: SceneNode[] = [
      { ...point(0, 0, "a"), style: shared },
      { ...point(100, 0, "b"), style: shared }
    ]
    const { at } = start(scene, intro({ kind: "fade", stagger: 0.5 }))
    at(300)
    expect(scene[0].style?.opacity).toBeCloseTo(0.6)
    expect(scene[1].style?.opacity).toBe(0)
    expect(shared).toEqual({ fill: "#36f" })
  })

  it("waits out a delay, holds the starting state, and uses the intro's own duration", () => {
    const scene = [bar(0, 40)]
    const { state, at } = start(scene, intro({ delay: 200, duration: 400 }))
    expect(state.activeTransition).toMatchObject({ startTime: 200, duration: 400 })
    at(150)
    expect((scene[0] as RectSceneNode).h).toBe(0)
    at(400)
    expect((scene[0] as RectSceneNode).h).toBeCloseTo(20)
    expect(at(600)).toBe(false)
  })

  it("leaves ordinary data-change transitions on one shared progress", () => {
    const scene = [bar(0, 40), bar(100, 40)]
    const prevPos = new Map<string, PrevPosition>([
      ["r::0", { x: 0, y: 100, w: 10, h: 0, opacity: 1 }],
      ["r::100", { x: 100, y: 100, w: 10, h: 0, opacity: 1 }]
    ])
    const state = startTransition(ctx, transition, { scene, exitNodes: [], activeTransition: null }, prevPos, new Map(), 0)
    expect(state.activeTransition).toEqual({ startTime: 0, duration: 1000 })
    advanceTransition(500, transition, state, prevPos, new Map())
    expect(scene.map((node) => (node as RectSceneNode).h)).toEqual([20, 20])
  })
})
