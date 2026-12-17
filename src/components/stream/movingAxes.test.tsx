import "../../test-utils/registerBuiltInXYPlugins"
import "../../test-utils/provideXYTransitionEngine"
import "../../test-utils/provideOrdinalTransitionEngine"
import React from "react"
import { act, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setupCanvasMock } from "../../test-utils/canvasMock"
import StreamXYFrame from "./StreamXYFrame"
import StreamOrdinalFrame from "./StreamOrdinalFrame"

describe.each(["xy", "ordinal"])("%s animated axis", family => {
  let restore: () => void
  beforeEach(() => { restore = setupCanvasMock() })
  afterEach(() => {
    vi.unstubAllGlobals()
    restore()
  })

  function chart(reduce = false) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reduce && query.includes("reduce"), media: query,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}
    }))
    let now = 0
    let pending: FrameRequestCallback[] = []
    const frame = (ms: number) => {
      now = ms
      const callbacks = pending
      pending = []
      act(() => callbacks.forEach(callback => callback(now)))
    }
    const props = {
      size: [400, 200] as [number, number],
      margin: { left: 0, right: 0, top: 0, bottom: 0 },
      extentPadding: 0,
      accessibleTable: false,
      showAxes: true,
      showGrid: true,
      clock: () => now,
      frameScheduler: {
        requestAnimationFrame(callback: FrameRequestCallback) { return pending.push(callback) },
        cancelAnimationFrame() {}
      }
    }
    const scene = (max: number, animate = true, height = 200) => {
      const data = [0, 60, max].map((y, x) => ({ x, y, key: String(x) }))
      const ticks = [0, max / 2, max]
      const shared = { ...props, size: [400, height] as [number, number], data, animate: animate && { duration: 100, easing: "linear" as const } }
      return family === "xy" ? (
        <StreamXYFrame {...shared} chartType="scatter" pointIdAccessor="key"
          xAccessor="x" yAccessor="y" axes={[{ orient: "left", tickValues: ticks }]} />
      ) : (
        <StreamOrdinalFrame {...shared} chartType="bar" oAccessor="key" rAccessor="y" rTickValues={ticks} />
      )
    }
    const view = render(scene(100))
    frame(0)
    frame(100)
    const axis = (root = view.container) => root.querySelector(".semiotic-axis-left")!
    const tick = (label: string) => Array.from(axis().querySelectorAll("text"))
      .find(text => text.textContent === label)?.closest("g")
    const grid = () => Array.from(view.container.querySelectorAll(".stream-grid line, .ordinal-grid line"))
    const update = () => {
      view.rerender(scene(200))
      frame(110)
    }
    return { scene, frame, axis, grid, tick, update, view }
  }

  it("keeps labels and the grid behind the canvas on the same eased clock and settles exactly", () => {
    const { scene, frame, axis, grid, tick, update } = chart()
    const kept = tick("100")
    expect(kept?.getAttribute("transform")).toBe("translate(0,0)")
    update()
    frame(160)
    expect(tick("100")).toBe(kept)
    expect(kept?.getAttribute("transform")).toBe("translate(0,50)")
    expect(tick("200")?.getAttribute("opacity")).toBe("0.5")
    expect(tick("50")?.getAttribute("aria-hidden")).toBe("true")
    expect(grid().some(line => line.getAttribute("y1") === "50")).toBe(true)
    expect(grid().some(line => line.getAttribute("opacity") === "0.5")).toBe(true)
    frame(210)
    expect(tick("50")).toBeUndefined()
    expect(tick("100")?.getAttribute("transform")).toBe("translate(0,100)")
    const fresh = render(scene(200, false))
    frame(220)
    expect(axis().outerHTML).toBe(axis(fresh.container).outerHTML)
  })

  it("resumes a resize at the painted positions and opacities", () => {
    const { scene, frame, grid, tick, update, view } = chart()
    update()
    frame(160)
    expect(tick("100")?.getAttribute("transform")).toBe("translate(0,50)")
    view.rerender(scene(200, true, 300))
    frame(170)
    expect(tick("100")?.getAttribute("transform")).toBe("translate(0,50)")
    expect(tick("200")?.getAttribute("opacity")).toBe("0.5")
    expect(tick("50")?.getAttribute("opacity")).toBe("0.5")
    frame(220)
    expect(tick("100")?.getAttribute("transform")).toBe("translate(0,100)")
    expect(grid().some(line => line.getAttribute("y1") === "100")).toBe(true)
    expect(tick("200")?.getAttribute("opacity")).toBe("0.75")
    expect(tick("50")?.getAttribute("opacity")).toBe("0.25")
    frame(270)
    expect(tick("50")).toBeUndefined()
    expect(tick("100")?.getAttribute("transform")).toBe("translate(0,150)")
  })

  it("settles immediately under reduced motion", () => {
    const { tick, update } = chart(true)
    update()
    expect(tick("100")?.getAttribute("transform")).toBe("translate(0,100)")
    expect(tick("50")).toBeUndefined()
    expect(tick("200")?.hasAttribute("opacity")).toBe(false)
  })
})
