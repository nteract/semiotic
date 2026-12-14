import * as React from "react"
import { describe, it, expect } from "vitest"
import { render } from "@testing-library/react"
import { BarChart } from "../ordinal/BarChart"
import { TooltipProvider } from "../../store/TooltipStore"
import { renderChart } from "../../server/renderToStaticSVG"

const data = [
  { category: "Alpha", value: 30 },
  { category: "Beta", value: 80 },
  { category: "Gamma", value: 55 },
]

describe("y-threshold on horizontal ordinal charts (CSR + SSR parity)", () => {
  it("draws a vertical value-axis line in CSR matching SSR for y-threshold", () => {
    const props = {
      data,
      categoryAccessor: "category" as const,
      valueAccessor: "value" as const,
      orientation: "horizontal" as const,
      valueExtent: [0, 100] as [number, number],
      width: 420,
      height: 240,
      annotations: [{ type: "y-threshold", value: 20, label: "Cap", color: "#dc2626" }],
    }

    const { container } = render(
      <TooltipProvider>
        <BarChart {...props} />
      </TooltipProvider>,
    )

    const lines = container.querySelectorAll('svg line[stroke="#dc2626"]')
    expect(lines).toHaveLength(1)
    const line = lines[0]
    const x1 = Number(line.getAttribute("x1"))
    const x2 = Number(line.getAttribute("x2"))
    const y1 = Number(line.getAttribute("y1"))
    const y2 = Number(line.getAttribute("y2"))
    // Must be a vertical line spanning the plot height, not a horizontal line through row 0.
    expect(x1).toBe(x2)
    expect(x1).toBeGreaterThan(0)
    expect(y1).toBe(0)
    expect(y2).toBeGreaterThan(50)

    const svg = renderChart("BarChart", props)
    const ssrLine = /<line x1="([\d.]+)" y1="(-?[\d.]+)" x2="([\d.]+)" y2="([\d.]+)"[^>]*stroke="#dc2626"/.exec(svg)
    expect(ssrLine).toBeTruthy()
    expect(ssrLine![1]).toBe(ssrLine![3])
    expect(Number(ssrLine![1])).toBeCloseTo(x1)
  })

  it("supports legacy y field on y-threshold for horizontal ordinal charts", () => {
    const { container } = render(
      <TooltipProvider>
        <BarChart
          data={data}
          categoryAccessor="category"
          valueAccessor="value"
          orientation="horizontal"
          valueExtent={[0, 100]}
          width={420}
          height={240}
          annotations={[{ type: "y-threshold", y: 60, label: "Mid", color: "#0284c7" }]}
        />
      </TooltipProvider>,
    )

    const lines = container.querySelectorAll('svg line[stroke="#0284c7"]')
    expect(lines).toHaveLength(1)
    const line = lines[0]
    expect(line.getAttribute("x1")).toBe(line.getAttribute("x2"))
    expect(Number(line.getAttribute("x1"))).toBeGreaterThan(0)
  })

  it("keeps y-threshold horizontal on vertical BarChart", () => {
    const { container } = render(
      <TooltipProvider>
        <BarChart
          data={data}
          categoryAccessor="category"
          valueAccessor="value"
          orientation="vertical"
          valueExtent={[0, 100]}
          width={420}
          height={240}
          annotations={[{ type: "y-threshold", value: 50, label: "Half", color: "#16a34a" }]}
        />
      </TooltipProvider>,
    )

    const lines = container.querySelectorAll('svg line[stroke="#16a34a"]')
    expect(lines).toHaveLength(1)
    const line = lines[0]
    expect(line.getAttribute("y1")).toBe(line.getAttribute("y2"))
    expect(Number(line.getAttribute("x1"))).toBe(0)
    expect(Number(line.getAttribute("x2"))).toBeGreaterThan(50)
  })
})
