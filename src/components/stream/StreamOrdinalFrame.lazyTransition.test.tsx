import React from "react"
import { renderToString } from "react-dom/server"
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setupCanvasMock, type CanvasContextMock } from "../../test-utils/canvasMock"
import { createFrameScheduler } from "./test-utils/frameScheduler"
import { ordinalTransitions } from "./ordinalTransitionEngine"
import { ordinalTransitionEngine } from "./ordinalTransitions"
import { OrdinalPipelineStore } from "./OrdinalPipelineStore"
import StreamOrdinalFrame from "./StreamOrdinalFrame"
import type { StreamOrdinalFrameHandle } from "./ordinalTypes"
import type { RectSceneNode } from "./types"

vi.mock("./ordinalTransitionEngine", () => {
  const get = vi.fn()
  return {
    getOrdinalTransitionEngine: get,
    ordinalTransitions: { get, load: vi.fn(), provide: vi.fn() }
  }
})

function captureComputations() {
  const stores: OrdinalPipelineStore[] = []
  const original = OrdinalPipelineStore.prototype.computeScene
  const compute = vi.spyOn(OrdinalPipelineStore.prototype, "computeScene").mockImplementation(function (this: OrdinalPipelineStore, layout) {
    stores.push(this)
    original.call(this, layout)
  })
  return { compute, stores }
}

const rects = (store: OrdinalPipelineStore) =>
  store.scene.filter((node): node is RectSceneNode => node.type === "rect")
const frameProps = {
  chartType: "bar" as const,
  oAccessor: "category",
  rAccessor: "value",
  size: [400, 300] as [number, number]
}

describe("StreamOrdinalFrame lazy transitions", () => {
  let restoreCanvas: () => void
  let resolveEngine: () => void
  beforeEach(() => {
    restoreCanvas = setupCanvasMock({ stubRaf: "noop" })
    vi.mocked(ordinalTransitions.get).mockReturnValue(null)
    vi.mocked(ordinalTransitions.load).mockImplementation(() => new Promise((resolve) => {
      resolveEngine = () => {
        vi.mocked(ordinalTransitions.get).mockReturnValue(ordinalTransitionEngine)
        resolve(ordinalTransitionEngine)
      }
    }))
  })
  afterEach(() => {
    cleanup()
    restoreCanvas()
    vi.restoreAllMocks()
    vi.mocked(ordinalTransitions.load).mockReset()
    vi.useRealTimers()
  })

  it("holds an animated intro until the engine arrives", async () => {
    const scheduler = createFrameScheduler()
    const { compute, stores } = captureComputations()
    render(<StreamOrdinalFrame {...frameProps} data={[{ category: "a", value: 2 }]} animate={{ duration: 100 }} frameScheduler={scheduler.scheduler} />)
    act(() => scheduler.flush(0))
    expect(compute).not.toHaveBeenCalled()
    await act(async () => resolveEngine())
    act(() => scheduler.flush(0))
    const store = stores[0]
    expect(rects(store).map((rect) => rect.h)).toEqual([0])
    expect(store.activeTransition).not.toBeNull()
  })

  it("never loads the engine for a chart that does not animate", () => {
    const scheduler = createFrameScheduler()
    const { stores } = captureComputations()
    render(<StreamOrdinalFrame {...frameProps} data={[{ category: "a", value: 2 }]} frameScheduler={scheduler.scheduler} />)
    act(() => scheduler.flush(0))
    expect(ordinalTransitions.load).not.toHaveBeenCalled()
    expect(rects(stores[0])[0].h).toBeGreaterThan(0)
  })

  it.each([false, true])("preserves the painted scene while an update waits for transitions (hydrated=%s)", async (hydrated) => {
    const scheduler = createFrameScheduler()
    let now = 0
    const { compute, stores } = captureComputations()
    const props = { ...frameProps, rExtent: [0, 10] as [number, number], frameScheduler: scheduler.scheduler, clock: () => now }
    const initial = <StreamOrdinalFrame {...props} data={[{ category: "a", value: 2 }]} transition={hydrated ? { duration: 100 } : undefined} />
    const container = document.createElement("div")
    document.body.appendChild(container)
    if (hydrated) container.innerHTML = renderToString(initial)
    const { rerender } = render(initial, { container, hydrate: hydrated })
    act(() => scheduler.flush(now))
    const store = stores.at(-1)!
    const previous = rects(store)[0]
    const startH = previous.h
    expect(startH).toBeGreaterThan(0)
    compute.mockClear()

    rerender(<StreamOrdinalFrame {...props} data={[{ category: "a", value: 8 }]} transition={{ duration: 100 }} />)
    now = 10
    act(() => scheduler.flush(now))
    expect(compute).not.toHaveBeenCalled()
    expect(rects(store)[0]).toBe(previous)

    await act(async () => resolveEngine())
    act(() => scheduler.flush(now))
    expect(store.activeTransition).not.toBeNull()
    const moving = rects(store)[0]
    expect(moving.h).toBe(startH)
    const targetH = moving._targetH!
    expect(targetH).toBeGreaterThan(startH)
    now = 60
    act(() => scheduler.flush(now))
    expect(moving.h).toBeGreaterThan(startH)
    expect(moving.h).toBeLessThan(targetH)
    now = 120
    act(() => scheduler.flush(now))
    expect(moving.h).toBe(targetH)
  })

  it("paints without animation after repeated chunk failure", async () => {
    vi.useFakeTimers()
    vi.mocked(ordinalTransitions.load).mockRejectedValue(new Error("offline"))
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const scheduler = createFrameScheduler()
    const { compute, stores } = captureComputations()
    render(<StreamOrdinalFrame {...frameProps} data={[{ category: "a", value: 2 }]} transition={{ duration: 100 }} frameScheduler={scheduler.scheduler} />)
    act(() => scheduler.flush(0))
    expect(compute).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    act(() => scheduler.flush(300))
    expect(rects(stores[0])[0].h).toBeGreaterThan(0)
    expect(error).toHaveBeenCalledWith(expect.stringContaining("ordinal transition engine"), expect.any(Error))
  })

  it("wipes the plot clip in for a reveal and replays it from the handle", async () => {
    vi.mocked(ordinalTransitions.get).mockReturnValue(ordinalTransitionEngine)
    const scheduler = createFrameScheduler()
    let now = 0
    const { stores } = captureComputations()
    const ref = React.createRef<StreamOrdinalFrameHandle>()
    render(
      <StreamOrdinalFrame
        {...frameProps} ref={ref} data={[{ category: "a", value: 2 }]} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        animate={{ duration: 100, easing: "linear", intro: "reveal" }} frameScheduler={scheduler.scheduler} clock={() => now}
      />
    )
    const ctx = document.createElement("canvas").getContext("2d") as unknown as CanvasContextMock
    const clipWidths = () => (ctx.rect as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[2] as number)
    act(() => scheduler.flush(now))
    const store = stores[0]
    expect(rects(store)[0].h).toBeGreaterThan(0)
    expect(clipWidths().at(-1)).toBe(0)
    now = 50
    act(() => scheduler.flush(now))
    expect(clipWidths().at(-1)).toBeCloseTo(200)
    now = 120
    act(() => scheduler.flush(now))
    expect(clipWidths().at(-1)).toBe(400)
    expect(store.activeTransition).toBeNull()

    act(() => ref.current!.replayIntro())
    act(() => scheduler.flush(now))
    expect(store.introReveal).toBe(0)
    expect(clipWidths().at(-1)).toBe(0)
  })
})
