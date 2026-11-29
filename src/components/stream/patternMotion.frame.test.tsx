import "../../test-utils/registerBuiltInXYPlugins"
import * as React from "react"
import { act, render } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { setupCanvasMock, type CanvasContextMock } from "../../test-utils/canvasMock"
import { FILL_PATTERN_MOTION_STEP_MS, preloadFillPatterns } from "./fillPattern/runtime"
import StreamXYFrame from "./StreamXYFrame"
import StreamGeoFrame from "./StreamGeoFrame"
import StreamPhysicsFrame, { type StreamPhysicsFrameHandle } from "./physics/StreamPhysicsFrame"
import type { FillPatternCellContext } from "./fillPattern/types"
import StreamOrdinalFrame from "./StreamOrdinalFrame"
import StreamNetworkFrame from "./StreamNetworkFrame"
import { createFrameScheduler } from "./test-utils/frameScheduler"

// A fill pattern with `motion` (the "pulse" preset) redraws while it is on
// screen, and only then: this is the one thing that keeps an otherwise
// settled chart's frame loop alive, so each way out of it is pinned here.
const STEP = FILL_PATTERN_MOTION_STEP_MS

const bar = (fillPattern: unknown) => () => ({
  nodes: [{
    type: "rect" as const, x: 20, y: 10, w: 32, h: 96,
    style: { fill: "#2563eb", fillPattern },
    datum: { id: "a" }
  }]
})

const square = {
  type: "Feature" as const,
  properties: { name: "square" },
  geometry: {
    type: "Polygon" as const,
    coordinates: [[[-20, -20], [20, -20], [20, 20], [-20, 20], [-20, -20]]]
  }
}

function stubReducedMotion(reduced: boolean): () => void {
  const original = window.matchMedia
  window.matchMedia = ((query: string) => ({
    matches: reduced && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null
  })) as unknown as typeof window.matchMedia
  return () => {
    if (original) window.matchMedia = original
    else Reflect.deleteProperty(window, "matchMedia")
  }
}

describe("frames with a moving fill pattern", () => {
  let restoreCanvas: (() => void) | null = null
  let ctx: CanvasContextMock
  let time = 0
  const clock = () => time
  /** Cells this small are drawn as one rect each. */
  const cellsDrawn = () => (ctx.rect as ReturnType<typeof vi.fn>).mock.calls.length

  beforeAll(() => preloadFillPatterns())
  beforeEach(() => {
    time = 1000
    restoreCanvas = setupCanvasMock({ stubRaf: "noop" })
    ctx = HTMLCanvasElement.prototype.getContext.call(
      document.createElement("canvas"), "2d"
    ) as unknown as CanvasContextMock
  })
  afterEach(() => {
    restoreCanvas?.()
    restoreCanvas = null
    vi.restoreAllMocks()
  })

  const xyFrame = (scheduler: ReturnType<typeof createFrameScheduler>, fillPattern: unknown, extra = {}) => (
    <StreamXYFrame
      chartType="custom"
      customLayout={bar(fillPattern) as never}
      data={[{ id: "a" }]}
      size={[200, 140]}
      frameScheduler={scheduler.scheduler}
      clock={clock}
      {...extra}
    />
  )
  /** Run the scheduled frame at the current clock time. */
  const tick = (scheduler: ReturnType<typeof createFrameScheduler>, advance = 0) => {
    time += advance
    act(() => scheduler.flush(time))
  }

  it("keeps a frame pending while the pattern is on screen, and repaints once per step", () => {
    const scheduler = createFrameScheduler()
    render(xyFrame(scheduler, "pulse"))
    tick(scheduler)
    expect(scheduler.pendingCount).toBe(1)
    const first = cellsDrawn()
    expect(first).toBeGreaterThan(0)

    // Frames inside one step leave the data canvas alone.
    tick(scheduler, 16)
    tick(scheduler, 16)
    expect(cellsDrawn()).toBe(first)
    expect(scheduler.pendingCount).toBe(1)

    // The next step redraws the cells.
    tick(scheduler, STEP)
    expect(cellsDrawn()).toBeGreaterThan(first)
    expect(scheduler.pendingCount).toBe(1)
  })

  it("leaves a still pattern's chart idle", () => {
    const scheduler = createFrameScheduler()
    render(xyFrame(scheduler, "grid"))
    tick(scheduler)
    tick(scheduler, STEP * 2)
    expect(scheduler.pendingCount).toBe(0)
  })

  it("stops when the pattern leaves the scene", () => {
    const scheduler = createFrameScheduler()
    const view = render(xyFrame(scheduler, "pulse"))
    tick(scheduler)
    expect(scheduler.pendingCount).toBe(1)
    act(() => view.rerender(xyFrame(scheduler, "grid")))
    tick(scheduler, STEP)
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(0)
  })

  it("draws the still frame under reduced motion and asks for no more frames", () => {
    const restoreMotion = stubReducedMotion(true)
    try {
      const scheduler = createFrameScheduler()
      render(xyFrame(scheduler, "pulse"))
      tick(scheduler)
      expect(cellsDrawn()).toBeGreaterThan(0)
      tick(scheduler, STEP * 2)
      expect(scheduler.pendingCount).toBe(0)
    } finally {
      restoreMotion()
    }
  })

  it("stops while paused and starts again on resume", () => {
    const scheduler = createFrameScheduler()
    const view = render(xyFrame(scheduler, "pulse"))
    tick(scheduler)
    expect(scheduler.pendingCount).toBe(1)

    act(() => view.rerender(xyFrame(scheduler, "pulse", { paused: true })))
    tick(scheduler, STEP)
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(0)

    act(() => view.rerender(xyFrame(scheduler, "pulse", { paused: false })))
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(1)
  })

  it("keeps a bar chart running for a moving pattern, and stops without one", () => {
    const scheduler = createFrameScheduler()
    const ordinal = (fillPattern: unknown) => (
      <StreamOrdinalFrame
        chartType="bar"
        data={[{ category: "a", value: 6 }, { category: "b", value: 9 }]}
        oAccessor="category"
        rAccessor="value"
        pieceStyle={() => ({ fill: "#2563eb", fillPattern }) as never}
        size={[240, 200]}
        frameScheduler={scheduler.scheduler}
        clock={clock}
      />
    )
    const view = render(ordinal("pulse"))
    tick(scheduler)
    expect(cellsDrawn()).toBeGreaterThan(0)
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(1)

    act(() => view.rerender(ordinal("grid")))
    tick(scheduler, STEP)
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(0)
  })

  it("passes the frame clock to filled connectors and stops after removing motion", () => {
    const scheduler = createFrameScheduler()
    const times = new Set<number>()
    const cell = (c: FillPatternCellContext) => {
      times.add(c.time)
      return {}
    }
    const ordinal = (motion: boolean) => (
      <StreamOrdinalFrame chartType="custom" data={[{ value: 10, category: "a" }]}
        customLayout={() => ({
          nodes: [[0, 0, 50, 0], [50, 0, 50, 50], [50, 50, 0, 50], [0, 50, 0, 0]].map(([x1, y1, x2, y2]) => ({
            type: "connector" as const, x1, y1, x2, y2, datum: {},
            style: { fill: "blue", fillPattern: { cell, motion } }
          }))
        })}
        size={[200, 140]} frameScheduler={scheduler.scheduler} clock={clock} />
    )
    const view = render(ordinal(true))
    tick(scheduler)
    tick(scheduler, STEP * 2)
    expect(times.size).toBeGreaterThan(1)
    view.rerender(ordinal(false))
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(0)
  })

  it("animates a settled physics body's cells without advancing its simulation", () => {
    const scheduler = createFrameScheduler()
    const ref = React.createRef<StreamPhysicsFrameHandle>()
    const times = new Set<number>()
    const cell = (c: FillPatternCellContext) => {
      times.add(c.time)
      return {}
    }
    const config = { fixedDt: 0.01, kernel: { gravity: { x: 0, y: 0 }, sleepSpeed: 100, sleepAfter: 0.01 } }
    const physics = (paused: boolean) => <StreamPhysicsFrame ref={ref} config={config} paused={paused}
      bodyStyle={{ fill: "blue", fillPattern: { cell, motion: true } }} size={[200, 140]}
      frameScheduler={scheduler.scheduler} clock={clock} />
    const view = render(physics(false))
    act(() => ref.current!.push({ id: "a", x: 40, y: 40, shape: { type: "circle", radius: 15 }, mass: 1 }))
    for (let i = 0; i < 8; i++) tick(scheduler, STEP)
    const elapsed = ref.current!.snapshot().elapsedSeconds
    times.clear()
    tick(scheduler, STEP)
    tick(scheduler, STEP)
    expect(times.size).toBe(2)
    expect(ref.current!.snapshot().elapsedSeconds).toBe(elapsed)
    view.rerender(physics(true))
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(0)
    expect(times.has(0)).toBe(true)
  })

  it("keeps a network running for a moving pattern on its nodes, repainting once per step", () => {
    const scheduler = createFrameScheduler()
    const network = (fillPattern: unknown) => (
      <StreamNetworkFrame
        chartType="treemap"
        data={{ name: "root", children: [{ name: "a", value: 6 }, { name: "b", value: 9 }] }}
        valueAccessor="value"
        nodeStyle={() => ({ fill: "#2563eb", fillPattern }) as never}
        // No entrance effects: the only thing asking for frames is the pattern.
        animate={false}
        size={[260, 200]}
        frameScheduler={scheduler.scheduler}
        clock={clock}
      />
    )
    const view = render(network("pulse"))
    tick(scheduler)
    tick(scheduler, STEP)
    const first = cellsDrawn()
    expect(first).toBeGreaterThan(0)
    expect(scheduler.pendingCount).toBe(1)
    tick(scheduler, 16)
    expect(cellsDrawn()).toBe(first)
    tick(scheduler, STEP)
    expect(cellsDrawn()).toBeGreaterThan(first)

    act(() => view.rerender(network("grid")))
    tick(scheduler, STEP)
    tick(scheduler, STEP)
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(0)
  })

  it("keeps a map repainting for a moving pattern on its areas", () => {
    const scheduler = createFrameScheduler()
    const geo = (fillPattern: unknown) => (
      <StreamGeoFrame
        projection="equirectangular"
        areas={[square]}
        areaStyle={{ fill: "#2563eb", fillPattern } as never}
        size={[300, 200]}
        frameScheduler={scheduler.scheduler}
        clock={clock}
      />
    )
    const view = render(geo("pulse"))
    tick(scheduler)
    const first = cellsDrawn()
    expect(first).toBeGreaterThan(0)
    expect(scheduler.pendingCount).toBe(1)
    tick(scheduler, 16)
    expect(cellsDrawn()).toBe(first)
    tick(scheduler, STEP)
    expect(cellsDrawn()).toBeGreaterThan(first)

    act(() => view.rerender(geo("grid")))
    tick(scheduler, STEP)
    tick(scheduler, STEP)
    expect(scheduler.pendingCount).toBe(0)
  })
})
