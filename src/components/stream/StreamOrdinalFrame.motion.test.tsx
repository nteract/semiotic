import "../../test-utils/provideOrdinalTransitionEngine"
import React from "react"
import { act, fireEvent, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import StreamOrdinalFrame from "./StreamOrdinalFrame"
import { OrdinalPipelineStore } from "./OrdinalPipelineStore"
import type { FrameScheduler } from "./useFrame"
import type { TransitionEndEvent } from "./transitionEnd"
import type { IntroSchedule } from "./pipelineTransitionUtils"
import { HOVER_RUN_GRACE_MS } from "./hoverRun"
import { setupCanvasMock } from "../../test-utils/canvasMock"
import type { HoverData } from "./types"
import type { StreamOrdinalFrameProps } from "./ordinalTypes"

const bars = (values: number[]) => values.map((value, i) => ({ category: "ABC"[i], value }))

// Three bars across 300px with no margins: each column is 100px wide.
const baseProps: StreamOrdinalFrameProps = {
  chartType: "bar",
  oAccessor: "category",
  rAccessor: "value",
  rExtent: [0, 100],
  size: [300, 100],
  margin: { top: 0, right: 0, bottom: 0, left: 0 },
  showAxes: false,
  accessibleTable: false
}

describe("StreamOrdinalFrame hover runs", () => {
  let restore: () => void
  beforeEach(() => { restore = setupCanvasMock() })
  afterEach(() => restore())

  it("tags the hover that starts a run, on the callback and on the tooltip", async () => {
    let clock = 1000
    const onHover = vi.fn()
    const { container } = render(
      <StreamOrdinalFrame
        {...baseProps}
        data={bars([80, 60, 90])}
        enableHover
        clock={() => clock}
        customHoverBehavior={onHover}
      />
    )
    await act(async () => { await Promise.resolve() })
    const frame = container.querySelector<HTMLElement>(".stream-ordinal-frame div[role='img']")!
    const hoverAt = (clientX: number) => {
      fireEvent.mouseMove(frame, { clientX, clientY: 70 })
      return onHover.mock.calls.at(-1)?.[0] as HoverData | null | undefined
    }
    const tooltipRun = () =>
      container.querySelector(".stream-ordinal-tooltip")?.getAttribute("data-semiotic-hover-run")

    expect(hoverAt(50)?.hoverRun).toBe("first")
    expect(tooltipRun()).toBe("first")
    // The next bar continues the run.
    expect(hoverAt(150)?.hoverRun).toBe("continuing")
    expect(tooltipRun()).toBe("continuing")

    // A brief gap continues the run; a long one starts another.
    fireEvent.mouseLeave(frame)
    clock += HOVER_RUN_GRACE_MS - 1
    expect(hoverAt(250)?.hoverRun).toBe("continuing")
    fireEvent.mouseLeave(frame)
    clock += HOVER_RUN_GRACE_MS + 1
    expect(hoverAt(250)?.hoverRun).toBe("first")
    expect(tooltipRun()).toBe("first")
  })
})

describe("StreamOrdinalFrame onTransitionEnd", () => {
  let restore: () => void
  beforeEach(() => { restore = setupCanvasMock() })
  afterEach(() => {
    vi.unstubAllGlobals()
    restore()
  })

  function renderAnimated() {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
    }))
    let clock = 0
    let pending: FrameRequestCallback[] = []
    const scheduler: FrameScheduler = {
      requestAnimationFrame(callback) {
        pending.push(callback)
        return pending.length
      },
      cancelAnimationFrame() {}
    }
    const events: TransitionEndEvent[] = []
    const props: StreamOrdinalFrameProps = {
      ...baseProps,
      animate: { duration: 100, easing: "linear" },
      onTransitionEnd: (event) => events.push(event),
      clock: () => clock,
      frameScheduler: scheduler
    }
    const view = render(<StreamOrdinalFrame {...props} data={bars([80, 60, 90])} />)
    const tick = (to: number) => {
      clock = to
      const batch = pending
      pending = []
      act(() => { for (const callback of batch) callback(to) })
    }
    const update = (values: number[]) => view.rerender(<StreamOrdinalFrame {...props} data={bars(values)} />)
    return { events, tick, update }
  }

  it("reports the intro and a data change as done when they land", () => {
    const { events, tick, update } = renderAnimated()
    tick(0)
    tick(50)
    expect(events).toEqual([])
    tick(100)
    expect(events).toEqual([{ reason: "done", intro: true }])

    update([20, 95, 40])
    tick(110)
    tick(160)
    expect(events).toHaveLength(1)
    tick(220)
    expect(events).toEqual([{ reason: "done", intro: true }, { reason: "done", intro: false }])
  })
})

describe("OrdinalPipelineStore scheduled intro", () => {
  const store = (schedule: IntroSchedule, clock: () => number) =>
    new OrdinalPipelineStore({
      chartType: "bar",
      windowSize: 500,
      windowMode: "sliding",
      extentPadding: 0,
      projection: "vertical",
      categoryAccessor: "category",
      valueAccessor: "value",
      oSort: false,
      transition: { duration: 1000, easing: "linear" },
      introAnimation: { kind: "auto", stagger: 0, delay: 0, schedule },
      clock
    })

  it("describes each bar to the schedule and runs until the last one lands", () => {
    let time = 0
    const schedule = vi.fn<IntroSchedule>((marks) => marks.map((_, i) => ({ delay: i * 200, duration: 100, easing: "linear" })))
    const ordinal = store(schedule, () => time)
    ordinal.ingest({ inserts: bars([80, 60, 90]), bounded: true })
    ordinal.computeScene({ width: 300, height: 100 })

    const [marks, context] = schedule.mock.calls[0]
    expect(context).toEqual({ duration: 1000, order: "x", width: 300, height: 100 })
    expect(marks.map(({ type, index }) => ({ type, index }))).toEqual([
      { type: "rect", index: 0 },
      { type: "rect", index: 1 },
      { type: "rect", index: 2 }
    ])
    expect(marks[0].u).toBe(0)
    expect(marks[1].u).toBeCloseTo(0.5)
    expect(marks[2].u).toBe(1)
    // Bars are described left to right, by their settled centers.
    expect(marks[0].x).toBeLessThan(marks[1].x)
    expect(marks[1].x).toBeLessThan(marks[2].x)
    // Delays of 0, 200 and 400ms and a 100ms move: the last bar lands at 500ms.
    expect(ordinal.activeTransition).toMatchObject({ duration: 500, staged: true, intro: true })

    const heights = () => ordinal.scene.map((node) => ("h" in node ? Math.round(node.h) : -1))
    time = 250
    ordinal.advanceTransition(250)
    // The first bar has landed, the second is halfway, the third has not started.
    const [first, second, third] = heights()
    expect(third).toBe(0)
    expect(second).toBeGreaterThan(0)
    time = 500
    expect(ordinal.advanceTransition(500)).toBe(false)
    const settled = heights()
    expect(first).toBe(settled[0])
    expect(second).toBeLessThan(settled[1])
    expect(settled[2]).toBeGreaterThan(0)
  })
})
