import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { LineChart } from "../charts/xy/LineChart"
import { renderChart } from "./renderToStaticSVG"

// The headline use of a data state on a line: one series, measured up to
// "now" and projected after it. A rule on the x axis splits the series there.
const data = [1, 2, 3, 4, 5, 6].flatMap((x) => [
  { x, y: x * 2, series: "a" },
  { x, y: 12 - x, series: "b" }
])
const props = {
  data,
  lineBy: "series" as const,
  colorBy: "series" as const,
  width: 420,
  height: 240,
  styleRules: [{ when: { axis: "x" as const, gte: 4 }, style: { dataState: "projected" as const } }]
}
const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml")
const seriesPaths = (svg: string) =>
  Array.from(parse(svg).querySelectorAll("path[clip-path]")).filter((path) => path.getAttribute("fill") === "none")

describe("LineChart splits a series where an x-axis rule changes its answer", () => {
  it.each([
    ["renderChart", () => renderChart("LineChart", props)],
    ["React server render", () => renderToStaticMarkup(<LineChart {...props} />)]
  ])("draws each series solid before the cut and dashed after it (%s)", (_name, render) => {
    const paths = seriesPaths(render())
    // Two series, two parts each.
    expect(paths).toHaveLength(4)
    const dashed = paths.filter((path) => path.getAttribute("stroke-dasharray") === "4 4")
    const solid = paths.filter((path) => !path.getAttribute("stroke-dasharray"))
    expect(dashed).toHaveLength(2)
    expect(solid).toHaveLength(2)
    // Each series keeps its own color on both sides of the cut.
    expect(new Set(dashed.map((path) => path.getAttribute("stroke")))).toEqual(
      new Set(solid.map((path) => path.getAttribute("stroke")))
    )
    expect(new Set(solid.map((path) => path.getAttribute("stroke"))).size).toBe(2)
  })

  it("leaves the series whole when no rule names an x position", () => {
    const svg = renderChart("LineChart", { ...props, styleRules: [{ style: { dataState: "projected" } }] })
    expect(seriesPaths(svg)).toHaveLength(0)
    expect(parse(svg).querySelectorAll('path[stroke-dasharray="4 4"]')).toHaveLength(2)
  })

  it("reports each series once in the render evidence and the legend", () => {
    const split = renderChart("LineChart", props)
    const whole = renderChart("LineChart", { ...props, styleRules: undefined })
    const legendItems = (svg: string) => (svg.match(/class="[^"]*legend-item/g) ?? []).length
    expect(legendItems(split)).toBe(legendItems(whole))
  })

  it("does not split a series styled by a forecast", () => {
    const svg = renderChart("LineChart", {
      ...props,
      lineBy: undefined,
      colorBy: undefined,
      data: data.filter((row) => row.series === "a"),
      forecast: { trainEnd: 4 }
    })
    expect(seriesPaths(svg)).toHaveLength(0)
  })
})
