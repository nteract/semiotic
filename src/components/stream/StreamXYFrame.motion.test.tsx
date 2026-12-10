import "../../test-utils/registerBuiltInXYPlugins"
import "../../test-utils/provideXYTransitionEngine"
import React from "react"
import { act, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import StreamXYFrame from "./StreamXYFrame"
import type { FrameScheduler } from "./useFrame"
import type { TransitionEndEvent } from "./transitionEnd"
import { HOVER_RUN_GRACE_MS } from "./hoverRun"
import { setupCanvasMock, type CanvasContextMock } from "../../test-utils/canvasMock"
import type { HoverData, StreamXYFrameHandle, StreamXYFrameProps } from "./types"

const series = (name: string, slope: number) =>
  Array.from({ length: 11 }, (_, x) => ({ series: name, x, y: x * slope }))

// 200px over an xExtent of [0, 20]: 10px per x unit, zero margins.
const baseProps: StreamXYFrameProps = {
  chartType: "line",
  data: [...series("A", 1), ...series("B", 2)],
  xAccessor: "x",
  yAccessor: "y",
  groupAccessor: "series",
  xExtent: [0, 20],
  yExtent: [0, 30],
  size: [200, 100],
  margin: { top: 0, right: 0, bottom: 0, left: 0 },
  showAxes: false,
  enableHover: true,
  tooltipMode: "multi"
}

async function renderFrame(props: Partial<StreamXYFrameProps> = {}) {
  const onHover = vi.fn()
  const view = render(<StreamXYFrame {...baseProps} {...props} customHoverBehavior={onHover} />)
  await act(async () => { await Promise.resolve() })
  const target = view.container.querySelector<HTMLElement>(".stream-xy-frame > div[role='img']")!
  const lastHover = () => onHover.mock.calls.at(-1)?.[0] as HoverData | null | undefined
  const hoverAt = (clientX: number, clientY = 50) => {
    fireEvent.mouseMove(target, { clientX, clientY })
    return lastHover()
  }
  const leave = () => fireEvent.mouseLeave(target)
  return { ...view, target, hoverAt, leave }
}

describe("StreamXYFrame hover runs", () => {
  let restore: () => void
  beforeEach(() => { restore = setupCanvasMock() })
  afterEach(() => restore())

  it("tags the hover that starts a run, on the callback and on the tooltip", async () => {
    let clock = 1000
    const { container, hoverAt, leave } = await renderFrame({ clock: () => clock })
    const tooltipRun = () =>
      container.querySelector(".stream-frame-tooltip")?.getAttribute("data-semiotic-hover-run")

    expect(hoverAt(50)?.hoverRun).toBe("first")
    expect(tooltipRun()).toBe("first")
    // Still on the sample it snapped to.
    expect(hoverAt(52)?.hoverRun).toBe("first")
    expect(hoverAt(70)?.hoverRun).toBe("continuing")
    expect(tooltipRun()).toBe("continuing")

    // A brief gap continues the run; a long one starts another.
    leave()
    clock += HOVER_RUN_GRACE_MS - 1
    expect(hoverAt(30)?.hoverRun).toBe("continuing")
    leave()
    clock += HOVER_RUN_GRACE_MS + 1
    expect(hoverAt(30)?.hoverRun).toBe("first")
    expect(tooltipRun()).toBe("first")
  })
})

describe("StreamXYFrame SVG hover cursor", () => {
  let restore: () => void
  let context: CanvasContextMock
  beforeEach(() => {
    restore = setupCanvasMock()
    context = HTMLCanvasElement.prototype.getContext.call(
      document.createElement("canvas"), "2d"
    ) as unknown as CanvasContextMock
  })
  afterEach(() => restore())

  const arcs = () => (context.arc as ReturnType<typeof vi.fn>).mock.calls.length
  /** The cursor layer, once its on-demand code has loaded. */
  const cursorOf = (container: HTMLElement) =>
    waitFor(() => {
      const cursor = container.querySelector<SVGSVGElement>("svg[data-semiotic-hover-cursor]")
      if (!cursor) throw new Error("no SVG cursor yet")
      return cursor
    })

  it("paints the crosshair on canvas by default and renders no SVG cursor", async () => {
    const { container, hoverAt } = await renderFrame()
    const before = arcs()
    hoverAt(50)
    expect(arcs()).toBeGreaterThan(before)
    expect(container.querySelector("[data-semiotic-hover-cursor]")).toBeNull()
  })

  it("renders the line and one pip per series in SVG, and leaves the canvas alone", async () => {
    const { container, hoverAt, leave } = await renderFrame({
      hoverAnnotation: { crosshair: { render: "svg" } }
    })
    const before = arcs()
    hoverAt(50)
    expect(arcs()).toBe(before)

    const cursor = await cursorOf(container)
    expect(cursor.getAttribute("data-semiotic-hover-run")).toBe("first")
    expect(cursor.getAttribute("aria-hidden")).toBe("true")
    const lines = cursor.querySelectorAll("[data-semiotic-cursor-line]")
    // A multi-series cursor is one vertical line.
    expect([...lines].map((line) => line.getAttribute("data-semiotic-cursor-line"))).toEqual(["x"])
    expect((lines[0] as SVGElement).style.transform).toBe("translate(50px, 0px)")
    const pips = [...cursor.querySelectorAll<SVGElement>("[data-semiotic-cursor-pip]")]
    expect(pips.map((pip) => pip.getAttribute("data-semiotic-cursor-pip"))).toEqual(["A", "B"])
    // y = 5 and y = 10 on a 100px plot over [0, 30].
    expect(pips.map((pip) => pip.style.transform)).toEqual([
      expect.stringMatching(/^translate\(50px, 83\.3\d*px\)$/),
      expect.stringMatching(/^translate\(50px, 66\.6\d*px\)$/)
    ])

    // The same elements move with the hover, so a CSS transition can ease them.
    hoverAt(70)
    expect(container.querySelector("svg[data-semiotic-hover-cursor]")).toBe(cursor)
    expect(cursor.querySelector<SVGElement>("[data-semiotic-cursor-pip='A']")).toBe(pips[0])
    expect(pips[0].style.transform).toMatch(/^translate\(70px, 76\.6\d*px\)$/)
    expect(cursor.getAttribute("data-semiotic-hover-run")).toBe("continuing")

    leave()
    expect(container.querySelector("[data-semiotic-hover-cursor]")).toBeNull()
  })

  it("draws both lines and one pip for a hover on a single mark", async () => {
    const { container, hoverAt } = await renderFrame({
      tooltipMode: undefined,
      hoverAnnotation: { crosshair: { render: "svg", stroke: "#123456" }, pointColor: "#abcdef" }
    })
    hoverAt(50, 83)
    const cursor = await cursorOf(container)
    const lines = [...cursor.querySelectorAll("[data-semiotic-cursor-line]")]
    expect(lines.map((line) => line.getAttribute("data-semiotic-cursor-line"))).toEqual(["x", "y"])
    expect(lines[0].getAttribute("stroke")).toBe("#123456")
    const pips = cursor.querySelectorAll("[data-semiotic-cursor-pip]")
    expect(pips).toHaveLength(1)
    expect(pips[0].getAttribute("data-semiotic-cursor-pip")).toBe("point")
    expect(pips[0].getAttribute("fill")).toBe("#abcdef")
  })

  it("hands the cursor to a render function", async () => {
    const renderCursor = vi.fn((cursor: { x: number; pips: { key: string }[] }) => (
      <text data-testid="custom-cursor" x={cursor.x}>{cursor.pips.map((pip) => pip.key).join(",")}</text>
    ))
    const { container, hoverAt } = await renderFrame({
      hoverAnnotation: { crosshair: { render: renderCursor } }
    })
    hoverAt(50)
    const custom = (await cursorOf(container)).querySelector("[data-testid='custom-cursor']")!
    expect(custom.textContent).toBe("A,B")
    expect(custom.getAttribute("x")).toBe("50")
    expect(container.querySelector("[data-semiotic-cursor-line]")).toBeNull()
    expect(renderCursor.mock.calls.at(-1)?.[0]).toMatchObject({ width: 200, height: 100, hoverRun: "first" })
  })
})

describe("StreamXYFrame onTransitionEnd", () => {
  let restore: () => void
  beforeEach(() => { restore = setupCanvasMock({ stubRaf: false }) })
  afterEach(() => {
    vi.unstubAllGlobals()
    restore()
  })

  function manualScheduler() {
    let pending: FrameRequestCallback[] = []
    const scheduler: FrameScheduler = {
      requestAnimationFrame(callback) {
        pending.push(callback)
        return pending.length
      },
      cancelAnimationFrame() {}
    }
    /** Run one frame: every callback queued so far. */
    const frame = (time: number) => {
      const batch = pending
      pending = []
      act(() => { for (const callback of batch) callback(time) })
    }
    return { scheduler, frame }
  }

  const points = (ys: number[]) => ys.map((y, x) => ({ x, y }))

  function renderAnimated(reduceMotion = false, duration = 100) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reduceMotion && query.includes("reduce"),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
    }))
    let clock = 0
    const events: TransitionEndEvent[] = []
    const frames = manualScheduler()
    const props: StreamXYFrameProps = {
      chartType: "scatter",
      xAccessor: "x",
      yAccessor: "y",
      pointIdAccessor: "x",
      size: [200, 100],
      accessibleTable: false,
      animate: { duration, easing: "linear" },
      onTransitionEnd: (event) => events.push(event),
      clock: () => clock,
      frameScheduler: frames.scheduler
    }
    const handle = React.createRef<StreamXYFrameHandle>()
    const view = render(<StreamXYFrame ref={handle} {...props} data={points([1, 2, 3])} />)
    const tick = (to: number) => {
      clock = to
      frames.frame(to)
    }
    const update = (ys: number[]) => view.rerender(<StreamXYFrame ref={handle} {...props} data={points(ys)} />)
    return { events, tick, update, handle }
  }

  it("reports the intro and a data change as done when they land", () => {
    const { events, tick, update } = renderAnimated()
    tick(0)
    tick(50)
    expect(events).toEqual([])
    tick(100)
    expect(events).toEqual([{ reason: "done", intro: true }])

    update([3, 1, 2])
    tick(110)
    tick(160)
    expect(events).toHaveLength(1)
    tick(220)
    expect(events).toEqual([{ reason: "done", intro: true }, { reason: "done", intro: false }])
  })

  it("holds new data until the running transition lands, so both are done", () => {
    const { events, tick, update } = renderAnimated()
    tick(0)
    tick(40)
    // New data arrives 40ms into the 100ms intro and waits for it.
    update([3, 1, 2])
    tick(50)
    tick(60)
    expect(events).toEqual([])
    tick(100)
    expect(events).toEqual([{ reason: "done", intro: true }])
    tick(110)
    tick(300)
    expect(events).toEqual([{ reason: "done", intro: true }, { reason: "done", intro: false }])
  })

  it("reports an intro that a replay cuts short as interrupted", () => {
    const { events, tick, handle } = renderAnimated()
    tick(0)
    tick(40)
    act(() => handle.current?.replayIntro())
    tick(50)
    expect(events).toEqual([{ reason: "interrupted", intro: true }])
    tick(60)
    tick(200)
    expect(events).toEqual([{ reason: "interrupted", intro: true }, { reason: "done", intro: true }])
  })

  it("reports a transition as done at once under reduced motion", () => {
    const { events, tick, update } = renderAnimated(true, 3_600_000)
    tick(0)
    tick(1)
    update([3, 1, 2])
    tick(2)
    tick(3)
    expect(events.every((event) => event.reason === "done")).toBe(true)
    expect(events.some((event) => !event.intro)).toBe(true)
  })
})
