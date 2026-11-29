import { enrichDatumWithBand } from "../../stream/xySceneBuilders/ribbonScene"
import type { CapturedXYFrameProps } from "../../../test-utils/capturedFrameProps"
import type { StreamXYFrameHandle } from "../../stream/types"
import { vi } from "vitest"
import React from "react"
import { act, render, waitFor } from "@testing-library/react"
import { LineChart } from "./LineChart"
import { forecastExtents } from "../../semiotic-xy"
import { TooltipProvider } from "../../store/TooltipStore"
import type { Datum } from "../shared/datumTypes"
import { LIGHT_THEME } from "../../store/themeCore"
import { ThemeProvider } from "../../ThemeProvider"
import { CategoryColorProvider } from "../../CategoryColors"

// Mock XYFrame to capture props
let lastXYFrameProps = {} as CapturedXYFrameProps
vi.mock("../../stream/StreamXYFrame", () => {
  return {
    __esModule: true,
    default: React.forwardRef<Partial<StreamXYFrameHandle>, CapturedXYFrameProps>((props, _ref) => {
      lastXYFrameProps = props
      return <div className="stream-xy-frame"><svg /></div>
    })
  }
})

describe("LineChart", () => {
  it.each([1, 8])("honors xFormat and yFormat in multi tooltips at %s decimals", (precision) => {
    render(<LineChart data={[{ x: 1, y: 16.514400921658986 }]} xAccessor="x" yAccessor="y" tooltip="multi"
      xFormat={(value) => `Time ${Number(value).toFixed(precision)}`}
      yFormat={(value) => `${Number(value).toFixed(precision)}°`} />)
    const content = lastXYFrameProps.tooltipContent?.({
      xValue: 2.543778801843318,
      allSeries: [{ group: "A", value: 16.514400921658986, color: "red" }]
    } as Parameters<NonNullable<typeof lastXYFrameProps.tooltipContent>>[0])
    const view = render(<>{content}</>)
    expect(view.container.textContent).toContain(`Time ${(2.543778801843318).toFixed(precision)}`)
    expect(view.container.textContent).toContain(`${(16.514400921658986).toFixed(precision)}°`)
  })

  const sampleData = [
    { x: 1, y: 10 },
    { x: 2, y: 20 },
    { x: 3, y: 15 }
  ]

  beforeEach(() => {
    lastXYFrameProps = {} as CapturedXYFrameProps
  })

  it.each(["coordinates", "points"])("forecasts nested %s rows before resolving callback accessors", async (lineDataAccessor) => {
    const parent = { label: "A", [lineDataAccessor]: Array.from({ length: 5 }, (_, t) => ({ t, value: 10 + 5 * t })) }
    const { container } = render(<LineChart data={[parent]} lineDataAccessor={lineDataAccessor} lineBy="label"
      xAccessor={(d: Datum) => d.t} yAccessor={(d: Datum) => d.value} forecast={{ trainEnd: 3, steps: 2 }} />)
    await waitFor(() => expect(lastXYFrameProps.xAccessor).toBe("__semiotic_resolvedX"))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    const future = (lastXYFrameProps.data as Datum[]).filter((d) => d.__forecastUpper != null)
    expect(future.map((d) => [d.__semiotic_resolvedX, d.__semiotic_resolvedY])).toEqual([[5, 35], [6, 40]])
    expect(future.every((d) => d.label === "A")).toBe(true)
  })

  it.each(["linear", "loess"] as const)("matches fitted %s domains to the live frame", async method => {
    for (const dates of [false, true]) {
      const start = Date.UTC(2026, 0, 1)
      const time = (i: number) => dates ? new Date(start + i * 60_000) : i
      const series = [10, 90].map((offset, group) => ({
        group: String(group),
        samples: Array.from({ length: 8 }, (_, i) => ({
          t: time(i), value: offset + i * i, group: String(group)
        }))
      }))
      for (const nested of [false, true]) {
        const data: Datum[] = nested ? series : series.flatMap(d => d.samples)
        const props = {
          xAccessor: (d: Datum) => d.t, yAccessor: (d: Datum) => d.value,
          lineBy: (d: Datum) => d.group, lineDataAccessor: "samples",
          forecast: { method, trainEnd: Number(time(5)), steps: 4, confidence: 0.85 }
        }
        const extent = forecastExtents(data, props)!
        const chart = render(<LineChart data={data} {...props} />)
        await waitFor(() => expect(lastXYFrameProps.yExtent).toEqual(extent.yExtent))
        const rows = lastXYFrameProps.data as Datum[]
        const xs = rows.map(row => Number(row.__semiotic_resolvedX))
        expect(extent.xExtent).toEqual([Math.min(...xs), Math.max(...xs)])
        expect(extent.xExtent).toEqual([Number(time(0)), Number(time(11))])
        const ys = rows.flatMap(row => [row.__semiotic_resolvedY, row.__forecastLower, row.__forecastUpper])
          .filter(Number.isFinite)
        expect(extent.yExtent).toEqual([Math.min(...ys), Math.max(...ys)])
        expect(rows.filter(row => row.__forecastUpper !== undefined)).toHaveLength(8)
        chart.unmount()
      }
    }
  })

  it("uses finite row bounds and reports absent envelopes", () => {
    const rows = [{ x: 1, y: 8, hi: 12, lo: 5 }, { x: 2, y: 3, hi: 9, lo: 2 }]
    expect(forecastExtents(rows, { forecast: { upperBounds: "hi", lowerBounds: d => d.lo } }))
      .toEqual({ xExtent: [1, 2], yExtent: [2, 12] })
    expect(forecastExtents(rows, {})).toBeNull()
    expect(forecastExtents(rows, { forecast: { upperBounds: "missing" } })).toBeNull()
    expect(forecastExtents(rows, { forecast: { trainEnd: 2 } })).toBeNull()
    expect(forecastExtents([], { forecast: { upperBounds: "hi" } })).toBeNull()
  })

  it("handles empty data gracefully", () => {
    const { container } = render(
      <TooltipProvider>
        <LineChart data={[]} />
      </TooltipProvider>
    )

    const frame = container.querySelector(".stream-xy-frame")
    expect(frame).toBeFalsy()
  })

  it("renders forecast rows resolved from callback accessors without validating synthetic keys against caller data", async () => {
    const rows = Array.from({ length: 5 }, (_, t) => ({ t, value: 10 + 5 * t }))
    const { container } = render(<LineChart data={rows} xAccessor={(d) => d.t} yAccessor={(d) => d.value} forecast={{ trainEnd: 3, steps: 2 }} />)
    await waitFor(() => expect(lastXYFrameProps.xAccessor).toBe("__semiotic_resolvedX"))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    const future = (lastXYFrameProps.data as Datum[]).filter((d) => d.__forecastUpper != null)
    expect(future).toHaveLength(2)
    expect(future.map((d) => [d.__semiotic_resolvedX, d.__semiotic_resolvedY])).toEqual([[5, 35], [6, 40]])
  })

  it("includes noisy auto-forecast intervals in the default y domain", async () => {
    const rows = [10, 25, 12, 29, 20].map((y, x) => ({ x, y }))
    render(<LineChart data={rows} forecast={{ trainEnd: 4, steps: 2 }} />)
    await waitFor(() => expect((lastXYFrameProps.data as Datum[]).some((d) => d.__forecastUpper != null)).toBe(true))
    const future = (lastXYFrameProps.data as Datum[]).filter((d) => d.__forecastUpper != null)
    const [min, max] = lastXYFrameProps.yExtent as [number, number]
    expect(min).toBeLessThan(Math.min(...rows.map((d) => d.y)))
    expect(max).toBeGreaterThan(Math.max(...rows.map((d) => d.y)))
    for (const point of future) {
      expect(min).toBeLessThanOrEqual(point.__forecastLower)
      expect(max).toBeGreaterThanOrEqual(point.__forecastUpper)
    }
  })

  // ── Mock-based behavioral assertions ──────────────────────────────────

  describe("StreamXYFrame prop forwarding", () => {
    it("sets chartType to 'line' by default", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.chartType).toBe("line")
    })

    it("forwards the accessible-table portal target", () => {
      const accessibleTable = { portalTarget: "outside-chart-image" }
      render(
        <TooltipProvider>
          <LineChart data={sampleData} accessibleTable={accessibleTable} />
        </TooltipProvider>
      )

      expect(lastXYFrameProps.accessibleTable).toBe(accessibleTable)
    })

    it("sets chartType to 'area' when fillArea is true", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} fillArea={true} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.chartType).toBe("area")
    })

    it("forwards xAccessor and yAccessor", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} xAccessor="x" yAccessor="y" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.xAccessor).toBe("x")
      expect(lastXYFrameProps.yAccessor).toBe("y")
    })

    it("forwards function accessors", () => {
      const xFn = (d: Datum) => d.x * 2
      const yFn = (d: Datum) => d.y + 1
      render(
        <TooltipProvider>
          <LineChart data={sampleData} xAccessor={xFn} yAccessor={yFn} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.xAccessor).toBe(xFn)
      expect(lastXYFrameProps.yAccessor).toBe(yFn)
    })

    it("sets groupAccessor when lineBy is provided", () => {
      const multiSeriesData = [
        { x: 1, y: 10, series: "A" },
        { x: 2, y: 20, series: "A" },
        { x: 1, y: 15, series: "B" },
        { x: 2, y: 25, series: "B" }
      ]
      render(
        <TooltipProvider>
          <LineChart data={multiSeriesData} lineBy="series" showLegend={false} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.groupAccessor).toBe("series")
    })

    it("keeps separate parent-series identity for default line-object input", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={[
              { label: "A", coordinates: [{ x: 1, y: 10 }, { x: 2, y: 20 }] },
              { label: "B", coordinates: [{ x: 1, y: 15 }, { x: 2, y: 25 }] },
            ]}
            showLegend={false}
          />
        </TooltipProvider>
      )

      expect(lastXYFrameProps.groupAccessor).toBe("__lineObjectSeries")
      expect(new Set(lastXYFrameProps.data.map((d: Datum) => d.__lineObjectSeries))).toEqual(
        new Set(["line-0", "line-1"])
      )
    })

    it("uses a parent string lineBy value as the line-object group identity", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={[
              { series: "north", coordinates: [{ x: 1, y: 10 }, { x: 2, y: 20 }] },
              { series: "south", coordinates: [{ x: 1, y: 15 }, { x: 2, y: 25 }] },
            ]}
            lineBy="series"
            showLegend={false}
          />
        </TooltipProvider>
      )

      expect(lastXYFrameProps.groupAccessor).toBe("__lineObjectSeries")
      expect(new Set(lastXYFrameProps.data.map((d: Datum) => d.__lineObjectSeries))).toEqual(
        new Set(["north", "south"])
      )
      expect(lastXYFrameProps.data.every((d: Datum) => d.series === d.__lineObjectSeries)).toBe(true)
    })

    it("uses a parent function lineBy value as the line-object group identity", () => {
      const lineBy = vi.fn((line: Datum) => `${line.region}:${line.metric}`)
      render(
        <TooltipProvider>
          <LineChart
            data={[
              { region: "west", metric: "sales", coordinates: [{ x: 1, y: 10 }, { x: 2, y: 20 }] },
              { region: "east", metric: "sales", coordinates: [{ x: 1, y: 15 }, { x: 2, y: 25 }] },
            ]}
            lineBy={lineBy}
            showLegend={false}
          />
        </TooltipProvider>
      )

      expect(lineBy).toHaveBeenCalledWith(expect.objectContaining({ region: "west", metric: "sales" }))
      expect(lastXYFrameProps.groupAccessor).toBe("__lineObjectSeries")
      expect(new Set(lastXYFrameProps.data.map((d: Datum) => d.__lineObjectSeries))).toEqual(
        new Set(["west:sales", "east:sales"])
      )
    })

    it("uses lineBy as the categorical color accessor when colorBy is omitted", () => {
      const multiSeriesData = [
        { x: 1, y: 10, series: "A" },
        { x: 2, y: 20, series: "A" },
        { x: 1, y: 15, series: "B" },
      ]
      render(
        <TooltipProvider>
          <LineChart
            data={multiSeriesData}
            lineBy="series"
            colorScheme={["#111111", "#222222"]}
            showLegend={false}
          />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.lineStyle({ series: "A" }).stroke).toBe("#111111")
      expect(lastXYFrameProps.lineStyle({ series: "B" }).stroke).toBe("#222222")
    })

    it("forwards curve prop", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} curve="stepAfter" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.curve).toBe("stepAfter")
    })

    it("defaults curve to 'linear'", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.curve).toBe("linear")
    })

    it("forwards width and height as size", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} width={900} height={500} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.size).toEqual([900, 500])
    })

    it("forwards enableHover", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} enableHover={false} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.enableHover).toBe(false)
    })

    it("forwards showGrid", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} showGrid={true} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.showGrid).toBe(true)
    })

    it("passes pointStyle when showPoints is true", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} showPoints={true} pointRadius={5} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.pointStyle).toBeDefined()
      expect(typeof lastXYFrameProps.pointStyle).toBe("function")
    })

    it("does not pass pointStyle when showPoints is false", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} showPoints={false} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.pointStyle).toBeUndefined()
    })

    it("forwards xLabel and yLabel", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} xLabel="Time" yLabel="Revenue" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.xLabel).toBe("Time")
      expect(lastXYFrameProps.yLabel).toBe("Revenue")
    })

    it("passes title when provided", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} title="Sales Trend" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.title).toBe("Sales Trend")
    })

    it("provides a tooltipContent function", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      expect(typeof lastXYFrameProps.tooltipContent).toBe("function")
    })

    it("default tooltip surfaces band values when band is configured", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={[
              { x: 1, y: 10, lo: 5, hi: 15 },
              { x: 2, y: 20, lo: 12, hi: 28 },
            ]}
            band={{ y0Accessor: "lo", y1Accessor: "hi" }}
          />
        </TooltipProvider>
      )
      const tooltipFn = lastXYFrameProps.tooltipContent
      // StreamXYFrame enriches the hovered datum with band/bands; render
      // the default tooltip against that enriched shape.
      const node = tooltipFn({
        data: {
          x: 1, y: 10, lo: 5, hi: 15,
          band: { y0: 5, y1: 15 },
          bands: [{ y0: 5, y1: 15 }],
        },
        x: 0, y: 0,
      })
      const { container } = render(<TooltipProvider>{node}</TooltipProvider>)
      expect(container.textContent).toContain("lo:")
      expect(container.textContent).toContain("5")
      expect(container.textContent).toContain("hi:")
      expect(container.textContent).toContain("15")
    })

    it("default tooltip surfaces all bands in a multi-band fan", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={[{ x: 1, y: 50, p10: 30, p25: 40, p75: 60, p90: 70 }]}
            band={[
              { y0Accessor: "p10", y1Accessor: "p90" },
              { y0Accessor: "p25", y1Accessor: "p75" },
            ]}
          />
        </TooltipProvider>
      )
      const tooltipFn = lastXYFrameProps.tooltipContent
      const node = tooltipFn({
        data: {
          x: 1, y: 50,
          band: { y0: 30, y1: 70 },
          bands: [{ y0: 30, y1: 70 }, { y0: 40, y1: 60 }],
        },
        x: 0, y: 0,
      })
      const { container } = render(<TooltipProvider>{node}</TooltipProvider>)
      // Each band emits one row pair labeled by its accessor names.
      expect(container.textContent).toContain("p10")
      expect(container.textContent).toContain("p90")
      expect(container.textContent).toContain("p25")
      expect(container.textContent).toContain("p75")
    })

    it("forwards a single band config to the frame", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={[
              { x: 1, y: 10, lo: 5, hi: 15 },
              { x: 2, y: 20, lo: 12, hi: 28 },
            ]}
            band={{ y0Accessor: "lo", y1Accessor: "hi" }}
          />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.band).toEqual({ y0Accessor: "lo", y1Accessor: "hi" })
    })

    it("forwards an array of bands to the frame", () => {
      const bands = [
        { y0Accessor: "p10", y1Accessor: "p90" },
        { y0Accessor: "p25", y1Accessor: "p75" },
      ]
      render(
        <TooltipProvider>
          <LineChart
            data={[{ x: 1, y: 10, p10: 5, p25: 7, p75: 13, p90: 15 }]}
            band={bands}
          />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.band).toBe(bands)
    })

    it("omits band when not provided (does not set the prop)", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.band).toBeUndefined()
    })

    it("forwards forecast config by setting groupAccessor to segment field", () => {
      const tsData = Array.from({ length: 10 }, (_, i) => ({ x: i, y: Math.random() * 100 }))
      render(
        <TooltipProvider>
          <LineChart
            data={tsData}
            forecast={{ trainEnd: 7, steps: 3 }}
          />
        </TooltipProvider>
      )
      // When forecast is active and lineBy is not provided, groupAccessor should be the segment field
      expect(lastXYFrameProps.groupAccessor).toBe("__forecastSegment")
    })

    it("user-pinned yExtent wins over the forecast envelope auto-extent", () => {
      const fcData = [
        { x: 0, y: 50, upper: 60, lower: 40 },
        { x: 1, y: 55, upper: 65, lower: 45 },
        { x: 2, y: 60, upper: 70, lower: 50 },
      ]
      render(
        <TooltipProvider>
          <LineChart
            data={fcData}
            forecast={{ trainEnd: 1, upperBounds: "upper", lowerBounds: "lower" }}
            yExtent={[0, 100]}
          />
        </TooltipProvider>
      )
      // User pinned both bounds; the envelope's auto-computed extent
      // (~40-70) must NOT win over the explicit [0, 100] override.
      expect(lastXYFrameProps.yExtent).toEqual([0, 100])
    })

    it("yExtent={[undefined, undefined]} does NOT suppress the envelope", () => {
      // Regression: arrays are always truthy in JS, so a naive
      // `yExtent ? user : envelope` check would silently strip the
      // forecast envelope expansion when the user passed an empty
      // tuple — even though they hadn't actually pinned anything.
      const fcData = [
        { x: 0, y: 50, upper: 60, lower: 40 },
        { x: 1, y: 55, upper: 65, lower: 45 },
        { x: 2, y: 60, upper: 70, lower: 50 },
      ]
      render(
        <TooltipProvider>
          <LineChart
            data={fcData}
            forecast={{ trainEnd: 1, upperBounds: "upper", lowerBounds: "lower" }}
            yExtent={[undefined, undefined]}
          />
        </TooltipProvider>
      )
      // Envelope wins because no bound was actually pinned. The exact
      // numeric domain isn't asserted (depends on extentPadding); we
      // just check the prop is present and not the empty user shape.
      expect(lastXYFrameProps.yExtent).toBeDefined()
      expect(lastXYFrameProps.yExtent).not.toEqual([undefined, undefined])
    })

    it("partial yExtent (one bound pinned) still wins over the envelope", () => {
      const fcData = [
        { x: 0, y: 50, upper: 60, lower: 40 },
        { x: 1, y: 55, upper: 65, lower: 45 },
        { x: 2, y: 60, upper: 70, lower: 50 },
      ]
      render(
        <TooltipProvider>
          <LineChart
            data={fcData}
            forecast={{ trainEnd: 1, upperBounds: "upper", lowerBounds: "lower" }}
            yExtent={[0, undefined]}
          />
        </TooltipProvider>
      )
      // User pinned the lower bound; the partial-extent merge in
      // PipelineStore handles applying the user min over the envelope
      // max, so the prop reaches the frame as the user shape.
      expect(lastXYFrameProps.yExtent).toEqual([0, undefined])
    })

    it("passes lineStyle as a function", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} lineWidth={3} />
        </TooltipProvider>
      )
      expect(typeof lastXYFrameProps.lineStyle).toBe("function")
    })

    it("merges frameProps into StreamXYFrame props", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={sampleData}
            frameProps={{ hoverAnnotation: false }}
          />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.hoverAnnotation).toBe(false)
    })

    it("measures an automatic legend at its frameProps side before forwarding it", () => {
      const grouped = [
        { x: 1, y: 10, series: "A" },
        { x: 2, y: 20, series: "B" },
      ]
      render(
        <TooltipProvider>
          <LineChart
            data={grouped}
            colorBy="series"
            frameProps={{ legendPosition: "left", legendLayout: { sideGutter: 70 } }}
          />
        </TooltipProvider>
      )

      expect(lastXYFrameProps.legendPosition).toBe("left")
      expect(lastXYFrameProps.margin).toBeDefined()
      expect(lastXYFrameProps.margin!.left!).toBeGreaterThan(lastXYFrameProps.margin!.right!)
      expect((lastXYFrameProps as Record<string, unknown>).__legendMarginReservedFor)
        .toBe(lastXYFrameProps.legend)
    })

    it("lets the Stream frame remeasure when frameProps replaces the computed margin", () => {
      const grouped = [
        { x: 1, y: 10, series: "A" },
        { x: 2, y: 20, series: "B" },
      ]
      const frameMargin = { top: 20, right: 20, bottom: 20, left: 20 }
      render(
        <TooltipProvider>
          <LineChart
            data={grouped}
            colorBy="series"
            frameProps={{ legendPosition: "left", margin: frameMargin }}
          />
        </TooltipProvider>
      )

      expect(lastXYFrameProps.margin).toBe(frameMargin)
      expect((lastXYFrameProps as Record<string, unknown>).__legendMarginReservedFor)
        .toBeUndefined()
    })

    it("forwards axisExtent=\"exact\" to the frame", () => {
      // LineChart uses a manual thread-through (not buildBaseMetadataProps);
      // verify the explicit branch reaches the frame.
      render(
        <TooltipProvider>
          <LineChart data={sampleData} axisExtent="exact" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.axisExtent).toBe("exact")
    })

    it("forwards maxDevicePixelRatio to the frame", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} maxDevicePixelRatio={5} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.maxDevicePixelRatio).toBe(5)
    })

    it("omits axisExtent when not provided (defaults to nice in the frame)", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.axisExtent).toBeUndefined()
    })
  })

  it("groups prototype-key series in first-seen order", () => {
    const data = [
      { x: 1, y: 1, role: "constructor" },
      { x: 2, y: 2, role: "constructor" },
      { x: 3, y: 4, role: "toString" },
      { x: 1, y: 5, role: "10" },
      { x: 2, y: 6, role: "2" },
    ]
    render(
      <TooltipProvider>
        <LineChart data={data} xAccessor="x" yAccessor="y" lineBy="role" />
      </TooltipProvider>
    )
    expect((lastXYFrameProps.data as Datum[]).map((d) => d.role)).toEqual([
      "constructor", "constructor", "toString", "10", "2",
    ])
  })

  describe("gapStrategy", () => {
    const gapData = [
      { x: 1, y: 10, series: "A" },
      { x: 2, y: null, series: "A" },
      { x: 3, y: 15, series: "A" },
    ]

    it("splits data into segments when gapStrategy is 'break'", () => {
      render(
        <TooltipProvider>
          <LineChart data={gapData} xAccessor="x" yAccessor="y" lineBy="series" gapStrategy="break" />
        </TooltipProvider>
      )
      // With "break", the null entry is removed and data is split into segments.
      // The flattened data forwarded to StreamXYFrame should exclude null points.
      const forwarded = lastXYFrameProps.data as Datum[]
      expect(forwarded.every((d: Datum) => d.y !== null && d.y !== undefined)).toBe(true)
      expect(forwarded.length).toBe(2)
    })

    it("replaces nulls with zero when gapStrategy is 'zero'", () => {
      render(
        <TooltipProvider>
          <LineChart data={gapData} xAccessor="x" yAccessor="y" lineBy="series" gapStrategy="zero" />
        </TooltipProvider>
      )
      const forwarded = lastXYFrameProps.data as Datum[]
      // All 3 points should be present
      expect(forwarded.length).toBe(3)
      // No null y values should remain
      expect(forwarded.every((d: Datum) => d.y !== null && d.y !== undefined)).toBe(true)
      // The formerly-null entry (x=2) should now be 0
      const replaced = forwarded.find((d: Datum) => d.x === 2)
      expect(replaced).toBeDefined()
      expect(replaced!.y).toBe(0)
    })

    it("plots function-accessor gaps at zero without copying the row", () => {
      const data = [
        { x: 1, metrics: { p95: 1 } },
        { x: 2, metrics: { p95: null } },
        { x: 3, metrics: { p95: 3 } },
      ]
      const yAccessor = (d: Datum) => d.metrics.p95 as number
      render(
        <TooltipProvider>
          <LineChart data={data} xAccessor="x" yAccessor={yAccessor} gapStrategy="zero" />
        </TooltipProvider>
      )
      const forwarded = lastXYFrameProps.data as Datum[]
      const readY = lastXYFrameProps.yAccessor as (d: Datum) => number
      expect(forwarded).toHaveLength(3)
      expect(forwarded[1]).toBe(data[1])
      expect(readY(data[1])).toBe(0)
      expect(readY(data[0])).toBe(1)
      expect(readY(data[2])).toBe(3)
    })

    it.each([[false, "start"], [false, "end"], [true, "start"], [true, "end"]] as const)("keeps copied grouped zero gaps and %s/%s label endpoints at zero", (objects, position) => {
      const coordinates = [{ x: 1, value: NaN, series: "A" }, { x: 2, value: 4, series: "A" }, { x: 3, value: NaN, series: "A" }]
      render(<LineChart data={objects ? [{ series: "A", coordinates }] : coordinates}
        xAccessor="x" yAccessor={(d: Datum) => d.value} lineBy="series" colorBy="series"
        gapStrategy="zero" directLabel={{ position }} />)
      const readY = lastXYFrameProps.yAccessor as (d: Datum) => number
      const rows = lastXYFrameProps.data as Datum[]
      expect(rows.map(readY)).toEqual([0, 4, 0])
      const enriched = enrichDatumWithBand(rows[0], [{ kind: "band", getTop: () => 1, getBottom: () => -1, perSeries: true, interactive: false }])
      expect(enriched).not.toBe(rows[0])
      expect(readY(enriched)).toBe(0)
      expect(lastXYFrameProps.annotations).toEqual(expect.arrayContaining([expect.objectContaining({ y: 0 })]))
    })

    it("filters out null entries when gapStrategy is 'interpolate'", () => {
      render(
        <TooltipProvider>
          <LineChart data={gapData} xAccessor="x" yAccessor="y" lineBy="series" gapStrategy="interpolate" />
        </TooltipProvider>
      )
      const forwarded = lastXYFrameProps.data as Datum[]
      // Interpolate filters out null points so the line connects across gaps
      expect(forwarded.length).toBe(2)
      expect(forwarded.every((d: Datum) => d.y !== null && d.y !== undefined)).toBe(true)
    })
  })

  describe("directLabel", () => {
    it.each(["start", "end"] as const)("grows the default %s rail as push categories arrive", (position) => {
      render(<LineChart lineBy="series" directLabel={{ position }} />)
      const side = position === "start" ? "left" : "right"
      const initial = lastXYFrameProps.margin[side]!
      act(() => lastXYFrameProps.onCategoriesChange?.(["Series 0", "A much longer series name"]))
      expect(lastXYFrameProps.margin[side]).toBeGreaterThan(initial)
      expect(lastXYFrameProps.margin[side]).toBeGreaterThanOrEqual(25 * 11 * 0.65 + 10)
      expect(lastXYFrameProps.legend).toBeUndefined()
    })

    it.each([40, { right: 40 }, { bottom: 80 }])("preserves explicit push margins: %j", (margin) => {
      render(<LineChart lineBy="series" directLabel margin={margin} />)
      act(() => lastXYFrameProps.onCategoriesChange?.(["A much longer series name"]))
      expect(lastXYFrameProps.margin.right).toBe(
        typeof margin === "number" || "right" in margin ? 40 : 25 * 11 * 0.65 + 10
      )
    })

    it.each(["auto", null] as const)("grows a nonnumeric %s push margin", (right) => {
      render(<LineChart lineBy="series" directLabel margin={{ right }} />)
      act(() => lastXYFrameProps.onCategoriesChange?.(["A much longer series name"]))
      expect(lastXYFrameProps.margin.right).toBe(25 * 11 * 0.65 + 10)
    })

    it("reserves static label text found on nested endpoints", () => {
      const series = "A much longer series name"
      render(<LineChart data={[{ coordinates: [{ x: 0, y: 1, series }, { x: 1, y: 2, series }] }]} colorBy={(d: Datum) => d.series} directLabel />)
      expect(lastXYFrameProps.annotations[0].label).toBe(series)
      expect(lastXYFrameProps.margin.right).toBe(series.length * 11 * 0.65 + 10)
    })

    it.each([
      { name: "default", colors: LIGHT_THEME.colors.categorical },
      { name: "custom scheme", colors: ["#112233", "#445566"], scheme: ["#112233", "#445566"] },
      { name: "color map", colors: ["#112233", "#445566"], scheme: { A: "#112233", B: "#445566" } },
      { name: "theme", colors: ["#123456", "#654321"], theme: ["#123456", "#654321"] },
      { name: "provider", colors: ["#abcdef", "#fedcba"], provider: { A: "#abcdef", B: "#fedcba" } }
    ])("uses $name category colors for pushed labels", ({ colors, scheme, theme, provider }) => {
      render(
        <ThemeProvider theme={theme ? { colors: { categorical: theme } } : {}}>
          <CategoryColorProvider colors={provider || {}}>
            <LineChart lineBy="series" directLabel colorScheme={scheme} />
          </CategoryColorProvider>
        </ThemeProvider>
      )
      act(() => lastXYFrameProps.onCategoriesChange?.(["A", "B"]))
      const request = lastXYFrameProps.annotations[0]._directLabelRequest
      expect([request.color("A"), request.color("B")]).toEqual(colors.slice(0, 2))
      for (const [i, series] of ["A", "B"].entries()) {
        expect(lastXYFrameProps.lineStyle({ series }).stroke).toBe(colors[i])
      }
    })

    const multiLineData = [
      { x: 1, y: 10, series: "A" },
      { x: 2, y: 20, series: "A" },
      { x: 3, y: 30, series: "A" },
      { x: 1, y: 15, series: "B" },
      { x: 2, y: 25, series: "B" },
      { x: 3, y: 35, series: "B" },
    ]

    it("generates annotations when directLabel is true", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={multiLineData}
            xAccessor="x"
            yAccessor="y"
            lineBy="series"
            colorBy="series"
            directLabel={true}
          />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.annotations).toBeDefined()
      expect(Array.isArray(lastXYFrameProps.annotations)).toBe(true)
      expect(lastXYFrameProps.annotations.length).toBeGreaterThan(0)
    })

    it("suppresses legend when directLabel is true", () => {
      render(
        <TooltipProvider>
          <LineChart
            data={multiLineData}
            xAccessor="x"
            yAccessor="y"
            lineBy="series"
            colorBy="series"
            directLabel={true}
          />
        </TooltipProvider>
      )
      // When directLabel is true and showLegend is not explicitly set,
      // legend should be suppressed
      expect(lastXYFrameProps.legend).toBeUndefined()
    })
  })

  it("composes a top-level categorical legend with inferred series", () => {
    const data = [
      { x: 1, y: 10, series: "A" },
      { x: 2, y: 12, series: "A" },
      { x: 1, y: 8, series: "B" },
      { x: 2, y: 11, series: "B" },
    ]
    render(
      <TooltipProvider>
        <LineChart
          data={data}
          lineBy="series"
          colorBy="series"
          legend={{
            legendGroups: [{
              label: "Context",
              type: "line",
              styleFn: () => ({ stroke: "#111" }),
              items: [{ label: "Target" }],
            }],
          }}
        />
      </TooltipProvider>
    )

    expect(lastXYFrameProps.legend.legendGroups).toHaveLength(2)
    expect(lastXYFrameProps.legend.legendGroups[0].items.map(item => item.label)).toEqual(["A", "B"])
    expect(lastXYFrameProps.legend.legendGroups[1].items[0].label).toBe("Target")
  })

  describe("empty and loading states", () => {
    it("renders loading skeleton when loading is true", () => {
      const { container } = render(
        <TooltipProvider>
          <LineChart data={sampleData} loading={true} />
        </TooltipProvider>
      )
      const loadingBar = container.querySelector(".semiotic-loading-bar")
      expect(loadingBar).toBeTruthy()
      // StreamXYFrame should not be rendered
      const frame = container.querySelector(".stream-xy-frame")
      expect(frame).toBeFalsy()
    })

    it("renders custom emptyContent when data is empty", () => {
      const { container } = render(
        <TooltipProvider>
          <LineChart data={[]} emptyContent={<span>Custom empty</span>} />
        </TooltipProvider>
      )
      expect(container.textContent).toContain("Custom empty")
      // StreamXYFrame should not be rendered
      const frame = container.querySelector(".stream-xy-frame")
      expect(frame).toBeFalsy()
    })

    it("suppresses empty state when emptyContent is false", () => {
      const { container } = render(
        <TooltipProvider>
          <LineChart data={[]} emptyContent={false} />
        </TooltipProvider>
      )
      // emptyContent=false means no "No data available" text
      expect(container.textContent).not.toContain("No data available")
    })
  })

  // ── tooltip="multi" ──────────────────────────────────────────────────

  describe('tooltip="multi"', () => {
    it("sets tooltipMode to multi on the frame", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} tooltip="multi" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.tooltipMode).toBe("multi")
    })

    it("provides a tooltipContent function for multi mode", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} tooltip="multi" />
        </TooltipProvider>
      )
      expect(typeof lastXYFrameProps.tooltipContent).toBe("function")
    })

    it('accepts tooltip={{ mode: "multi" }} without a custom content function', () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} tooltip={{ mode: "multi" }} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.tooltipMode).toBe("multi")
      expect(typeof lastXYFrameProps.tooltipContent).toBe("function")
    })

    it('accepts tooltip={{ mode: "multi", content }} for a custom multi renderer', () => {
      const content = (d: Record<string, unknown>) => (
        <div data-testid="custom-multi">{String((d.allSeries as unknown[])?.length ?? 0)}</div>
      )
      render(
        <TooltipProvider>
          <LineChart data={sampleData} tooltip={{ mode: "multi", content }} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.tooltipMode).toBe("multi")
      expect(typeof lastXYFrameProps.tooltipContent).toBe("function")
      // Custom content is wrapped by normalizeTooltip (not identity).
      expect(lastXYFrameProps.tooltipContent).not.toBe(content)
    })

    it("does not set tooltipMode for regular tooltip", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} tooltip />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.tooltipMode).toBeUndefined()
    })
  })

  // ── hoverRadius ──────────────────────────────────────────────────────

  describe("hoverRadius", () => {
    it("passes hoverRadius to the frame", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} hoverRadius={50} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.hoverRadius).toBe(50)
    })

    it("does not set hoverRadius when not provided", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.hoverRadius).toBeUndefined()
    })
  })

  // ── per-series fillArea ──────────────────────────────────────────────

  describe("fillArea string array", () => {
    const multiData = [
      { x: 1, y: 10, s: "A" }, { x: 2, y: 20, s: "A" },
      { x: 1, y: 8, s: "B" }, { x: 2, y: 12, s: "B" },
    ]

    it('sets chartType to "mixed" when fillArea is a string array', () => {
      render(
        <TooltipProvider>
          <LineChart data={multiData} lineBy="s" colorBy="s" fillArea={["A"]} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.chartType).toBe("mixed")
      expect(lastXYFrameProps.areaGroups).toEqual(["A"])
    })

    it('sets chartType to "area" when fillArea is true', () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} fillArea />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.chartType).toBe("area")
    })

    it('sets chartType to "line" when fillArea is false', () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} fillArea={false} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.chartType).toBe("line")
    })
  })

  // ── lineGradient ─────────────────────────────────────────────────────

  describe("lineGradient", () => {
    it("passes lineGradient to the frame", () => {
      const grad = { stops: [{ offset: 0, color: "blue" }, { offset: 1, color: "red" }] }
      render(
        <TooltipProvider>
          <LineChart data={sampleData} lineGradient={grad} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.lineGradient).toEqual(grad)
    })
  })

  // ── color prop ───────────────────────────────────────────────────────

  describe("color prop", () => {
    it("applies color to the line style when no colorBy", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} color="#ff0000" />
        </TooltipProvider>
      )
      // lineStyle is a function — call it to check the output
      const style = lastXYFrameProps.lineStyle({}, "default")
      expect(style.stroke).toBe("#ff0000")
    })
  })

  // ── Top-level primitive style props (Phase B) ─────────────────────────
  describe("primitive style props", () => {
    it("top-level stroke reaches lineStyle output", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} stroke="#ff00aa" />
        </TooltipProvider>
      )
      const style = lastXYFrameProps.lineStyle({}, "default")
      expect(style.stroke).toBe("#ff00aa")
    })

    it("top-level strokeWidth wins over lineWidth when both are set", () => {
      // `lineWidth` is the LineChart-specific alias; the general-purpose
      // `strokeWidth` is the primitive-level top-level prop. When both,
      // top-level wins via mergeShapeStyle precedence.
      render(
        <TooltipProvider>
          <LineChart data={sampleData} lineWidth={10} strokeWidth={3} />
        </TooltipProvider>
      )
      const style = lastXYFrameProps.lineStyle({}, "default")
      expect(style.strokeWidth).toBe(3)
    })

    it("lineWidth still drives strokeWidth when top-level strokeWidth is unset", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} lineWidth={5} />
        </TooltipProvider>
      )
      const style = lastXYFrameProps.lineStyle({}, "default")
      expect(style.strokeWidth).toBe(5)
    })

    it("top-level opacity reaches lineStyle output", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} opacity={0.4} />
        </TooltipProvider>
      )
      const style = lastXYFrameProps.lineStyle({}, "default")
      expect(style.opacity).toBe(0.4)
    })

    it("top-level stroke wins over color-derived stroke for default coloring", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} color="#fromColorProp" stroke="#fromStrokeProp" />
        </TooltipProvider>
      )
      const style = lastXYFrameProps.lineStyle({}, "default")
      expect(style.stroke).toBe("#fromStrokeProp")
    })

    it("does not add primitive keys when none of the three props are set", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      const style = lastXYFrameProps.lineStyle({}, "default")
      expect(style).not.toHaveProperty("opacity")
    })
  })

  describe("brush support", () => {
    it("forwards an x-axis brush overlay when brush is true", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} brush />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.brush).toEqual({ dimension: "x" })
      expect(typeof lastXYFrameProps.onBrush).toBe("function")
    })

    it("does not pass brush when the prop is unset", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.brush).toBeUndefined()
    })

    it("enables brush when linkedBrush is set without an explicit brush prop", () => {
      render(
        <TooltipProvider>
          <LineChart data={sampleData} linkedBrush="range" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps.brush).toEqual({ dimension: "x" })
    })

    it("invokes onBrush with the selected extent", () => {
      const onBrush = vi.fn()
      render(
        <TooltipProvider>
          <LineChart data={sampleData} brush onBrush={onBrush} />
        </TooltipProvider>
      )
      lastXYFrameProps.onBrush({ x: [1, 3], y: [10, 20] })
      expect(onBrush).toHaveBeenCalledWith({ x: [1, 3], y: [10, 20] })
      lastXYFrameProps.onBrush(null)
      expect(onBrush).toHaveBeenCalledWith(null)
    })
  })

  it("survives the loading→data transition without a hooks-count error", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const { rerender } = render(
        <TooltipProvider>
          <LineChart loading />
        </TooltipProvider>
      )
      rerender(
        <TooltipProvider>
          <LineChart data={sampleData} xAccessor="x" yAccessor="y" />
        </TooltipProvider>
      )
      expect(lastXYFrameProps).not.toBeNull()
      expect(lastXYFrameProps.data).toEqual(sampleData)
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
