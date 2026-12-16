// @vitest-environment node
import { describe, expect, it } from "vitest"
import * as React from "react"
import * as ReactDOMServer from "react-dom/server"

import { Treemap } from "../charts/network/Treemap"
import type { Datum } from "../charts/shared/datumTypes"
import { renderChart } from "./renderToStaticSVG"

const tree: Datum = {
  name: "root",
  children: [
    { name: "A", children: [{ name: "A1", value: 10 }, { name: "A2", value: 6 }] },
    { name: "B", children: [{ name: "B1", value: 8 }, { name: "B2", value: 12 }] }
  ]
}
const icon = () => ({ paths: ["M0 0h24v24H0z"], color: "#123456" })
const props = { data: tree, childrenAccessor: "children", valueAccessor: "value", nodeIdAccessor: "name", width: 400, height: 300, nodeIcon: icon }
const icons = (svg: string) => (svg.match(/data-mark-icon/g) ?? []).length

describe("treemap icons", () => {
  it("paints one icon per leaf in the component SSR and in renderChart", () => {
    const component = ReactDOMServer.renderToStaticMarkup(<Treemap {...props} />)
    const markup = renderChart("Treemap", props)
    expect(icons(component)).toBe(4)
    expect(icons(markup)).toBe(4)
    expect(markup).toContain('fill="#123456"')
  })

  it("applies the same hierarchy label accessor by default and honors explicit hiding", () => {
    for (const chart of ["Treemap", "CirclePack", "TreeDiagram"]) {
      const options = { data: tree, width: 600, height: 400, nodeLabel: () => "custom label" }
      expect(renderChart(chart, options)).toContain("custom label")
      expect(renderChart(chart, { ...options, showLabels: false })).not.toContain("custom label")
    }
  })

  it("uses the frame legend instead of composing it with either chart group", () => {
    const legend = (label: string) => ({
      legendGroups: [{
        type: "fill" as const, label: "", styleFn: () => ({ fill: "#369" }),
        items: [{ label, color: "#369" }]
      }]
    })
    const options = { ...props, width: 700, showLabels: false, colorBy: "name", legend: legend("Extra") }
    const composed = renderChart("Treemap", options)
    expect(composed).toContain(">A1<")
    expect(composed).toContain(">Extra<")
    const replaced = renderChart("Treemap", { ...options, frameProps: { legend: legend("Manual") } })
    expect(replaced).toContain(">Manual<")
    expect(replaced).not.toContain(">Extra<")
    expect(replaced).not.toContain(">A1<")
  })

  it("lays icons on the leaves' tops in perspective", () => {
    const markup = renderChart("Treemap", { ...props, perspective: { type: "isometric", marks: "extrude", extrude: "value" } })
    expect(icons(markup)).toBe(4)
    expect(markup).toMatch(/data-mark-icon[^>]*transform="matrix\(/)
  })
})
