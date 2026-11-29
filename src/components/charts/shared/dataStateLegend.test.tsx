import * as React from "react"
import { render, fireEvent } from "@testing-library/react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import Legend from "../../Legend"
import { renderChart } from "../../server/renderToStaticSVG"
import type { LegendGroup } from "../../types/legendTypes"
import { composeLegendConfigs } from "../../types/legendTypes"
import { dataStateLegend } from "./dataStateLegend"

const swatches = (options?: Parameters<typeof dataStateLegend>[0]) => {
  const group = dataStateLegend(options).legendGroups[0]
  return group.items.map((item) =>
    renderToStaticMarkup(<svg>{(group.type as (item: (typeof group.items)[number]) => React.ReactElement)(item)}</svg>)
  )
}

describe("dataStateLegend", () => {
  it("lists every state in order, with plain labels", () => {
    const group = dataStateLegend().legendGroups[0]
    expect(group.items.map((item) => item.label)).toEqual(["Settled", "Pending", "Projected"])
    expect(group.label).toBe("")
  })

  it("takes a subset, custom labels and a heading", () => {
    const group = dataStateLegend({
      states: ["settled", "projected"],
      labels: { settled: "Measured", projected: "Estimate" },
      label: "Data"
    }).legendGroups[0]
    expect(group.items.map((item) => item.label)).toEqual(["Measured", "Estimate"])
    expect(group.label).toBe("Data")
  })

  it("drops a state it does not know", () => {
    expect(dataStateLegend({ states: ["settled", "guess" as never] }).legendGroups[0].items).toHaveLength(1)
  })

  it("draws filled swatches the way filled marks draw each state", () => {
    const [settled, pending, projected] = swatches({ color: "#3366ff" })
    expect(settled).toContain('<rect width="16" height="16" fill="#3366ff"')
    // Pending: a 4 by 4 grid of squares, one row per shade, faint at the top.
    expect(pending.match(/<path/g)).toHaveLength(4)
    expect((pending.match(/h3v3h-3z/g) ?? []).length).toBe(16)
    expect(pending).toContain('opacity="0.35"')
    expect(pending).toContain('opacity="1"')
    // Projected: the same grid under a dashed outline.
    expect((projected.match(/h3v3h-3z/g) ?? []).length).toBe(16)
    expect(projected).toContain('stroke-dasharray="4 4"')
  })

  it("draws line and point swatches for those marks", () => {
    const lines = swatches({ mark: "line", color: "#3366ff" })
    expect(lines[0]).not.toContain("stroke-dasharray")
    expect(lines[1]).toContain('stroke-opacity="0.5"')
    expect(lines[2]).toContain('stroke-dasharray="4 4"')
    const points = swatches({ mark: "point", color: "#3366ff" })
    expect(points[0]).toContain('fill="#3366ff"')
    expect(points[1]).toContain('fill-opacity="0.5"')
    expect(points[2]).toContain('fill-opacity="0.2"')
    expect(points[2]).toContain('stroke-dasharray="2 2"')
    expect(points[2]).toContain('stroke="#3366ff"')
  })

  it("draws a state's swatch through a caller's function when given one", () => {
    const seen: unknown[] = []
    const [settled, pending] = swatches({
      color: "#3366ff",
      mark: "point",
      swatches: {
        pending: (context) => {
          seen.push(context)
          return <polygon points="0,16 8,0 16,16" fill={context.color} />
        }
      }
    })
    expect(pending).toContain('<polygon points="0,16 8,0 16,16" fill="#3366ff"')
    expect(seen).toEqual([{ state: "pending", mark: "point", color: "#3366ff", size: 16 }])
    // The others keep the defaults.
    expect(settled).toContain("<circle")
  })

  it("uses the theme's text color unless given one", () => {
    expect(swatches()[0]).toContain("var(--semiotic-text, #333)")
  })

  it("follows a chart's own categories when composed", () => {
    const own: LegendGroup = { label: "Series", items: [{ label: "a", color: "red" }], styleFn: () => ({}) }
    const composed = composeLegendConfigs({ legendGroups: [own] }, dataStateLegend()) as { legendGroups: LegendGroup[] }
    expect(composed.legendGroups.map((group) => group.items.length)).toEqual([1, 3])
  })
})

describe("a legend group that names no category", () => {
  const series: LegendGroup = {
    label: "Series",
    items: [{ label: "North", color: "red" }, { label: "South", color: "blue" }],
    styleFn: (item) => ({ fill: item.color })
  }
  const mount = (handlers: { click?: () => void; hover?: () => void } = {}) =>
    render(
      <svg>
        <Legend
          legendGroups={[series, ...dataStateLegend().legendGroups]}
          customClickBehavior={handlers.click}
          customHoverBehavior={handlers.hover}
          highlightedCategory="North"
          width={200}
        />
      </svg>
    )
  const item = (container: HTMLElement, label: string) =>
    container.querySelector(`g[aria-label="${label}"]`) as SVGGElement

  it("takes no clicks, hover or keyboard focus, while the chart's own items still do", () => {
    const click = vi.fn()
    const hover = vi.fn()
    const { container } = mount({ click, hover })
    fireEvent.click(item(container, "Projected"))
    fireEvent.mouseEnter(item(container, "Projected"))
    expect(click).not.toHaveBeenCalled()
    expect(hover).not.toHaveBeenCalled()
    expect(item(container, "Projected").getAttribute("tabindex")).toBeNull()
    expect(item(container, "Projected").getAttribute("role")).toBeNull()

    fireEvent.click(item(container, "South"))
    expect(click).toHaveBeenCalledTimes(1)
    expect(item(container, "South").getAttribute("role")).toBe("option")
  })

  it("is not dimmed when a series is highlighted", () => {
    const { container } = mount({ hover: vi.fn() })
    expect(item(container, "South").style.opacity).not.toBe("1")
    expect(item(container, "Projected").style.opacity).toBe("1")
    expect(item(container, "Pending").style.opacity).toBe("1")
  })
})

describe("the key in a rendered chart", () => {
  it("draws after the chart's own legend on the server", () => {
    const svg = renderChart("LineChart", {
      data: [1, 2, 3, 4].flatMap((x) => [{ x, y: x, series: "a" }, { x, y: 5 - x, series: "b" }]),
      lineBy: "series",
      colorBy: "series",
      width: 480,
      height: 260,
      legend: dataStateLegend({ states: ["settled", "projected"], mark: "line" })
    })
    const order = ["a", "b", "Settled", "Projected"].map((label) => svg.indexOf(`>${label}<`))
    expect(order.every((index) => index > 0)).toBe(true)
    expect([...order].sort((x, y) => x - y)).toEqual(order)
    expect(svg).toContain('stroke-dasharray="4 4"')
  })
})
