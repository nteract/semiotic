import type { CapturedGeoFrameProps } from "../../../test-utils/capturedFrameProps"
import type { StreamGeoFrameHandle } from "../../stream/geoTypes"
import { vi } from "vitest"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { render, waitFor } from "@testing-library/react"
import { DistanceCartogram } from "./DistanceCartogram"
import { TooltipProvider } from "../../store/TooltipStore"
import type { Datum } from "../shared/datumTypes"

// Mock StreamGeoFrame to capture props and expose ref handle
let lastGeoFrameProps = {} as CapturedGeoFrameProps
const mockGetCartogramLayout = vi.fn<() => ReturnType<StreamGeoFrameHandle["getCartogramLayout"]>>(() => ({
  cx: 300, cy: 200, maxCost: 22, availableRadius: 150, layout: "radial",
}))

vi.mock("../../stream/StreamGeoFrame", () => {
  return {
    __esModule: true,
    default: React.forwardRef<Partial<StreamGeoFrameHandle>, CapturedGeoFrameProps>((props, ref) => {
      lastGeoFrameProps = props
      React.useImperativeHandle(ref, () => ({
        push: vi.fn(),
        pushMany: vi.fn(),
        clear: vi.fn(),
        getProjection: () => null,
        getGeoPath: () => null,
        getCartogramLayout: mockGetCartogramLayout,
        getZoom: () => 1,
        resetZoom: vi.fn(),
      }))
      return <div className="stream-geo-frame"><svg /></div>
    })
  }
})

const samplePoints = [
  { id: "London", lon: -0.1, lat: 51.5, flightHours: 0 },
  { id: "Paris", lon: 2.35, lat: 48.86, flightHours: 1.2 },
  { id: "New York", lon: -74.0, lat: 40.71, flightHours: 7.5 },
  { id: "Tokyo", lon: 139.69, lat: 35.69, flightHours: 11.5 },
]

const sampleLines = [
  { source: "London", target: "Paris" },
  { source: "London", target: "New York" },
]

const Wrapper = ({ children }: { children: React.ReactNode }) => (
  <TooltipProvider>{children}</TooltipProvider>
)

describe("DistanceCartogram", () => {
  beforeEach(() => {
    lastGeoFrameProps = {} as CapturedGeoFrameProps
    mockGetCartogramLayout.mockReset()
  })

  // ── Basic rendering ───────────────────────────────────────────────────

  describe("basic rendering", () => {
    it("renders without error", () => {
      const { container } = render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      expect(container.querySelector(".stream-geo-frame")).toBeTruthy()
    })

    it("handles empty points", () => {
      const { container } = render(
        <Wrapper>
          <DistanceCartogram points={[]} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      expect(container.querySelector(".stream-geo-frame")).toBeFalsy()
    })

    it("renders loading state", () => {
      const { container } = render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" loading={true} />
        </Wrapper>
      )
      expect(container.querySelector(".semiotic-loading-bar")).toBeTruthy()
    })

    it("survives the loading→data transition without a hooks-count error", () => {
      // Regression guard for the misplaced `setup.earlyReturn` return: mounting
      // empty (loading skeleton) then streaming points in must not change the
      // hook count between renders, or React throws "Rendered more hooks than
      // during the previous render". DistanceCartogram has several trailing
      // hooks (useState/useEffect/ring + overlay useMemos) after the guard's
      // old position.
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      try {
        const { rerender } = render(
          <Wrapper>
            <DistanceCartogram center="London" costAccessor="flightHours" loading />
          </Wrapper>
        )
        expect(() =>
          rerender(
            <Wrapper>
              <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
            </Wrapper>
          )
        ).not.toThrow()
        expect(lastGeoFrameProps.points).toEqual(samplePoints)
        expect(lastGeoFrameProps.projectionTransform).toEqual(
          expect.objectContaining({
            center: "London",
            centerAccessor: "id",
            costAccessor: "flightHours",
            lineMode: "straight",
            strength: 1,
            layout: "radial",
          })
        )
        const hookErr = errSpy.mock.calls.some((c) =>
          String(c[0]).includes("Rendered more hooks") ||
          String(c[0]).includes("change in the order of Hooks")
        )
        expect(hookErr).toBe(false)
      } finally {
        errSpy.mockRestore()
      }
    })
  })

  // ── Prop forwarding ───────────────────────────────────────────────────

  describe("prop forwarding", () => {
    it("forwards projection", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" projection="mercator" />
        </Wrapper>
      )
      expect(lastGeoFrameProps.projection).toBe("mercator")
    })

    it("forwards size", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" width={800} height={500} />
        </Wrapper>
      )
      expect(lastGeoFrameProps.size).toEqual([800, 500])
    })

    it("uses compact margins and strip layout in sparkline mode", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" mode="sparkline" width={118} height={36} />
        </Wrapper>
      )
      expect(lastGeoFrameProps.margin).toEqual({ top: 2, bottom: 2, left: 0, right: 0 })
      expect(lastGeoFrameProps.enableHover).toBe(false)
      // Non-center marks use the sparkline radius; center is slightly larger.
      expect(lastGeoFrameProps.pointStyle(samplePoints[1]).r).toBe(1.5)
      expect(lastGeoFrameProps.pointStyle(samplePoints[0]).r).toBeCloseTo(1.5 * 1.35, 5)
      expect(lastGeoFrameProps.projectionTransform.layout).toBe("strip")
    })

    it("forwards projectionTransform with cartogram config", () => {
      render(
        <Wrapper>
          <DistanceCartogram
            points={samplePoints}
            center="London"
            costAccessor="flightHours"
            strength={0.5}
            lineMode="fractional"
          />
        </Wrapper>
      )
      expect(lastGeoFrameProps.projectionTransform).toEqual({
        center: "London",
        centerAccessor: "id",
        costAccessor: "flightHours",
        strength: 0.5,
        lineMode: "fractional",
        layout: "radial",
      })
    })

    it("defaults strength to 1", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      expect(lastGeoFrameProps.projectionTransform.strength).toBe(1)
    })

    it("defaults lineMode to straight", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      expect(lastGeoFrameProps.projectionTransform.lineMode).toBe("straight")
    })
  })

  // ── Line data resolution ──────────────────────────────────────────────

  describe("line data", () => {
    it("resolves line coordinates from node lookup", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" lines={sampleLines} />
        </Wrapper>
      )
      expect(lastGeoFrameProps.lines).toHaveLength(2)
      for (const line of lastGeoFrameProps.lines) {
        expect(line.coordinates).toHaveLength(2)
      }
    })

    it("filters out lines with missing nodes", () => {
      const badLines = [...sampleLines, { source: "London", target: "MISSING" }]
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" lines={badLines} />
        </Wrapper>
      )
      expect(lastGeoFrameProps.lines).toHaveLength(2)
    })
  })

  // ── Point styling and color ───────────────────────────────────────────

  describe("point styling", () => {
    it("produces a pointStyle function", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      expect(typeof lastGeoFrameProps.pointStyle).toBe("function")
    })

    it("uses default color when no colorBy", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      const style = lastGeoFrameProps.pointStyle(samplePoints[0])
      expect(style.fill).toBe("#007bff")
    })

    it("applies pointRadius", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" pointRadius={10} />
        </Wrapper>
      )
      // Non-center marks use the raw radius; center is slightly enlarged.
      const style = lastGeoFrameProps.pointStyle(samplePoints[1])
      expect(style.r).toBe(10)
      expect(lastGeoFrameProps.pointStyle(samplePoints[0]).r).toBeCloseTo(13.5, 5)
    })

    it("uses colorBy string field for point colors", () => {
      const coloredPoints = samplePoints.map(p => ({ ...p, region: p.id === "London" ? "Europe" : "Other" }))
      render(
        <Wrapper>
          <DistanceCartogram points={coloredPoints} center="London" costAccessor="flightHours" colorBy="region" />
        </Wrapper>
      )
      const styleEurope = lastGeoFrameProps.pointStyle(coloredPoints[0])
      const styleOther = lastGeoFrameProps.pointStyle(coloredPoints[2])
      expect(typeof styleEurope.fill).toBe("string")
      expect(typeof styleOther.fill).toBe("string")
    })

    it("uses colorBy function for point colors", () => {
      const colorByFn = (d: Datum) => d.flightHours <= 5 ? "Short" : "Long"
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" colorBy={colorByFn} />
        </Wrapper>
      )
      const styleParis = lastGeoFrameProps.pointStyle(samplePoints[1]) // 1.2 hrs → Short
      const styleNY = lastGeoFrameProps.pointStyle(samplePoints[2])   // 7.5 hrs → Long
      expect(typeof styleParis.fill).toBe("string")
      expect(typeof styleNY.fill).toBe("string")
      // Colors should differ between categories
      expect(styleParis.fill).not.toBe(styleNY.fill)
    })
  })

  // ── Foreground overlay (rings + north) ────────────────────────────────

  describe("foreground overlay", () => {
    it("passes foregroundGraphics to StreamGeoFrame", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      // foregroundGraphics is set (may be null initially until cartogram layout is read)
      // The prop should exist on the forwarded props
      expect("foregroundGraphics" in lastGeoFrameProps).toBeTruthy()
    })

    it("showRings defaults to true", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      // Component should render without error with default showRings=true
      expect(lastGeoFrameProps).toBeTruthy()
    })

    it("keeps concentric rings but suppresses labels in context mode", async () => {
      render(
        <Wrapper>
          <DistanceCartogram
            points={samplePoints}
            center="London"
            costAccessor="flightHours"
            costLabel="hrs"
            mode="context"
            showNorth={false}
          />
        </Wrapper>
      )
      await waitFor(() => expect(lastGeoFrameProps.foregroundGraphics).toBeTruthy())
      const markup = renderToStaticMarkup(
        <svg>{lastGeoFrameProps.foregroundGraphics}</svg>
      )
      expect(markup).toContain("<circle")
      expect(markup).not.toContain("hrs")
    })

    it("sparkline uses strip baseline ticks instead of concentric rings", async () => {
      mockGetCartogramLayout.mockReturnValue({
        cx: 4,
        cy: 12,
        maxCost: 22,
        availableRadius: 110,
        layout: "strip",
      })
      render(
        <Wrapper>
          <DistanceCartogram
            points={samplePoints}
            center="London"
            costAccessor="flightHours"
            costLabel="hrs"
            mode="sparkline"
            width={120}
            height={28}
          />
        </Wrapper>
      )
      await waitFor(() => expect(lastGeoFrameProps.foregroundGraphics).toBeTruthy())
      const markup = renderToStaticMarkup(
        <svg>{lastGeoFrameProps.foregroundGraphics}</svg>
      )
      // Langren baseline + ticks are lines, not ring circles.
      expect(markup).toContain("<line")
      expect(markup).not.toContain("hrs")
      // No north-compass chrome in strip mode.
      expect(markup).not.toMatch(/>N</)
    })

    it("uses round intervals and spaces the labels while keeping dense custom rings", async () => {
      const chart = (showRings: boolean | number[]) => <Wrapper><DistanceCartogram
        points={samplePoints} center="London" costAccessor="flightHours" costLabel="hrs"
        showRings={showRings} showNorth={false} /></Wrapper>
      const { rerender } = render(chart(true))
      await waitFor(() => expect(lastGeoFrameProps.foregroundGraphics).toBeTruthy())
      const svg = document.createElement("div")
      const read = () => {
        svg.innerHTML = renderToStaticMarkup(<svg>{lastGeoFrameProps.foregroundGraphics}</svg>)
        return [...svg.querySelectorAll("text")]
      }
      const labels = read()
      expect(labels.map(t => t.textContent)).toEqual(["5 hrs", "10 hrs", "15 hrs", "20 hrs"])
      expect(labels.map(t => Number(t.getAttribute("x")) > 300)).toEqual([false, true, false, true])
      rerender(chart([11, 10, 12, 12, 13, 14]))
      expect(read()).toHaveLength(2)
      expect(svg.querySelectorAll("circle")).toHaveLength(5)
    })

    it("shows ring labels by default in primary mode", async () => {
      render(
        <Wrapper>
          <DistanceCartogram
            points={samplePoints}
            center="London"
            costAccessor="flightHours"
            costLabel="hrs"
            showNorth={false}
          />
        </Wrapper>
      )
      await waitFor(() => expect(lastGeoFrameProps.foregroundGraphics).toBeTruthy())
      const markup = renderToStaticMarkup(
        <svg>{lastGeoFrameProps.foregroundGraphics}</svg>
      )
      expect(markup).toContain("hrs")
    })

    it("keeps rings and the north indicator plot-relative with asymmetric margins", async () => {
      mockGetCartogramLayout.mockReturnValue({
        cx: 300, cy: 200, maxCost: 22, availableRadius: 150, layout: "radial",
      })
      render(
        <Wrapper>
          <DistanceCartogram
            points={samplePoints}
            center="London"
            costAccessor="flightHours"
            margin={{ top: 17, right: 13, bottom: 29, left: 31 }}
          />
        </Wrapper>
      )
      await waitFor(() => expect(lastGeoFrameProps.foregroundGraphics).toBeTruthy())
      const markup = renderToStaticMarkup(
        <svg>{lastGeoFrameProps.foregroundGraphics}</svg>
      )

      expect(lastGeoFrameProps.margin).toEqual({ top: 17, right: 13, bottom: 29, left: 31 })
      expect(markup).toContain('cx="300" cy="200"')
      expect(markup).toContain('transform="translate(24, 24)"')
      expect(markup).not.toContain('cx="331" cy="217"')
    })

    it("accepts showRings=false without error", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" showRings={false} />
        </Wrapper>
      )
      expect(lastGeoFrameProps).toBeTruthy()
    })

    it("accepts showRings as explicit number array", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" showRings={[5, 10, 15]} />
        </Wrapper>
      )
      expect(lastGeoFrameProps).toBeTruthy()
    })

    it("accepts showNorth=false without error", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" showNorth={false} />
        </Wrapper>
      )
      expect(lastGeoFrameProps).toBeTruthy()
    })

    it("accepts costLabel", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" costLabel="hrs" />
        </Wrapper>
      )
      expect(lastGeoFrameProps).toBeTruthy()
    })

    it("accepts ringStyle overrides", () => {
      render(
        <Wrapper>
          <DistanceCartogram
            points={samplePoints}
            center="London"
            costAccessor="flightHours"
            ringStyle={{ stroke: "#f00", strokeWidth: 2 }}
          />
        </Wrapper>
      )
      expect(lastGeoFrameProps).toBeTruthy()
    })
  })

  // ── Zoom defaults ─────────────────────────────────────────────────────

  describe("zoom defaults", () => {
    it("defaults zoomable to false without tileURL", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" />
        </Wrapper>
      )
      expect(lastGeoFrameProps.zoomable).toBeUndefined()
    })

    it("defaults zoomable to true with tileURL", () => {
      render(
        <Wrapper>
          <DistanceCartogram points={samplePoints} center="London" costAccessor="flightHours" tileURL="https://tile/{z}/{x}/{y}.png" />
        </Wrapper>
      )
      expect(lastGeoFrameProps.zoomable).toBe(true)
    })
  })
})
