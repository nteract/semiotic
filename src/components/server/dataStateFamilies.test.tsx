import { renderToStaticMarkup } from "react-dom/server"
import { BarChart } from "../charts/ordinal/BarChart"
import { StackedBarChart } from "../charts/ordinal/StackedBarChart"
import { GroupedBarChart } from "../charts/ordinal/GroupedBarChart"
import { SwimlaneChart } from "../charts/ordinal/SwimlaneChart"
import { preloadFillPatterns } from "../stream/fillPattern/runtime"
import { describe, expect, it } from "vitest"
import { renderChart } from "./renderToStaticSVG"

// One token, three looks per mark type. Every family goes through the same
// paint step, so each is checked here through the public server render.
const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml")
const all = (svg: string, selector: string) => Array.from(parse(svg).querySelectorAll(selector))
const patterned = (svg: string) => all(svg, "[data-semiotic-fill-pattern]")
const dashed = (svg: string) => all(svg, '[stroke-dasharray="4 4"]')
/** Markup with generated ids removed, for comparing two renders. */
const stable = (svg: string) => svg.replace(/\bid="[^"]*"/g, "").replace(/url\(#[^)]*\)/g, "url()")

const projected = [{ style: { dataState: "projected" as const } }]
const pending = [{ style: { dataState: "pending" as const } }]
const settled = [{ style: { dataState: "settled" as const } }]
/** Every cell opacity drawn inside pattern groups. */
const strengths = (svg: string) => new Set(patterned(svg).flatMap((group) =>
  Array.from(group.querySelectorAll("path")).map((path) => path.getAttribute("opacity") ?? "1")
))

const categories = [
  { category: "a", value: 30 },
  { category: "b", value: 80 },
  { category: "c", value: 55 }
]
const xy = [{ x: 1, y: 2 }, { x: 2, y: 5 }, { x: 3, y: 3 }, { x: 4, y: 6 }]
const stream = Array.from({ length: 8 }, (_unused, i) => ({ time: i * 1000, value: 3 + (i % 4) }))
const tree = { name: "root", children: [{ name: "a", value: 30 }, { name: "b", value: 50 }] }
const nodes = [{ id: "a" }, { id: "b" }, { id: "c" }]
const edges = [{ source: "a", target: "b", value: 4 }, { source: "b", target: "c", value: 2 }]
const square = {
  type: "Feature",
  properties: { id: "A", v: 5 },
  geometry: { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] }
}
const size = { width: 360, height: 240 }

/** Charts whose marks have an interior. */
const filled: Array<[string, Record<string, unknown>, number]> = [
  ["BarChart", { data: categories }, 3],
  ["TemporalHistogram", { data: stream, binSize: 2000 }, 4],
  ["PieChart", { data: categories }, 3],
  ["Treemap", { data: tree, valueAccessor: "value" }, 2],
  ["ChoroplethMap", { areas: [square], valueAccessor: (d: { properties: { v: number } }) => d.properties.v }, 1]
]

describe("dataState on filled marks (server / renderChart)", () => {
  it.each(filled)("%s draws a projection as a shaded grid under a dashed outline, in each mark's own color", (chart, props, marks) => {
    const svg = renderChart(chart as never, { ...size, ...props, styleRules: projected } as never)
    expect(patterned(svg).length).toBeGreaterThanOrEqual(marks)
    const outlines = dashed(svg)
    expect(outlines.length).toBeGreaterThanOrEqual(marks)
    for (const outline of outlines) {
      // The outline is the mark's color, and its interior is the cells alone.
      expect(outline.getAttribute("stroke")).toMatch(/^#|^rgb|^var/)
      expect(outline.getAttribute("fill")).toBe("none")
    }
  })

  it.each(filled)("%s draws pending data as a grid shaded upward, at rest", (chart, props, marks) => {
    const svg = renderChart(chart as never, { ...size, ...props, styleRules: pending } as never)
    expect(patterned(svg).length).toBeGreaterThanOrEqual(marks)
    // Full strength at the bottom, fainter rows above, in tenths.
    const levels = [...strengths(svg)].map(Number)
    expect(levels).toContain(1)
    expect(levels.length).toBeGreaterThan(1)
    for (const level of levels) expect(Math.round(level * 10) / 10).toBe(level)
    expect(dashed(svg)).toHaveLength(0)
  })

  it.each(filled)("%s draws settled data exactly as it does with no state", (chart, props) => {
    const plain = renderChart(chart as never, { ...size, ...props } as never)
    expect(stable(renderChart(chart as never, { ...size, ...props, styleRules: settled } as never))).toBe(stable(plain))
    // A later "settled" resets an earlier state.
    const reset = [...projected, ...settled]
    expect(stable(renderChart(chart as never, { ...size, ...props, styleRules: reset } as never))).toBe(stable(plain))
  })
})

describe("dataState on lines and points (server / renderChart)", () => {
  const linePaths = (svg: string) =>
    all(svg, "path").filter((path) => path.getAttribute("fill") === "none" && /^M[\d.,L-]+$/.test(path.getAttribute("d") ?? ""))

  it("dashes a projected line and fades a pending one", () => {
    const dashedLine = linePaths(renderChart("LineChart", { ...size, data: xy, styleRules: projected }))[0]
    expect(dashedLine.getAttribute("stroke-dasharray")).toBe("4 4")
    const faded = linePaths(renderChart("LineChart", { ...size, data: xy, styleRules: pending }))[0]
    expect(faded.getAttribute("stroke-opacity")).toBe("0.5")
    expect(faded.getAttribute("stroke-dasharray")).toBeNull()
  })

  it("draws projected points lightly filled under a dashed outline in their own color, pending points faint", () => {
    const plain = all(renderChart("Scatterplot", { ...size, data: xy }), "circle")
    const outlined = all(renderChart("Scatterplot", { ...size, data: xy, styleRules: projected }), "circle")
    expect(outlined).toHaveLength(plain.length)
    outlined.forEach((circle, i) => {
      expect(circle.getAttribute("fill")).toBe(plain[i].getAttribute("fill"))
      expect(circle.getAttribute("stroke")).toBe(plain[i].getAttribute("fill"))
      expect(circle.getAttribute("stroke-dasharray")).toBe("2 2")
      expect(Number(circle.getAttribute("fill-opacity"))).toBeCloseTo(Number(plain[i].getAttribute("fill-opacity") ?? 1) * 0.2)
      expect(circle.getAttribute("r")).toBe(plain[i].getAttribute("r"))
    })
    const faint = all(renderChart("Scatterplot", { ...size, data: xy, styleRules: pending }), "circle")
    faint.forEach((circle, i) => {
      expect(circle.getAttribute("fill")).toBe(plain[i].getAttribute("fill"))
      expect(circle.getAttribute("r")).toBe(plain[i].getAttribute("r"))
      expect(Number(circle.getAttribute("fill-opacity"))).toBeCloseTo(Number(plain[i].getAttribute("fill-opacity") ?? 1) * 0.5)
    })
  })

  it("draws an area's fill as cells and its line dashed", () => {
    const svg = renderChart("AreaChart", { ...size, data: xy, styleRules: projected })
    expect(patterned(svg)).toHaveLength(1)
    expect(dashed(svg).length).toBeGreaterThanOrEqual(1)
  })

  it("leaves settled lines and points as they are", () => {
    for (const chart of ["LineChart", "Scatterplot", "AreaChart"] as const) {
      const plain = renderChart(chart, { ...size, data: xy })
      expect(stable(renderChart(chart, { ...size, data: xy, styleRules: settled }))).toBe(stable(plain))
    }
  })
})

describe("dataState with other style keys (server / renderChart)", () => {
  const bars = (rules: unknown[]) => renderChart("BarChart", { ...size, data: categories, styleRules: rules } as never)

  it("marks only the data a rule matches", () => {
    const svg = bars([{ when: { field: "category", eq: "c" }, style: { dataState: "projected" } }])
    expect(patterned(svg)).toHaveLength(1)
    expect(dashed(svg)).toHaveLength(1)
  })

  it("keeps a dash, stroke or width the rules set themselves", () => {
    const svg = bars([{ style: { dataState: "projected", strokeDasharray: "2 2", stroke: "#111111", strokeWidth: 3 } }])
    expect(dashed(svg)).toHaveLength(0)
    const own = all(svg, '[stroke-dasharray="2 2"]')
    expect(own).toHaveLength(3)
    for (const outline of own) {
      expect(outline.getAttribute("stroke")).toBe("#111111")
      expect(outline.getAttribute("stroke-width")).toBe("3")
    }
  })

  it("lets a rule drop the outline and keep the cells", () => {
    const svg = bars([{ style: { dataState: "projected", stroke: "none" } }])
    expect(patterned(svg)).toHaveLength(3)
    expect(all(svg, "rect").filter((rect) => rect.getAttribute("stroke") === "#111111")).toHaveLength(0)
    for (const group of patterned(svg)) expect(group.previousElementSibling?.getAttribute("stroke") ?? "none").toBe("none")
  })

  it("draws the state in a color the same rule sets", () => {
    const svg = bars([{ style: { dataState: "projected", fill: "#db2777" } }])
    for (const outline of dashed(svg)) expect(outline.getAttribute("stroke")).toBe("#db2777")
    for (const group of patterned(svg)) expect(group.querySelector("path")?.getAttribute("stroke")).toBe("#db2777")
  })

  it("keeps a texture the rules name over the state's own", () => {
    const svg = bars([{ style: { dataState: "pending", fillPattern: "grid" } }])
    // The plain grid: one strength, no shade.
    expect([...strengths(svg)]).toEqual(["1"])
  })

  it("draws nothing new on a mark with no look", () => {
    const candles = [
      { date: 1, open: 5, high: 8, low: 4, close: 7 },
      { date: 2, open: 7, high: 9, low: 6, close: 6 }
    ]
    const config = { ...size, data: candles, xAccessor: "date" }
    const plain = renderChart("CandlestickChart", config)
    const stated = renderChart("CandlestickChart", { ...config, styleRules: projected })
    expect(stable(stated)).toBe(stable(plain))
    expect(stated).not.toMatch(/data-?state/i)
  })
})

describe("dataState on network and flow charts (server / renderChart)", () => {
  it.each(["ForceDirectedGraph", "ChordDiagram", "SankeyDiagram"] as const)("%s nodes take the projected look", (chart) => {
    const svg = renderChart(chart, { ...size, nodes, edges, nodeSize: 16, styleRules: projected })
    expect(dashed(svg).length).toBeGreaterThanOrEqual(nodes.length)
    expect(patterned(svg).length).toBeGreaterThanOrEqual(1)
  })
})

describe("a theme's looks (server / renderChart)", () => {
  /** A look unrelated to the defaults, standing in for a consumer's own design. */
  const theme = {
    dataStates: {
      projected: {
        fill: { fillPattern: { cell: "triangle", pitch: 8, size: 6 }, fillOpacity: 0, stroke: "mark", strokeWidth: 2, strokeDasharray: "1 3" },
        line: { strokeOpacity: 0.25 }
      }
    }
  } as const
  const custom = (svg: string) => all(svg, '[stroke-dasharray="1 3"]')

  it.each(filled)("%s draws the theme's projected look instead of the default", (chart, props, marks) => {
    const svg = renderChart(chart as never, { ...size, ...props, styleRules: projected, theme } as never)
    expect(custom(svg).length).toBeGreaterThanOrEqual(marks)
    expect(dashed(svg)).toHaveLength(0)
    // Triangles repeat through a pattern tile.
    expect(svg).toContain("<pattern")
  })

  it("keeps the defaults for the states and mark types the theme leaves out", () => {
    const svg = renderChart("BarChart", { ...size, data: categories, styleRules: pending, theme } as never)
    expect([...strengths(svg)].map(Number)).toContain(1)
    expect(strengths(svg).size).toBeGreaterThan(1)
    const line = renderChart("LineChart", { ...size, data: xy, styleRules: projected, theme } as never)
    expect(line).toContain('stroke-opacity="0.25"')
    expect(line).not.toContain('stroke-dasharray="4 4"')
  })

  it.each(["ForceDirectedGraph", "SankeyDiagram"] as const)("%s nodes take the theme's look", (chart) => {
    const svg = renderChart(chart, { ...size, nodes, edges, nodeSize: 16, styleRules: projected, theme } as never)
    expect(custom(svg).length).toBeGreaterThanOrEqual(nodes.length)
  })
})

describe("gradient data-state fills", () => {
  const colorStops = [{ offset: 0, color: "#3366cc" }, { offset: 1, color: "#99bbee" }]
  it.each([{ topOpacity: 0.8, bottomOpacity: 0.05 }, { colorStops }])("scales an area gradient beneath each state's texture", gradientFill => {
    const svg = renderChart("AreaChart", {
      data: xy, gradientFill, ...size, styleRules: [
        { when: { axis: "x", gt: 2 }, style: { dataState: "pending" } },
        { when: { axis: "x", gt: 3 }, style: { dataState: "projected" } }
      ]
    })
    const fills = all(svg, 'use[fill^="url("]')
    expect(fills.map(mark => mark.getAttribute("fill-opacity"))).toEqual([null, "0.3", "0"])
    for (const mark of fills) {
      const gradient = parse(svg).getElementById(mark.getAttribute("fill")!.slice(5, -1))!
      const colors = Array.from(gradient.querySelectorAll("stop"), stop => stop.getAttribute("stop-color"))
      expect(colors).toEqual("colorStops" in gradientFill ? ["#3366cc", "#99bbee"] : ["#007bff", "#007bff"])
    }
    expect(patterned(svg)).toHaveLength(2)
  })

  it.each(["BarChart", "StackedBarChart", "GroupedBarChart", "SwimlaneChart"] as const)(
    "%s preserves caller piece fills in state textures and outlines",
    async component => {
      await preloadFillPatterns()
      const color = "#b32480"
      const data = categories.map(row => ({ ...row, series: "one" }))
      const props = {
        data, ...size,
        stackBy: "series" as const, groupBy: "series" as const, subcategoryAccessor: "series" as const,
        gradientFill: { colorStops },
        styleRules: [...projected, { when: { gt: 60 }, style: { fill: "#119955" } }]
      }
      const Chart = { BarChart, StackedBarChart, GroupedBarChart, SwimlaneChart }[component]
      const frameProps = { pieceStyle: () => ({ fill: color }) }
      const outputs = [
        renderChart(component, { ...props, frameProps }),
        renderChart(component, { ...props, frameProps: { pieceStyle: { fill: color } } }),
        renderToStaticMarkup(<Chart {...props} frameProps={frameProps} />)
      ]
      for (const svg of outputs) {
        const doc = new DOMParser().parseFromString(svg, "text/html")
        const outlines = [...doc.querySelectorAll('[stroke-dasharray="4 4"]')]
        const cells = [...doc.querySelectorAll('[data-semiotic-fill-pattern] path')]
        expect(outlines).toHaveLength(data.length)
        expect(cells.length).toBeGreaterThan(0)
        expect(new Set([...outlines, ...cells].map(mark => mark.getAttribute("stroke")))).toEqual(new Set([color]))
      }
    }
  )

  it.each(["BarChart", "StackedBarChart", "GroupedBarChart"] as const)("%s colors state outlines and cells from the first stop or explicit rule fill", chart => {
    for (const fill of [undefined, "#b32480"]) {
      const svg = renderChart(chart, {
        data: categories, ...size, stackBy: "category", groupBy: "category", gradientFill: { colorStops },
        styleRules: [{ style: { dataState: "projected", ...(fill && { fill }) } }]
      })
      expect(dashed(svg)).toHaveLength(3)
      expect(patterned(svg)).toHaveLength(3)
      for (const mark of [...dashed(svg), ...patterned(svg).map(g => g.querySelector("path")!)]) {
        expect(mark.getAttribute("stroke")).toBe(fill ?? "#3366cc")
      }
    }
  })
})
