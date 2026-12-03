import React from "react"
import { render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { setupCanvasMock } from "../../../test-utils/canvasMock"
import { CategoryColorProvider } from "../../CategoryColors"
import { renderChartWithEvidence } from "../../server/renderToStaticSVG"
import { BumpChart } from "./BumpChart"

const series = ["s1", "s2", "s3"]
const values = [[30, 10, 20], [10, 30, 10], [20, 20, 30]]
const palette = ["#ff0000", "#00ff00", "#0000ff"]
const props = {
  data: [0, 1, 2].flatMap(x => series.map((series, i) => ({ x, series, value: values[i][x] }))),
  yAccessor: "value", lineBy: "series", colorBy: "series",
  showLegend: true, legendPosition: "bottom", showPoints: true,
  width: 320, height: 200,
} as const

// React sets the swatch's CSS fill, while the static SVG writes a presentation attribute.
function cssColor(value?: string | null) {
  const style = document.createElement("span").style
  style.color = value ?? ""
  return style.color
}

function expectSeriesColors(root: ParentNode, colors: string[]) {
  const swatches = root.querySelectorAll(".semiotic-legend text, .legend-item text")
  const labels = root.querySelectorAll(".semiotic-bump-label")
  expect(Array.from(swatches, el => el.textContent)).toEqual(["s1", "s3", "s2"])
  expect(labels).toHaveLength(series.length)
  for (const [i, name] of series.entries()) {
    const label = Array.from(labels).find(el => el.textContent === name)
    const item = Array.from(swatches).find(el => el.textContent === name)
    const rect = item?.parentElement?.querySelector<SVGRectElement>("rect:not(.semiotic-legend-focus-ring)")
    expect(cssColor(rect?.getAttribute("fill") ?? rect?.style.fill)).toBe(cssColor(colors[i]))
    expect(label?.getAttribute("fill")).toBe(colors[i])
  }
}

describe("BumpChart series colors", () => {
  let restore: () => void
  beforeEach(() => { restore = setupCanvasMock() })
  afterEach(() => restore())

  it.each([false, true])("uses first-appearance colors for marks and rank-ordered swatches (ribbon=%s)", async ribbon => {
    const options = { ...props, colorScheme: palette, ribbon }
    const view = render(<BumpChart {...options} />)
    await waitFor(() => expectSeriesColors(view.container, palette))

    const { svg, evidence } = renderChartWithEvidence("BumpChart", options)
    expect(evidence.markCountByType.area).toBe(3)
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    expectSeriesColors(doc, palette)
    // Each trajectory is followed by its three point marks in the exported scene.
    const points = Array.from(doc.querySelectorAll("circle"))
    expect(points.map(p => p.getAttribute("fill"))).toEqual(palette.flatMap(color => [color, color, color]))
    expect(points.filter((_, i) => i % 3 === 0).map(p => p.previousElementSibling?.getAttribute("fill"))).toEqual(palette)
  })

  it("honors a frame palette and explicit provider colors in the live legend and marks", async () => {
    const options = { ...props, colorScheme: ["pink"], frameProps: { colorScheme: palette } }
    const view = render(<CategoryColorProvider colors={{ s2: "#ab1285" }}><BumpChart {...options} /></CategoryColorProvider>)
    await waitFor(() => expectSeriesColors(view.container, [palette[0], "#ab1285", palette[2]]))
    const { svg } = renderChartWithEvidence("BumpChart", options)
    expectSeriesColors(new DOMParser().parseFromString(svg, "image/svg+xml"), palette)
  })
})
