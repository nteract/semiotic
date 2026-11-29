import { describe, expect, it } from "vitest"
import { renderChart } from "./renderToStaticSVG"

// On a horizontal bar chart the value axis runs left to right, so a
// `y-threshold` (a threshold on the value) is a vertical line. It is drawn by
// the same component as every other threshold, so the same label fields apply.
const data = [
  { category: "a", value: 30 },
  { category: "b", value: 80 },
  { category: "c", value: 55 }
]
const render = (annotation: Record<string, unknown>) =>
  renderChart("BarChart", {
    data,
    orientation: "horizontal",
    width: 420,
    height: 240,
    rExtent: [0, 100],
    annotations: [{ type: "y-threshold", value: 20, label: "cap", color: "#dc2626", ...annotation }]
  })
const line = (svg: string) => /<line x1="([\d.]+)" y1="(-?[\d.]+)" x2="([\d.]+)" y2="([\d.]+)"[^>]*stroke="#dc2626"/.exec(svg)!

describe("y-threshold on a horizontal ordinal chart in static SVG", () => {
  it("draws a vertical line with its label beside it at the top", () => {
    const svg = render({})
    const [, x1, y1, x2] = line(svg)
    expect(x1).toBe(x2)
    expect(Number(y1)).toBe(0)
    expect(svg).toMatch(new RegExp(`<text[^>]* x="${Number(x1) + 4}"[^>]* y="16"[^>]*>cap<`))
  })

  it("keeps the label inside the plot when the line is near the right edge", () => {
    const svg = render({ value: 95 })
    const x = Number(line(svg)[1])
    expect(svg).toMatch(new RegExp(`<text[^>]* x="${x - 4}"[^>]*text-anchor="end"[^>]*>cap<`))
  })

  it("moves an end label above the plot and raises the line to meet it", () => {
    const svg = render({ labelPosition: "end" })
    expect(Number(line(svg)[2])).toBe(-8)
    expect(svg).toMatch(/<text[^>]* y="-22"[^>]*text-anchor="middle"[^>]*>cap</)
  })

  it("draws a tag in the line's color, and honors labelFontSize", () => {
    const svg = render({ labelPosition: "end", labelBackground: "tag", labelFontSize: 10 })
    expect(svg).toMatch(/<rect[^>]* fill="#dc2626"/)
    expect(svg).toMatch(/<text[^>]* font-size="10"[^>]*>cap</)
  })

  it("places the label at the bottom when asked", () => {
    const svg = render({ labelPosition: "bottom" })
    const y = Number(/<text[^>]* y="([\d.]+)"[^>]*>cap</.exec(svg)![1])
    expect(y).toBeGreaterThan(100)
  })
})
