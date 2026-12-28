import * as React from "react"
import { renderToString } from "react-dom/server"
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest"
import { act, fireEvent, render, waitFor } from "@testing-library/react"
import StreamGeoFrame from "./StreamGeoFrame"
import { createMockCanvasContext, setupCanvasMock } from "../../test-utils/canvasMock"
import type { StreamGeoFrameHandle } from "./geoTypes"
import type { FrameScheduler } from "./useFrame"
import { DARK_THEME, ThemeProvider } from "../ThemeProvider"

// ResizeObserver is polyfilled globally in src/setupTests.ts.

describe("StreamGeoFrame", () => {
  // No-op rAF: the regression-test scope only needs to observe the
  // initial pipelineConfig that reaches the store, not subsequent
  // render passes. A synchronous-fire stub would recurse the
  // continuous render loop.
  let restoreCanvas: (() => void) | null = null

  beforeEach(() => {
    restoreCanvas = setupCanvasMock({ stubRaf: "noop" })
  })
  afterEach(() => {
    restoreCanvas?.()
    restoreCanvas = null
  })

  it("composes the ThemeProvider surface beneath geo canvas, tiles, and SSR output", () => {
    const chart = (
      <ThemeProvider theme="dark">
        <StreamGeoFrame
          projection="mercator"
          points={[]}
          tileURL="https://tiles.example/{z}/{x}/{y}.png"
          size={[240, 140]}
          accessibleTable={false}
        />
      </ThemeProvider>
    )
    const expectedFill = `var(--semiotic-bg, ${DARK_THEME.colors.background})`

    const { container } = render(chart)
    const surface = container.querySelector(
      ".stream-geo-frame .stream-frame-background__backdrop"
    )
    expect(surface).toHaveAttribute("fill", expectedFill)
    expect(surface).toHaveAttribute("width", "240")
    expect(surface).toHaveAttribute("height", "140")

    const html = renderToString(chart)
    expect(html).not.toContain("<canvas")
    expect(html).toContain('class="stream-frame-background__backdrop"')
    expect(html).toContain(`fill="${expectedFill}"`)
  })

  it("sizes the idle interaction canvas on mount without waiting for hover", () => {
    const { container } = render(
      <StreamGeoFrame
        projection="mercator"
        points={[{ lon: -122, lat: 37 }]}
        xAccessor="lon"
        yAccessor="lat"
        size={[150, 24]}
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        maxDevicePixelRatio={1}
        accessibleTable={false}
      />
    )

    const canvases = Array.from(
      container.querySelectorAll<HTMLCanvasElement>(".stream-geo-frame canvas")
    )
    expect(canvases).toHaveLength(2)
    for (const canvas of canvases) {
      expect(canvas.width).toBe(150)
      expect(canvas.height).toBe(24)
      expect(canvas.style.width).toBe("150px")
      expect(canvas.style.height).toBe("24px")
    }
  })

  // ── Regression: every declared *Style prop reaches pipelineConfig ──────
  //
  // Mirrors the guard on StreamXYFrame / StreamOrdinalFrame / StreamNetworkFrame:
  // spies on GeoPipelineStore.updateConfig, renders with sentinel values,
  // asserts each reaches the merged config. Catches future drops at the
  // Frame↔Store seam.
  describe("regression: all declared *Style props reach pipelineConfig", () => {
    it("forwards every *Style prop to the GeoPipelineStore config", async () => {
      const areaStyle = { fill: "__AREA_STYLE__" }
      const pointStyle = () => ({ fill: "__POINT_STYLE__", r: 5 })
      const lineStyle = { stroke: "__LINE_STYLE__", strokeWidth: 2 }

      const StoreModule = await import("./GeoPipelineStore")
      const updateSpy = vi.spyOn(StoreModule.GeoPipelineStore.prototype, "updateConfig")

      try {
        render(
          <StreamGeoFrame
            projection="equalEarth"
            areas={[]}
            areaStyle={areaStyle}
            pointStyle={pointStyle}
            lineStyle={lineStyle}
          />
        )

        const lastConfig = updateSpy.mock.calls[updateSpy.mock.calls.length - 1]?.[0]
        expect(lastConfig, "updateConfig should be invoked with the initial merged config").toBeDefined()

        expect(lastConfig.areaStyle).toBe(areaStyle)
        expect(lastConfig.pointStyle).toBe(pointStyle)
        expect(lastConfig.lineStyle).toBe(lineStyle)
      } finally {
        updateSpy.mockRestore()
      }
    })

    it("allows a non-portal tooltip layer to overflow the frame when requested", () => {
      const { container } = render(
        <StreamGeoFrame
          projection="equalEarth"
          points={[]}
          allowTooltipOverflow
        />
      )

      expect(
        (container.querySelector(".stream-geo-frame") as HTMLElement).style.overflow
      ).toBe("visible")
    })

    it("renders optional tile and zoom chrome when enabled", () => {
      const { container, getByRole, getByText } = render(
        <StreamGeoFrame
          projection="mercator"
          points={[]}
          tileURL="https://tiles.example/{z}/{x}/{y}.png"
          tileAttribution="Example tiles"
          zoomable
        />
      )

      expect(getByRole("button", { name: "Zoom in" })).toBeTruthy()
      expect(getByRole("button", { name: "Zoom out" })).toBeTruthy()
      expect(getByText("Example tiles")).toBeTruthy()
      expect(container.querySelectorAll("canvas").length).toBeGreaterThanOrEqual(3)
    })
  })
})

// Push-mode legend category emission. The outer suite stubs rAF as a
// no-op for cheap pipelineConfig assertions; the emission test needs the
// actual render loop to fire so it lives in a sibling describe with the
// jsdom default rAF. Mirrors the equivalent test on `StreamXYFrame` /
// `StreamOrdinalFrame` so a regression in any frame's wiring is caught
// at the frame level, not just through HOC scenarios.
describe("StreamGeoFrame — legend category emission", () => {
  let getContextSpy: ReturnType<typeof vi.spyOn> | null = null

  beforeEach(() => {
    const ctx = createMockCanvasContext()
    getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    const path2DGlobal = globalThis as typeof globalThis & { Path2D?: typeof Path2D }
    if (!path2DGlobal.Path2D) {
      path2DGlobal.Path2D = class {
        constructor(_path?: string | Path2D) {}
      } as typeof Path2D
    }
  })
  afterEach(() => {
    getContextSpy?.mockRestore()
  })

  it("reports streaming route categories independently of the airport points", async () => {
    const ref = React.createRef<StreamGeoFrameHandle>()
    const onCategoriesChange = vi.fn()
    render(<StreamGeoFrame ref={ref} size={[320, 200]} projection="mercator"
      points={[{ id: "JFK", lon: 0, lat: 0 }]} xAccessor="lon" yAccessor="lat"
      legendCategorySource="lines" legendCategoryAccessor="source" onCategoriesChange={onCategoriesChange} />)
    const coordinates = [{ lon: 0, lat: 0 }, { lon: 10, lat: 10 }]
    act(() => ref.current!.pushManyLines([{ source: "A", coordinates }, { source: "B", coordinates }]))
    await waitFor(() => expect(onCategoriesChange).toHaveBeenLastCalledWith(["A", "B"]))
  })

  it("paints the newly projected points after zoom even without particle animation", async () => {
    const arc = vi.fn<CanvasRenderingContext2D["arc"]>()
    const ctx = { ...createMockCanvasContext(), arc }
    getContextSpy!.mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    const { getByRole } = render(<StreamGeoFrame projection="mercator" size={[320, 200]}
      points={[{ lon: -20, lat: -20 }, { lon: 20, lat: 20 }]} xAccessor="lon" yAccessor="lat" zoomable />)
    await waitFor(() => expect(ctx.arc).toHaveBeenCalled())
    const x = arc.mock.calls.at(-1)![0]
    arc.mockClear()
    fireEvent.click(getByRole("button", { name: "Zoom in" }))
    await waitFor(() => expect(ctx.arc).toHaveBeenCalled())
    expect(arc.mock.calls.at(-1)![0]).not.toEqual(x)
  })

  it("emits legend category domain changes after push, remove, and clear", async () => {
    const ref = React.createRef<StreamGeoFrameHandle>()
    const onCategoriesChange = vi.fn()
    render(
      <StreamGeoFrame
        ref={ref}
        size={[300, 200]}
        projection="equalEarth"
        xAccessor="lon"
        yAccessor="lat"
        pointIdAccessor="id"
        legendCategoryAccessor="cat"
        onCategoriesChange={onCategoriesChange}
      />
    )

    act(() => {
      ref.current!.pushMany([
        { id: "a", lon: 0, lat: 0, cat: "A" },
        { id: "b", lon: 10, lat: 10, cat: "B" },
      ])
    })
    await waitFor(() => {
      expect(onCategoriesChange).toHaveBeenLastCalledWith(["A", "B"])
    })

    act(() => {
      ref.current!.removePoint("b")
    })
    await waitFor(() => {
      expect(onCategoriesChange).toHaveBeenLastCalledWith(["A"])
    })

    act(() => {
      ref.current!.clear()
    })
    await waitFor(() => {
      expect(onCategoriesChange).toHaveBeenLastCalledWith([])
    })
  })

  it("clears stale keyboard focus when the projected scene shrinks", async () => {
    const ref = React.createRef<StreamGeoFrameHandle>()
    const onObservation = vi.fn()
    const initialPoints = [
      { id: "a", lon: -120, lat: 35 },
      { id: "b", lon: -70, lat: 42 },
    ]
    const { container } = render(
      <StreamGeoFrame
        ref={ref}
        projection="mercator"
        points={initialPoints}
        xAccessor="lon"
        yAccessor="lat"
        pointIdAccessor="id"
        onObservation={onObservation}
      />
    )
    const frame = container.querySelector<HTMLElement>(".stream-geo-frame")!
    fireEvent.keyDown(frame, { key: "ArrowRight" })
    fireEvent.keyDown(frame, { key: "ArrowRight" })

    await act(async () => {
      ref.current!.removePoint("b")
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    })
    onObservation.mockClear()
    fireEvent.keyDown(frame, { key: " " })
    expect(onObservation).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "activate" }),
    )
  })

  it("coalesces scale-aware SVG graphics across imperative zoom and rotation", () => {
    let queuedFrame: FrameRequestCallback | null = null
    const frameScheduler: FrameScheduler = {
      requestAnimationFrame: vi.fn((callback) => {
        queuedFrame = callback
        return 1
      }),
      cancelAnimationFrame: vi.fn(() => {
        queuedFrame = null
      })
    }
    const flushFrame = () => {
      const callback = queuedFrame
      queuedFrame = null
      callback?.(performance.now())
    }
    const backgroundGraphics = vi.fn(({ scales }) => (
      <text data-testid="geo-background-scale">
        {scales?.projection.scale().toFixed(2) ?? "pending"}
      </text>
    ))
    const foregroundGraphics = vi.fn(({ scales }) => (
      <text data-testid="geo-foreground-rotation">
        {scales?.projection.rotate?.()[0].toFixed(2) ?? "pending"}
      </text>
    ))
    const { container, getByTestId } = render(
      <StreamGeoFrame
        projection="orthographic"
        areas={[]}
        size={[300, 200]}
        zoomable
        accessibleTable={false}
        frameScheduler={frameScheduler}
        backgroundGraphics={backgroundGraphics}
        foregroundGraphics={foregroundGraphics}
      />
    )

    act(flushFrame)
    const initialScale = getByTestId("geo-background-scale").textContent
    const backgroundCalls = backgroundGraphics.mock.calls.length
    const foregroundCalls = foregroundGraphics.mock.calls.length
    const frame = container.querySelector<HTMLElement>(".stream-geo-frame")!

    act(() => {
      for (let index = 0; index < 6; index++) {
        fireEvent.wheel(frame, { deltaY: -1 })
      }
      flushFrame()
    })
    expect(getByTestId("geo-background-scale").textContent).not.toBe(initialScale)
    expect(backgroundGraphics).toHaveBeenCalledTimes(backgroundCalls + 1)
    expect(foregroundGraphics).toHaveBeenCalledTimes(foregroundCalls + 1)

    const zoomedBackgroundCalls = backgroundGraphics.mock.calls.length
    const zoomedForegroundCalls = foregroundGraphics.mock.calls.length
    Object.assign(frame, {
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn()
    })
    act(() => {
      fireEvent.pointerDown(frame, { button: 0, clientX: 100, clientY: 80, pointerId: 1 })
      fireEvent.pointerMove(frame, { clientX: 140, clientY: 80, pointerId: 1 })
      fireEvent.pointerUp(frame, { clientX: 140, clientY: 80, pointerId: 1 })
      flushFrame()
    })
    expect(getByTestId("geo-foreground-rotation")).toHaveTextContent("16.00")
    expect(backgroundGraphics).toHaveBeenCalledTimes(zoomedBackgroundCalls + 1)
    expect(foregroundGraphics).toHaveBeenCalledTimes(zoomedForegroundCalls + 1)
  })

  // ── Push API + clear→reload lifecycle ────────────────────────────────
  // Exercises the frame's imperative handle and the push→ingest→clear→reload
  // path — the frame-level boundary for the store's clear() reset.
  describe("push API + clear→reload lifecycle", () => {
    it("push/clear/getData round-trips through the store and reloads fresh", async () => {
      const ref = React.createRef<StreamGeoFrameHandle>()
      render(
        <StreamGeoFrame
          ref={ref}
          projection="mercator"
          xAccessor="lon"
          yAccessor="lat"
          pointIdAccessor="id"
        />
      )
      await act(async () => { ref.current!.push({ id: "a", lon: -100, lat: 40 }) })
      await act(async () => { ref.current!.push({ id: "b", lon: -80, lat: 35 }) })
      expect(ref.current!.getData().length).toBe(2)

      await act(async () => { ref.current!.clear() })
      expect(ref.current!.getData().length).toBe(0)

      await act(async () => { ref.current!.push({ id: "c", lon: -120, lat: 45 }) })
      expect(ref.current!.getData().length).toBe(1)
    })
  })
})
