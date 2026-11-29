import "../../test-utils/registerBuiltInXYPlugins"
import "../../test-utils/provideXYTransitionEngine"
import { describe, expect, it } from "vitest"
import { PipelineStore, type PipelineConfig } from "./PipelineStore"
import type { ResolvedIntro } from "./pipelineTransitionUtils"
import type { PointSceneNode } from "./types"

const rows = [{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 2 }]
const layout = { width: 400, height: 200 }
const intro = (overrides: Partial<ResolvedIntro> = {}): ResolvedIntro => ({
  kind: "auto", stagger: 0, delay: 0, ...overrides
})

/** A store on a controllable clock, with its first scene built. */
function build(introAnimation: PipelineConfig["introAnimation"], chartType: PipelineConfig["chartType"] = "scatter") {
  let time = 0
  const store = new PipelineStore({
    chartType,
    windowSize: 100,
    windowMode: "sliding",
    arrowOfTime: "right",
    extentPadding: 0,
    xAccessor: "x",
    yAccessor: "y",
    transition: { duration: 1000, easing: "linear" },
    introAnimation,
    clock: () => time
  })
  store.ingest({ inserts: rows, bounded: true })
  store.computeScene(layout)
  return {
    store,
    advance: (to: number) => {
      time = to
      return store.advanceTransition(to)
    },
    radii: () => store.scene.map((node) => (node as PointSceneNode).r)
  }
}

describe("PipelineStore intros", () => {
  it("skips a zero-duration intro with a positive update duration", () => {
    const { store, radii } = build(intro({ kind: "reveal", duration: 0 }))
    expect(radii().every(r => r > 0)).toBe(true)
    expect(store.introReveal).toBeNull()
    expect(store.activeTransition).toBeNull()
  })

  it("runs the configured kind: a fade keeps the radius and starts transparent", () => {
    const { store, advance, radii } = build(intro({ kind: "fade" }))
    expect(radii().every((r) => r > 0)).toBe(true)
    expect(store.scene.map((node) => node.style?.opacity)).toEqual([0, 0, 0])
    advance(1000)
    // The intro ends at the points' own authored opacity.
    const authored = build(false).store.scene.map((node) => node.style?.opacity ?? 1)
    expect(store.scene.map((node) => node.style?.opacity)).toEqual(authored)
    expect(store.activeTransition).toBeNull()
  })

  it("lands on the final state at once when the intro has no duration", () => {
    let time = 0
    const store = new PipelineStore({
      chartType: "scatter",
      windowSize: 100,
      windowMode: "sliding",
      arrowOfTime: "right",
      extentPadding: 0,
      xAccessor: "x",
      yAccessor: "y",
      transition: { duration: 0, easing: "linear" },
      introAnimation: intro(),
      clock: () => time
    })
    store.ingest({ inserts: rows, bounded: true })
    store.computeScene(layout)
    // No NaN radius or opacity for a frame, which a 0 / 0 progress would give.
    for (const node of store.scene as PointSceneNode[]) {
      expect(node.r).toBeGreaterThan(0)
      expect(Number.isFinite(node.style.opacity ?? 1)).toBe(true)
    }
    time = 16
    store.advanceTransition(16)
    expect(store.activeTransition).toBeNull()
  })

  it("accepts the legacy `true` setting as the default intro", () => {
    const { radii } = build(true)
    expect(radii()).toEqual([0, 0, 0])
  })

  it("staggers left to right", () => {
    const { advance, radii } = build(intro({ stagger: 0.5 }))
    advance(300)
    const [first, middle, last] = radii()
    expect(first).toBeGreaterThan(middle)
    expect(middle).toBeGreaterThan(last)
    expect(last).toBe(0)
  })

  it("exposes a reveal fraction that runs 0 to 1 and clears, with marks at their final state", () => {
    const { store, advance, radii } = build(intro({ kind: "reveal" }))
    expect(radii().every((r) => r > 0)).toBe(true)
    expect(store.introReveal).toBe(0)
    advance(250)
    expect(store.introReveal).toBeCloseTo(0.25)
    advance(1000)
    expect(store.introReveal).toBeNull()
  })

  it("cancelling a reveal clears the clip at once", () => {
    const { store } = build(intro({ kind: "reveal" }))
    store.cancelIntroAnimation()
    expect(store.introReveal).toBeNull()
    expect(store.activeTransition).toBeNull()
  })

  it("replayIntro re-arms the intro with the data kept", () => {
    const { store, advance, radii } = build(intro())
    advance(1000)
    expect(radii().every((r) => r > 0)).toBe(true)
    store.replayIntro()
    store.computeScene(layout)
    expect(store.getData()).toHaveLength(3)
    expect(radii()).toEqual([0, 0, 0])
    expect(store.activeTransition).not.toBeNull()
  })

  it("replays when the replay key changes, and not when it stays the same", () => {
    const { store, advance, radii } = build(intro({ replayKey: 1 }))
    advance(1000)
    store.updateConfig({ introAnimation: intro({ replayKey: 1 }) })
    store.computeScene(layout)
    expect(radii().every((r) => r > 0)).toBe(true)

    store.updateConfig({ introAnimation: intro({ replayKey: 2 }) })
    store.computeScene(layout)
    expect(radii()).toEqual([0, 0, 0])
  })

  it("a replay mid-intro starts over from the beginning", () => {
    const { store, advance, radii } = build(intro({ replayKey: "a" }))
    advance(500)
    expect(radii().every((r) => r > 0)).toBe(true)
    store.updateConfig({ introAnimation: intro({ replayKey: "b" }) })
    store.computeScene(layout)
    expect(radii()).toEqual([0, 0, 0])
  })
})
