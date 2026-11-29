import "../../../test-utils/registerBuiltInXYPlugins"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { render } from "@testing-library/react"
import StreamXYFrame from "../StreamXYFrame"
import { setupCanvasMock, type CanvasContextMock } from "../../../test-utils/canvasMock"
import { preloadFillPatterns } from "./runtime"

// The engine imports no curve code: each XY paint path hands its resolver
// over. This pins the live canvas path; a frame that forgot the resolver
// would lay cells along straight segments and warn.
describe("StreamXYFrame patterns a curved area on canvas", () => {
  let restore: (() => void) | null = null
  let ctx: CanvasContextMock
  let pending: FrameRequestCallback[] = []

  const flushFrames = (max = 30): void => {
    for (let i = 0; i < max && pending.length > 0; i++) {
      const batch = pending
      pending = []
      for (const cb of batch) cb(performance.now())
    }
  }

  beforeEach(async () => {
    await preloadFillPatterns()
    restore = setupCanvasMock({ stubRaf: false })
    ctx = HTMLCanvasElement.prototype.getContext.call(
      document.createElement("canvas"),
      "2d"
    ) as unknown as CanvasContextMock
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
      pending.push(cb)
      return 0
    })
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {})
  })
  afterEach(() => {
    pending = []
    vi.restoreAllMocks()
    restore?.()
    restore = null
  })

  it("paints cells and never asks for a missing resolver", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const layout = () => ({
      nodes: [{
        type: "area" as const,
        topPath: [[0, 60], [60, 10], [120, 50], [180, 5]],
        bottomPath: [[0, 90], [60, 90], [120, 90], [180, 90]],
        curve: "monotoneX",
        style: { fill: "#3366ff", stroke: "#3366ff", fillPattern: "grid" },
        datum: [{ id: "a" }]
      }]
    })
    render(
      <StreamXYFrame chartType="custom" customLayout={layout as never} data={[{ id: "a" }]} size={[220, 120]} />
    )
    flushFrames()
    // Cells are filled through a pattern tile or drawn one by one.
    const painted =
      (ctx.createPattern as ReturnType<typeof vi.fn>).mock.calls.length +
      (ctx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length +
      (ctx.rect as ReturnType<typeof vi.fn>).mock.calls.length +
      (ctx.arc as ReturnType<typeof vi.fn>).mock.calls.length
    expect(painted).toBeGreaterThan(0)
    expect(warn.mock.calls.filter((call) => String(call[0]).includes("curve resolver"))).toEqual([])
  })
})
