import { TextEncoder, TextDecoder } from "util"
Object.assign(global, { TextEncoder, TextDecoder })

import * as React from "react"
import { render } from "@testing-library/react"
import { setupCanvasMock } from "../../test-utils/canvasMock"
import { ThemeProvider } from "../ThemeProvider"
import { LineChart } from "../charts/xy/LineChart"
import { renderChart } from "./renderToStaticSVG"
import { AXIS_TICK_CHROME, DEFAULT_LEGEND_DISTANCE } from "../legendLayout"
import { DEFAULT_LEGEND_ROW_HEIGHT } from "../legendGeometry"

function getLegendTranslate(svg: string): { tx: number; ty: number } | null {
  const match = svg.match(/class="semiotic-legend"[^>]*transform="translate\(([\d.]+),([\d.]+)\)"/)
    || svg.match(/semiotic-legend[^"]*"[^>]*transform="translate\(([\d.]+),([\d.]+)\)"/)
  if (!match) {
    // Try alternate pattern — g with translate containing semiotic-legend
    const gMatch = svg.match(/<g[^>]*transform="translate\(([\d.]+),([\d.]+)\)"[^>]*class="semiotic-legend"/)
    if (!gMatch) return null
    return { tx: parseFloat(gMatch[1]), ty: parseFloat(gMatch[2]) }
  }
  return { tx: parseFloat(match[1]), ty: parseFloat(match[2]) }
}

function getSvgDimensions(svg: string): { width: number; height: number } {
  const w = svg.match(/width="(\d+)"/)
  const h = svg.match(/height="(\d+)"/)
  return { width: parseInt(w?.[1] || "0"), height: parseInt(h?.[1] || "0") }
}

const barData = [
  { category: "A", value: 10, group: "X" },
  { category: "B", value: 20, group: "Y" },
  { category: "C", value: 15, group: "X" },
]

const lineData = [
  { x: 1, y: 10, series: "Alpha" },
  { x: 2, y: 20, series: "Alpha" },
  { x: 1, y: 5, series: "Beta" },
  { x: 2, y: 15, series: "Beta" },
]

describe("LineChart side legends", () => {
  let restoreCanvas: () => void
  beforeEach(() => { restoreCanvas = setupCanvasMock() })
  afterEach(() => restoreCanvas())

  it.each(["left", "right"] as const)("omits the rule above an unlabeled %s legend in live and static charts", legendPosition => {
    const props = {
      data: lineData, xAccessor: "x", yAccessor: "y",
      lineBy: "series", colorBy: "series", showLegend: true, legendPosition,
      width: 320, height: 200,
    } as const
    const theme = { mode: "dark", colors: { text: "#eeeeee", background: "#111111", grid: "#333333", border: "#444444" } } as const
    const view = render(<ThemeProvider theme={theme}><LineChart {...props} /></ThemeProvider>)
    const svg = renderChart("LineChart", { ...props, theme })
    const exported = new DOMParser().parseFromString(svg, "image/svg+xml")
    const liveLegend = view.getByLabelText("Chart legend")
    const staticLegend = exported.querySelector(".semiotic-legend")!
    for (const legend of [liveLegend, staticLegend]) {
      expect(Array.from(legend.querySelectorAll("text"), item => item.textContent)).toEqual(["Alpha", "Beta"])
      const horizontalRules = Array.from(legend.querySelectorAll("line")).filter(line =>
        line.getAttribute("y1") === line.getAttribute("y2") && line.getAttribute("x1") !== line.getAttribute("x2"))
      expect(horizontalRules).toHaveLength(0)
    }
  })
})

// Legend visibility — must be within SVG bounds

describe("Server legend positioning", () => {
  describe("right position (default)", () => {
    it("ordinal legend is visible within SVG bounds", () => {
      const svg = renderChart("BarChart", {
        data: barData, categoryAccessor: "category", valueAccessor: "value",
        colorBy: "group", showLegend: true,
        width: 500, height: 300,
      })

      expect(svg).toContain("semiotic-legend")
      const pos = getLegendTranslate(svg)
      expect(pos).not.toBeNull()
      const dims = getSvgDimensions(svg)
      // Legend must start within the SVG width — not clipped off the right edge
      expect(pos!.tx).toBeLessThan(dims.width)
      expect(pos!.tx).toBeGreaterThan(0)
      // Should not overlap the chart area — should be in the right margin
      // Chart inner area ends at width - margin.right, legend starts after that
      expect(pos!.tx).toBeGreaterThan(dims.width * 0.5)
    })

    it("XY legend is visible within SVG bounds", () => {
      const svg = renderChart("LineChart", {
        data: lineData, xAccessor: "x", yAccessor: "y",
        lineBy: "series", colorBy: "series", showLegend: true,
        width: 500, height: 300,
      })

      expect(svg).toContain("semiotic-legend")
      const pos = getLegendTranslate(svg)
      expect(pos).not.toBeNull()
      const dims = getSvgDimensions(svg)
      expect(pos!.tx).toBeLessThan(dims.width)
      expect(pos!.tx).toBeGreaterThan(dims.width * 0.5)
    })

    it('treats margin side "auto" as delegated legend reservation', () => {
      const svg = renderChart("XYCustomChart", {
        data: lineData,
        layout: () => ({
          nodes: [{
            type: "rect",
            x: 0,
            y: 0,
            w: 10,
            h: 10,
            style: { fill: "#111" },
            datum: null,
          }],
        }),
        colorBy: "series",
        margin: { top: 20, right: "auto", bottom: 30, left: 24 },
        width: 420,
        height: 260,
      })

      expect(svg).not.toContain("NaN")
      const pos = getLegendTranslate(svg)
      expect(pos).not.toBeNull()
      expect(pos!.tx).toBeLessThan(420)
      expect(pos!.tx).toBeGreaterThan(300)
    })
  })

  describe("top position", () => {
    it("ordinal legend at top", () => {
      const svg = renderChart("BarChart", {
        data: barData, categoryAccessor: "category", valueAccessor: "value",
        colorBy: "group", showLegend: true, legendPosition: "top",
        width: 500, height: 300,
      })

      const pos = getLegendTranslate(svg)
      expect(pos).not.toBeNull()
      // Top legend: ty should be near the top (< 50)
      expect(pos!.ty).toBeLessThan(50)
    })

    it("XY legend at top", () => {
      const svg = renderChart("LineChart", {
        data: lineData, xAccessor: "x", yAccessor: "y",
        lineBy: "series", colorBy: "series",
        showLegend: true, legendPosition: "top",
        width: 500, height: 300,
      })

      const pos = getLegendTranslate(svg)
      expect(pos).not.toBeNull()
      expect(pos!.ty).toBeLessThan(50)
    })
  })

  describe("bottom position", () => {
    it("ordinal legend at bottom within bounds", () => {
      const svg = renderChart("BarChart", {
        data: barData, categoryAccessor: "category", valueAccessor: "value",
        colorBy: "group", showLegend: true, legendPosition: "bottom",
        width: 500, height: 300,
      })

      const pos = getLegendTranslate(svg)
      expect(pos).not.toBeNull()
      const dims = getSvgDimensions(svg)
      // Bottom legend: ty should be near the bottom but within SVG bounds
      expect(pos!.ty).toBeGreaterThan(dims.height * 0.5)
      expect(pos!.ty).toBeLessThan(dims.height)
    })
  })

  describe("left position", () => {
    it("legend at left", () => {
      const svg = renderChart("BarChart", {
        data: barData, categoryAccessor: "category", valueAccessor: "value",
        colorBy: "group", showLegend: true, legendPosition: "left",
        width: 500, height: 300,
      })

      const pos = getLegendTranslate(svg)
      expect(pos).not.toBeNull()
      // Left legend: tx should be near 0
      expect(pos!.tx).toBeLessThan(20)
    })
  })

  describe("network chart legends", () => {
    it("network legend renders within bounds", () => {
      const svg = renderChart("ForceDirectedGraph", {
        nodes: [{ id: "A", g: "x" }, { id: "B", g: "y" }],
        edges: [{ source: "A", target: "B" }],
        colorBy: "g", showLegend: true,
        width: 500, height: 300,
      })

      // Network charts may not have static legends in server rendering
      // but if they do, they should be within bounds
      if (svg.includes("semiotic-legend")) {
        const pos = getLegendTranslate(svg)
        expect(pos).not.toBeNull()
        expect(pos!.tx).toBeLessThan(500)
      }
    })
  })
})

// The 80px bottom-legend floor is a default. A caller-pinned bottom margin
// leaves only the legend's measured band, as in the React charts.
describe("bottom legend floor", () => {
  const props = (margin: Record<string, number>) => ({
    data: lineData,
    xAccessor: "x",
    yAccessor: "y",
    lineBy: "series",
    colorBy: "series",
    showLegend: true,
    legendPosition: "bottom" as const,
    width: 600,
    height: 300,
    margin,
  })

  it("puts the legend flush with the bottom under a caller-pinned bottom margin", () => {
    const legend = getLegendTranslate(
      renderChart("LineChart", props({ top: 10, right: 20, bottom: 20, left: 50 }))
    )
    expect(legend?.ty).toBe(300 - DEFAULT_LEGEND_ROW_HEIGHT)
  })

  it("keeps the 80px floor when the caller leaves the bottom margin to the chart", () => {
    const legend = getLegendTranslate(
      renderChart("LineChart", props({ top: 10, right: 20, left: 50 }))
    )
    expect(legend?.ty).toBe(300 - 80 + AXIS_TICK_CHROME + DEFAULT_LEGEND_DISTANCE)
  })
})
