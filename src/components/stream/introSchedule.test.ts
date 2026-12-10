import "../../test-utils/registerBuiltInXYPlugins"
import "../../test-utils/provideXYTransitionEngine"
import { describe, expect, it, vi } from "vitest"
import { introProgress, planIntroTimings, timedProgress, type IntroTimed } from "./introPlan"
import { cubicBezier } from "./cubicBezier"
import { frontSchedule } from "./frontSchedule"
import {
  advanceTransition,
  startTransition,
  synthesizeIntro,
  type PrevPath,
  type PrevPosition,
  type TransitionContext,
  type TransitionState
} from "./pipelineTransitions"
import type { IntroPlot } from "./pipelineTransitionTypes"
import {
  DEFAULT_INTRO,
  computeEasing,
  type IntroMark,
  type IntroSchedule,
  type ResolvedIntro
} from "./pipelineTransitionUtils"
import { PipelineStore } from "./PipelineStore"
import type { LineSceneNode, PointSceneNode, RectSceneNode, SceneNode, TransitionConfig } from "./types"

const ctx: TransitionContext = {
  runtimeMode: "bounded",
  getX: (d) => d?.x ?? 0,
  getY: (d) => d?.y ?? 0
}
const transition: TransitionConfig = { duration: 1000, easing: "linear" }
const BASELINE = 100
const plan = { stagger: 0, order: "x" as const, width: 100, height: 100 }

const intro = (overrides: Partial<ResolvedIntro> = {}): ResolvedIntro => ({ ...DEFAULT_INTRO, ...overrides })
const bar = (x: number, h: number): RectSceneNode => ({
  type: "rect", x, y: BASELINE - h, w: 10, h, style: { fill: "#36f" }, datum: { binStart: x }
})
const point = (x: number, y: number, id: string): PointSceneNode => ({
  type: "point", x, y, r: 4, style: { fill: "#36f" }, datum: { x, y }, pointId: id
})
const line = (path: [number, number][]): LineSceneNode => ({
  type: "line", path, group: "series", style: { stroke: "#36f" }
} as LineSceneNode)

const mark = (overrides: Partial<IntroMark> = {}): IntroMark => ({ type: "rect", u: 0, index: 0, x: 0, y: 0, ...overrides })

/** Synthesize a scheduled intro for `scene` and start it at t=0. */
function start(scene: SceneNode[], settings: ResolvedIntro, plot: IntroPlot = { width: 100, height: 100, transition }) {
  const prevPos = new Map<string, PrevPosition>()
  const prevPath = new Map<string, PrevPath>()
  const scheduled = synthesizeIntro(ctx, scene, settings, BASELINE, prevPos, prevPath, plot)
  const started = scheduled === undefined ? settings : { ...settings, duration: scheduled }
  const state: TransitionState = startTransition(
    ctx, transition, { scene, exitNodes: [], activeTransition: null }, prevPos, prevPath, 0, started
  )
  const at = (now: number) => advanceTransition(now, transition, state, prevPos, prevPath)
  return { state, prevPos, prevPath, at, scheduled }
}

describe("timedProgress", () => {
  it("is the shared easing for a mark with no timing of its own", () => {
    expect(timedProgress(0.25, undefined, "linear")).toBe(0.25)
    expect(timedProgress(0.25, {}, "linear")).toBe(0.25)
  })

  it("runs a mark from its start for its span, on its own easing", () => {
    const timed: IntroTimed = { start: 0.5, span: 0.25 }
    expect(timedProgress(0.4, timed, "linear")).toBe(0)
    expect(timedProgress(0.625, timed, "linear")).toBeCloseTo(0.5)
    expect(timedProgress(0.9, timed, "linear")).toBe(1)
    expect(timedProgress(0.625, { ...timed, ease: (t) => t * t }, "linear")).toBeCloseTo(0.25)
  })

  it("lands a mark with no span the moment its start arrives", () => {
    expect(timedProgress(0.49, { start: 0.5, span: 0 }, "linear")).toBe(0)
    expect(timedProgress(0.5, { start: 0.5, span: 0 }, "linear")).toBe(1)
  })
})

describe("planIntroTimings", () => {
  it("turns a stagger into starts and spans that match introProgress", () => {
    const entries: IntroTimed[] = [{ u: 0 }, { u: 0.5 }, { u: 1 }]
    expect(planIntroTimings(entries, { ...plan, stagger: 0.4 }, 800)).toEqual({ duration: 800, staged: true })
    for (const entry of entries) {
      for (const t of [0, 0.2, 0.5, 0.8, 1]) {
        expect(timedProgress(t, entry, "ease-out")).toBe(introProgress(t, entry.u!, 0.4, "ease-out"))
      }
    }
  })

  it("leaves marks untimed with neither a stagger nor a schedule", () => {
    const entries: IntroTimed[] = [{ u: 0 }, { u: 1 }]
    expect(planIntroTimings(entries, plan, 800)).toEqual({ duration: 800, staged: false })
    expect(entries).toEqual([{ u: 0 }, { u: 1 }])
  })

  it("asks a schedule for milliseconds and lasts until the last mark lands", () => {
    const schedule = vi.fn<IntroSchedule>(() => [
      { delay: 0, duration: 100 },
      { delay: 300, duration: 100, easing: "linear" }
    ])
    const entries: IntroTimed[] = [{ u: 0, mark: mark({ x: 5 }) }, { u: 1, mark: mark({ x: 95 }) }]
    const planned = planIntroTimings(entries, { ...plan, schedule }, 1000)
    expect(planned).toEqual({ duration: 400, staged: true })
    expect(schedule).toHaveBeenCalledWith(
      [expect.objectContaining({ x: 5, index: 0 }), expect.objectContaining({ x: 95, index: 1 })],
      { duration: 1000, order: "x", width: 100, height: 100 }
    )
    expect(entries[0]).toMatchObject({ start: 0, span: 0.25 })
    expect(entries[1]).toMatchObject({ start: 0.75, span: 0.25, ease: "linear" })
    // The descriptions are dropped once the schedule has run.
    expect(entries.every((entry) => entry.mark === undefined)).toBe(true)
  })

  it("lets a mark the schedule skips run for the whole intro", () => {
    const entries: IntroTimed[] = [{ mark: mark() }, { mark: mark() }]
    planIntroTimings(entries, { ...plan, schedule: () => [{ delay: 100, duration: 100 }, null] }, 1000)
    expect(entries[0]).toMatchObject({ start: 0.5, span: 0.5 })
    expect(entries[1].span).toBeUndefined()
  })

  it("falls back to the configured duration when a schedule times nothing usable", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const entries: IntroTimed[] = [{ mark: mark() }]
    const negative: IntroSchedule = () => [{ delay: -5, duration: Number.NaN }]
    expect(planIntroTimings(entries, { ...plan, schedule: negative }, 700)).toEqual({ duration: 700, staged: false })
    const notAnArray = (() => "soon") as unknown as IntroSchedule
    expect(planIntroTimings([{ mark: mark() }], { ...plan, schedule: notAnArray }, 700))
      .toEqual({ duration: 700, staged: false })
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})

describe("frontSchedule", () => {
  const context = { duration: 1000, order: "x" as const, width: 200, height: 100 }

  it("uncovers a line across the whole crossing on the front's easing", () => {
    const [timing] = frontSchedule({ easing: "linear" })([mark({ type: "line" })], context)
    expect(timing).toEqual({ delay: 0, duration: 1000, easing: "linear" })
  })

  it("starts each mark when a linear front reaches its pixel", () => {
    const timings = frontSchedule({ easing: "linear", markDuration: 120 })(
      [mark({ x: 0 }), mark({ x: 50 }), mark({ x: 200 })], context
    )
    expect(timings.map((timing) => timing?.delay)).toEqual([0, expect.closeTo(250, 3), 1000])
    expect(timings.every((timing) => timing?.duration === 120)).toBe(true)
  })

  it("starts marks earlier under a front that eases out", () => {
    const [timing] = frontSchedule({ markEasing: "linear" })([mark({ x: 100 })], context)
    // An ease-out front is halfway across well before half its time.
    const reached = timing!.delay / 1000
    expect(reached).toBeLessThan(0.5)
    expect(computeEasing(reached, "ease-out")).toBeCloseTo(0.5, 4)
    expect(timing!.easing).toBe("linear")
  })

  it("starts the last mark when an overshooting front first reaches the edge", () => {
    const easing = cubicBezier(0.34, 1.56, 0.64, 1)
    const [timing] = frontSchedule({ easing })([mark({ x: context.width })], context)
    const arrival = timing!.delay / context.duration
    expect(arrival).toBeLessThan(0.6)
    expect(easing(arrival)).toBeCloseTo(1, 5)
  })

  it("follows y for a horizontal order, the mark's place when there is no axis, and its own duration", () => {
    const byY = frontSchedule({ easing: "linear", duration: 400 })([mark({ y: 25 })], { ...context, order: "y" })
    expect(byY[0]?.delay).toBeCloseTo(100, 3)
    const byIndex = frontSchedule({ easing: "linear" })([mark({ u: 0.3 })], { ...context, order: "index" })
    expect(byIndex[0]?.delay).toBeCloseTo(300, 3)
  })
})

describe("XY scheduled intro", () => {
  it("keeps anticipation and overshoot within drawable size, opacity and clip ranges", () => {
    const dot = point(50, 20, "a")
    const path = line([[0, 80], [100, 20]])
    const easing = cubicBezier(0.3, -1, 0.7, 2)
    const schedule: IntroSchedule = marks => marks.map(() => ({ delay: 0, duration: 1000, easing }))
    const { at } = start([path, dot], intro({ schedule }))

    at(100)
    expect(easing(0.1)).toBeLessThan(0)
    expect(dot.r).toBe(0)
    expect(dot.style.opacity).toBe(0)
    expect(path._introClipFraction).toBe(0)

    at(900)
    expect(dot.r).toBeGreaterThan(4)
    expect(dot.style.opacity).toBe(1)
    expect(path._introClipFraction).toBe(1)
    expect(at(1000)).toBe(false)
    expect(dot.r).toBe(4)
  })

  it("gives each bar its own window and lasts until the last one lands", () => {
    const scene = [bar(0, 40), bar(50, 40), bar(100, 40)]
    const schedule: IntroSchedule = (marks) => marks.map((_, i) => ({ delay: i * 200, duration: 100, easing: "linear" }))
    const { state, at, scheduled } = start(scene, intro({ schedule }))
    expect(scheduled).toBe(500)
    expect(state.activeTransition).toMatchObject({ duration: 500, staged: true })
    const heights = () => scene.map((node) => (node as RectSceneNode).h)

    at(50)
    expect(heights()).toEqual([expect.closeTo(20), 0, 0])
    at(250)
    expect(heights()).toEqual([40, expect.closeTo(20), 0])
    at(450)
    expect(heights()).toEqual([40, 40, expect.closeTo(20)])
    expect(at(500)).toBe(false)
    expect(heights()).toEqual([40, 40, 40])
  })

  it("describes marks to the schedule: type, place, pixels, series and datum", () => {
    const schedule = vi.fn<IntroSchedule>(() => [])
    const scene: SceneNode[] = [line([[0, 80], [100, 20]]), point(0, 80, "a"), point(100, 20, "b")]
    start(scene, intro({ schedule }), { width: 100, height: 100, transition: { duration: 600 } })
    const [marks, context] = schedule.mock.calls[0]
    expect(context).toEqual({ duration: 600, order: "x", width: 100, height: 100 })
    expect(marks.map(({ type, u, index, x, y }) => ({ type, u, index, x, y }))).toEqual([
      { type: "line", u: 0, index: 0, x: 0, y: 80 },
      { type: "point", u: 0, index: 1, x: 0, y: 80 },
      { type: "point", u: 1, index: 2, x: 100, y: 20 }
    ])
    expect(marks[0].group).toBe("series")
    expect(marks[2].datum).toEqual({ x: 100, y: 20 })
  })

  it("moves each point as one eased front uncovers the line", () => {
    const scene: SceneNode[] = [line([[0, 80], [50, 50], [100, 20]]), point(0, 80, "a"), point(50, 50, "b"), point(100, 20, "c")]
    const schedule = frontSchedule({ easing: "linear", duration: 1000, markDuration: 100, markEasing: "linear" })
    const { state, at } = start(scene, intro({ schedule }))
    // The last point starts as the front arrives at 1000ms and takes 100ms.
    expect(state.activeTransition?.duration).toBeCloseTo(1100, 3)
    const radii = () => scene.slice(1).map((node) => (node as PointSceneNode).r)

    at(550)
    // The front is 55% across: the line is uncovered that far, the first
    // point has landed, the middle one is halfway through its move.
    expect((scene[0] as LineSceneNode)._introClipFraction).toBeCloseTo(0.55, 3)
    expect(radii()).toEqual([4, expect.closeTo(2, 2), 0])
    expect(at(1100)).toBe(false)
    expect(radii()).toEqual([4, 4, 4])
    expect((scene[0] as LineSceneNode)._introClipFraction).toBeUndefined()
  })

  it("ignores a schedule that is not a function", () => {
    const { scheduled, state, at } = start(
      [bar(0, 40), bar(50, 40)], intro({ schedule: "soon" as unknown as IntroSchedule })
    )
    expect(scheduled).toBeUndefined()
    expect(state.activeTransition).not.toHaveProperty("staged")
    at(500)
    // Both bars grow together, on the transition's own duration.
    expect(state.scene.map((node) => (node as RectSceneNode).h)).toEqual([20, 20])
  })

  it("takes the intro's duration from a travel scale and the plot it crosses", () => {
    const steps = [{ upTo: 150, duration: 200 }, { duration: 500 }]
    const plot = (width: number, height: number) => ({ width, height, transition: { duration: 1000, travelDuration: steps } })
    // Along x a 100px-wide plot is a short crossing; along y a 400px-tall one is long.
    expect(start([bar(0, 40)], intro(), plot(100, 400)).scheduled).toBe(200)
    expect(start([bar(0, 40)], intro({ order: "y" }), plot(100, 400)).scheduled).toBe(500)
    // A reveal moves no mark but still crosses the plot.
    expect(start([bar(0, 40)], intro({ kind: "reveal" }), plot(100, 400)).scheduled).toBe(200)
    // The intro's own duration wins.
    expect(start([bar(0, 40)], intro({ duration: 700 }), plot(100, 400)).scheduled).toBeUndefined()
  })

  it("ignores a schedule on a plot-wide reveal", () => {
    const schedule = vi.fn<IntroSchedule>(() => [])
    const { scheduled, prevPos } = start([bar(0, 40)], intro({ kind: "reveal", schedule }))
    expect(scheduled).toBeUndefined()
    expect(schedule).not.toHaveBeenCalled()
    expect(prevPos.size).toBe(0)
  })
})

describe("PipelineStore scheduled intro", () => {
  it("runs the schedule with the plot's size and takes its duration", () => {
    const schedule = vi.fn<IntroSchedule>((marks) => marks.map((_, i) => ({ delay: i * 100, duration: 50 })))
    const store = new PipelineStore({
      chartType: "scatter",
      windowSize: 100,
      windowMode: "sliding",
      arrowOfTime: "right",
      extentPadding: 0,
      xAccessor: "x",
      yAccessor: "y",
      transition: { duration: 1000, easing: "linear" },
      introAnimation: { kind: "auto", stagger: 0, delay: 0, schedule },
      clock: () => 0
    })
    store.ingest({ inserts: [{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 2 }], bounded: true })
    store.computeScene({ width: 400, height: 200 })

    expect(schedule.mock.calls[0][1]).toEqual({ duration: 1000, order: "x", width: 400, height: 200 })
    expect(store.activeTransition).toMatchObject({ duration: 250, staged: true, intro: true })
    expect(store.advanceTransition(250)).toBe(false)
    expect(store.scene.every((node) => (node as PointSceneNode).r > 0)).toBe(true)
  })
})
