import React from "react"
import { act, fireEvent, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TemporalHistogram } from "./RealtimeHistogram"
import { resolveRealtimeHover } from "./realtimeChartRuntime"
import { createMockCanvasContext, type CanvasContextMock } from "../../../test-utils/canvasMock"

describe("resolveRealtimeHover", () => {
  it("lets the chart mode decide whether hover is on", () => {
    expect(resolveRealtimeHover(true, undefined)).toBe(true)
    expect(resolveRealtimeHover(true, true)).toBe(true)
    expect(resolveRealtimeHover(false, { crosshair: false })).toBe(false)
  })

  it("keeps the caller's hover config when hover is on", () => {
    const config = { crosshair: false, pointColor: "#111" }
    expect(resolveRealtimeHover(true, config)).toBe(config)
  })
})

describe("TemporalHistogram enableHover config", () => {
  let ctx: CanvasContextMock
  let original: HTMLCanvasElement["getContext"]
  beforeEach(() => {
    ctx = createMockCanvasContext()
    original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as unknown as HTMLCanvasElement["getContext"]
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback) => {
      callback(performance.now())
      return 0
    })
  })
  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = original
    vi.restoreAllMocks()
  })

  const data = Array.from({ length: 30 }, (_unused, i) => ({ time: i, value: 2 }))
  /** Hover the first bar, and report whether a dashed crosshair was drawn. */
  async function crosshairDrawn(enableHover: React.ComponentProps<typeof TemporalHistogram>["enableHover"]) {
    const view = render(
      <TemporalHistogram
        data={data}
        binSize={10}
        timeExtent={[0, 30]}
        valueExtent={[0, 30]}
        width={300}
        height={100}
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        showAxes={false}
        enableHover={enableHover}
      />
    )
    await act(async () => { await Promise.resolve() })
    ;(ctx.setLineDash as ReturnType<typeof vi.fn>).mockClear()
    fireEvent.mouseMove(view.container.querySelector(".stream-xy-frame > div[role='img']")!, { clientX: 50, clientY: 90 })
    await act(async () => { await Promise.resolve() })
    const hovered = view.container.querySelector(".stream-frame-tooltip") !== null
    const dashed = (ctx.setLineDash as ReturnType<typeof vi.fn>).mock.calls.some((call) => (call[0] as number[]).length > 0)
    view.unmount()
    return { hovered, dashed }
  }

  it("draws the crosshair by default", async () => {
    expect(await crosshairDrawn(true)).toEqual({ hovered: true, dashed: true })
  })

  it("leaves the crosshair out when the config says so, and still hovers", async () => {
    expect(await crosshairDrawn({ crosshair: false })).toEqual({ hovered: true, dashed: false })
  })
})
