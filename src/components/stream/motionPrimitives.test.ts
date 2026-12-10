import "../../test-utils/provideOrdinalTransitionEngine"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  computeEasing,
  introSignature,
  resolveAnimateConfig,
  type ActiveTransition,
  type IntroSchedule,
  type ResolvedIntro
} from "./pipelineTransitionUtils"
import { cubicBezier } from "./cubicBezier"
import { durationForTravel, resolveTravelDuration, type DurationStep } from "./travelDuration"
import { sceneTravel } from "./transitionTravel"
import { advanceAndReport, type TransitionEndEvent } from "./transitionEnd"
import { createHoverRunTracker, hoverTargetKey, HOVER_RUN_GRACE_MS } from "./hoverRun"
import {
  advanceTransition,
  startTransition,
  snapshotPositions,
  type PrevPath,
  type PrevPosition,
  type TransitionContext
} from "./pipelineTransitions"
import { OrdinalPipelineStore } from "./OrdinalPipelineStore"
import type { RectSceneNode, SceneNode, TransitionConfig } from "./types"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("easing", () => {
  it("solves a cubic-bezier curve", () => {
    const linear = cubicBezier(0, 0, 1, 1)
    for (const t of [0, 0.1, 0.5, 0.9, 1]) expect(linear(t)).toBeCloseTo(t, 5)
    // CSS `ease` is cubic-bezier(0.25, 0.1, 0.25, 1).
    const ease = cubicBezier(0.25, 0.1, 0.25, 1)
    expect(ease(0.5)).toBeCloseTo(0.8024, 3)
    expect(ease(0)).toBe(0)
    expect(ease(1)).toBe(1)
    // An overshooting curve passes 1 on its way.
    expect(cubicBezier(0.34, 1.56, 0.64, 1)(0.6)).toBeGreaterThan(1)
  })

  it("keeps the two named curves and applies a function", () => {
    expect(computeEasing(0.5, "linear")).toBe(0.5)
    expect(computeEasing(0.5, "ease-out")).toBe(0.875)
    expect(computeEasing(0.5)).toBe(0.875)
    expect(computeEasing(0.5, (t) => t * t)).toBe(0.25)
    expect(computeEasing(0.5, cubicBezier(0.25, 0.1, 0.25, 1))).toBeCloseTo(0.8024, 3)
  })
})

describe("animate config", () => {
  it("carries a function easing and a duration scale, and eases out by default", () => {
    vi.stubGlobal("window", undefined)
    const steps: DurationStep[] = [{ upTo: 100, duration: 150 }, { duration: 300 }]
    const fn = (t: number) => t
    expect(resolveAnimateConfig({ easing: fn, travelDuration: steps }, undefined).transition)
      .toEqual({ duration: 300, easing: fn, travelDuration: steps })
    expect(resolveAnimateConfig({ easing: "linear" }, { duration: 80 }).transition)
      .toEqual({ duration: 80, easing: "linear" })
    expect(resolveAnimateConfig({ duration: 120 }, undefined).transition)
      .toEqual({ duration: 120, easing: "ease-out" })
    // A legacy transition's settings fill what the animate object leaves unset.
    expect(resolveAnimateConfig({ intro: "fade" }, { easing: fn, travelDuration: steps }).transition)
      .toEqual({ duration: 300, easing: fn, travelDuration: steps })
  })

  it("eases out for an easing it does not know", () => {
    vi.stubGlobal("window", undefined)
    for (const unknown of ["bounce", [0.2, 0, 0, 1], 7]) {
      const { transition } = resolveAnimateConfig({ easing: unknown as never }, undefined)
      expect(computeEasing(0.5, transition?.easing)).toBe(0.875)
    }
  })

  it("carries a schedule, which the signature leaves to identity", () => {
    vi.stubGlobal("window", undefined)
    const first: IntroSchedule = () => []
    const second: IntroSchedule = () => []
    const intro = (schedule: IntroSchedule | undefined) =>
      resolveAnimateConfig({ intro: { schedule } }, undefined).intro as ResolvedIntro
    expect(intro(first).schedule).toBe(first)
    expect(intro(undefined).schedule).toBeUndefined()
    // The signature covers the value fields; the frame hook follows `schedule` itself.
    expect(introSignature(intro(first))).toBe(introSignature(intro(second)))
    expect(introSignature(intro(first))).not.toBe(introSignature({ ...intro(first), stagger: 0.5 }))
  })
})

describe("duration from travel", () => {
  const steps: DurationStep[] = [{ upTo: 80, duration: 150 }, { upTo: 300, duration: 250 }, { duration: 400 }]

  it("reads a step scale", () => {
    expect(durationForTravel(0, steps)).toBe(150)
    expect(durationForTravel(80, steps)).toBe(150)
    expect(durationForTravel(81, steps)).toBe(250)
    expect(durationForTravel(5000, steps)).toBe(400)
    // With no open last step, the longest step covers everything beyond it.
    expect(durationForTravel(5000, steps.slice(0, 2))).toBe(250)
    expect(durationForTravel(10, [])).toBeUndefined()
    expect(durationForTravel(10, [{ duration: -1 }])).toBeUndefined()
  })

  it("resolves steps or a function, with a fallback", () => {
    expect(resolveTravelDuration(undefined, 100, 300)).toBe(300)
    expect(resolveTravelDuration(steps, 100, 300)).toBe(250)
    expect(resolveTravelDuration((px) => px * 2, 100, 300)).toBe(200)
    expect(resolveTravelDuration(() => Number.NaN, 100, 300)).toBe(300)
    expect(resolveTravelDuration([], 100, 300)).toBe(300)
    // The prop reaches the engines unchecked.
    expect(resolveTravelDuration("fast" as never, 100, 300)).toBe(300)
  })

  it("measures the farthest any mark has to go", () => {
    expect(sceneTravel([])).toBe(0)
    expect(sceneTravel([
      { x: 0, y: 0, _targetX: 30, _targetY: 40 },
      { x: 0, y: 0, w: 10, h: 10, _targetX: 0, _targetY: 0, _targetW: 10, _targetH: 90 },
      { x: 5, y: 5 }
    ])).toBe(80)
    expect(sceneTravel([{ path: [], _prevPath: [[0, 0], [10, 0]], _targetPath: [[0, 0], [10, 120]] }])).toBe(120)
    expect(sceneTravel([{ startAngle: 0, endAngle: 1, _targetStartAngle: 0, _targetEndAngle: 1.5, outerRadius: 100 }]))
      .toBeCloseTo(50)
  })

  it("times an XY data change by how far its bars move", () => {
    const ctx: TransitionContext = { runtimeMode: "bounded", getX: (d) => d?.x ?? 0, getY: (d) => d?.y ?? 0 }
    const transition: TransitionConfig = { duration: 300, easing: "linear", travelDuration: steps }
    const bar = (h: number): RectSceneNode => ({
      type: "rect", x: 0, y: 100 - h, w: 10, h, style: { fill: "#36f" }, datum: { binStart: 0 }
    })
    const run = (from: number, to: number) => {
      const prevPos = new Map<string, PrevPosition>()
      const prevPath = new Map<string, PrevPath>()
      snapshotPositions(ctx, [bar(from)], prevPos, prevPath)
      const scene: SceneNode[] = [bar(to)]
      const state = startTransition(ctx, transition, { scene, exitNodes: [], activeTransition: null }, prevPos, prevPath, 0)
      return { state, prevPos, prevPath }
    }
    expect(run(10, 40).state.activeTransition?.duration).toBe(150)
    const far = run(10, 95)
    expect(far.state.activeTransition?.duration).toBe(250)
    expect(advanceTransition(250, transition, far.state, far.prevPos, far.prevPath)).toBe(false)
  })

  it("times an ordinal intro by the plot it crosses, and a data change by its bars", () => {
    let time = 0
    const store = new OrdinalPipelineStore({
      chartType: "bar",
      windowSize: 500,
      windowMode: "sliding",
      extentPadding: 0,
      projection: "vertical",
      categoryAccessor: "category",
      valueAccessor: "value",
      oSort: false,
      transition: { duration: 1000, easing: "linear", travelDuration: steps },
      introAnimation: { kind: "auto", stagger: 0, delay: 0 },
      clock: () => time
    })
    store.ingest({ inserts: [{ category: "A", value: 10 }, { category: "B", value: 30 }], bounded: true })
    store.computeScene({ width: 400, height: 200 })
    // A vertical bar chart's intro crosses its 400px width.
    expect(store.activeTransition).toMatchObject({ duration: 400, intro: true })
    time = 400
    expect(store.advanceTransition(400)).toBe(false)
  })
})

describe("transition end", () => {
  /** A store whose transition the test sets, and whose advance clears it at `endsAt`. */
  const setup = () => {
    const events: TransitionEndEvent[] = []
    const store = {
      activeTransition: null as ActiveTransition | null,
      endsAt: Infinity,
      advanceTransition(now: number) {
        if (this.activeTransition && now >= this.endsAt) this.activeTransition = null
        return this.activeTransition !== null
      }
    }
    const tracked = { current: null as ActiveTransition | null }
    const notify = (event: TransitionEndEvent) => events.push(event)
    const frame = (now: number) => advanceAndReport(store, now, tracked, notify)
    return { events, store, tracked, frame }
  }

  it("reports a transition that reaches its last frame as done", () => {
    const { events, store, frame } = setup()
    store.activeTransition = { startTime: 0, duration: 100, intro: true }
    store.endsAt = 100
    expect(frame(50)).toBe(true)
    expect(events).toEqual([])
    expect(frame(100)).toBe(false)
    expect(events).toEqual([{ reason: "done", intro: true }])
    // Nothing more to report on idle frames.
    frame(116)
    expect(events).toHaveLength(1)
  })

  it("reports a transition that starts and lands in one frame", () => {
    const { events, store, frame } = setup()
    store.activeTransition = { startTime: 0, duration: 100 }
    store.endsAt = 0
    frame(1e6)
    expect(events).toEqual([{ reason: "done", intro: false }])
  })

  it("reports a replaced or dropped transition as interrupted", () => {
    const { events, store, frame } = setup()
    store.activeTransition = { startTime: 0, duration: 100, intro: true }
    frame(16)
    // A replayed intro took over between frames.
    store.activeTransition = { startTime: 50, duration: 100 }
    frame(66)
    expect(events).toEqual([{ reason: "interrupted", intro: true }])
    // The replacement was then cancelled outright.
    store.activeTransition = null
    frame(82)
    expect(events).toEqual([{ reason: "interrupted", intro: true }, { reason: "interrupted", intro: false }])
  })

  it("tracks without a listener", () => {
    const { store, tracked } = setup()
    store.activeTransition = { startTime: 0, duration: 100 }
    store.endsAt = 0
    expect(() => advanceAndReport(store, 10, tracked, undefined)).not.toThrow()
    expect(tracked.current).toBeNull()
  })
})

describe("hover runs", () => {
  it("marks the hover that starts a run, then every later target", () => {
    const tracker = createHoverRunTracker()
    expect(tracker.enter("a", 0)).toBe("first")
    // The pointer moving within one target is still the first hover.
    expect(tracker.enter("a", 16)).toBe("first")
    expect(tracker.enter("b", 32)).toBe("continuing")
    // Coming back to the first target does not restart the run.
    expect(tracker.enter("a", 48)).toBe("continuing")
  })

  it("continues a run across a short gap and starts a new one after a long gap", () => {
    const tracker = createHoverRunTracker()
    tracker.enter("a", 0)
    tracker.leave(100)
    expect(tracker.enter("b", 100 + HOVER_RUN_GRACE_MS)).toBe("continuing")
    tracker.leave(1000)
    tracker.leave(5000) // a second leave does not move the end of the run
    expect(tracker.enter("b", 1001 + HOVER_RUN_GRACE_MS)).toBe("first")
  })

  it("keys a hover by its mark, and a multi-series hover by the x it snapped to", () => {
    expect(hoverTargetKey({ data: {}, x: 10, y: 20 })).toBe("10|20")
    const series = [{ group: "a", value: 1, color: "#000", datum: {} }]
    expect(hoverTargetKey({ data: {}, x: 12, y: 99, xPx: 10, allSeries: series }))
      .toBe(hoverTargetKey({ data: {}, x: 17, y: 40, xPx: 10, allSeries: series }))
  })
})
