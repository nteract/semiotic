import { describe, it, expect, vi } from "vitest"
import { renderChart } from "./renderToStaticSVG"
import { fillPatternSeeds } from "../../../consumer-contracts/fill-pattern-seeds"

const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml")
const patternGroups = (svg: string) =>
  Array.from(parse(svg).querySelectorAll("[data-semiotic-fill-pattern]"))
/** The color the cells of each patterned mark are drawn in. */
const cellColors = (svg: string) =>
  patternGroups(svg).map((group) => group.querySelector("path")?.getAttribute("stroke"))

/** Clip paths that split a series; the plot's own clip is not one of them. */
const seriesClips = (svg: string) =>
  Array.from(parse(svg).querySelectorAll("clipPath")).filter(
    (clip) => !clip.getAttribute("id")?.endsWith("plot-clip")
  )

const grid = { fillPattern: "grid" as const }
const square = {
  type: "Feature",
  properties: { id: "A", v: 5, status: "review" },
  geometry: {
    type: "Polygon",
    coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]
  }
}

describe("fillPattern across families (server / renderChart)", () => {
  it("BarChart — a rule keeps the bar's own color and lays it down as cells", () => {
    const svg = renderChart("BarChart", {
      data: [
        { month: "Apr", value: 46 },
        { month: "May", value: 49 },
        { month: "Jun", value: 63, projected: true }
      ],
      categoryAccessor: "month",
      valueAccessor: "value",
      color: "#3366ff",
      styleRules: [
        { when: { field: "projected", eq: true }, style: { ...grid, stroke: "#3366ff", strokeDasharray: "4 3" } }
      ]
    })
    expect(patternGroups(svg).length).toBe(1)
    expect(cellColors(svg)).toEqual(["#3366ff"])
    const rects = Array.from(parse(svg).querySelectorAll("rect")).filter(
      (rect) => rect.getAttribute("stroke-dasharray") === "4 3"
    )
    // The projected bar is an outline; the two actual bars stay solid.
    expect(rects.map((rect) => rect.getAttribute("fill"))).toEqual(["none"])
    expect(svg.match(/fill="#3366ff"/g)?.length).toBe(2)
  })

  it("StackedBarChart — each patterned piece takes its series color", () => {
    const svg = renderChart("StackedBarChart", {
      data: [
        { month: "May", series: "a", value: 30 },
        { month: "May", series: "b", value: 20, projected: true },
        { month: "Jun", series: "a", value: 35, projected: true },
        { month: "Jun", series: "b", value: 25, projected: true }
      ],
      categoryAccessor: "month",
      stackBy: "series",
      valueAccessor: "value",
      colorScheme: { a: "#3366ff", b: "#255f7d" },
      styleRules: [{ when: { field: "projected", eq: true }, style: grid }]
    })
    expect(cellColors(svg).sort()).toEqual(["#255f7d", "#255f7d", "#3366ff"])
  })

  it("a later rule switches a pattern off with \"none\"", () => {
    const svg = renderChart("BarChart", {
      data: [{ month: "Apr", value: 46 }, { month: "May", value: 49 }],
      categoryAccessor: "month",
      valueAccessor: "value",
      styleRules: [
        { style: grid },
        { when: { field: "month", eq: "May" }, style: { fillPattern: "none" } }
      ]
    })
    expect(patternGroups(svg).length).toBe(1)
  })

  it("PieChart and DonutChart — wedges hold cells inside their arcs", () => {
    for (const chart of ["PieChart", "DonutChart"] as const) {
      const svg = renderChart(chart, {
        data: [
          { category: "A", value: 40 },
          { category: "B", value: 35 },
          { category: "C", value: 25 }
        ],
        categoryAccessor: "category",
        valueAccessor: "value",
        colorScheme: { A: "#111111", B: "#222222", C: "#333333" },
        styleRules: [{ when: { field: "category", eq: "B" }, style: grid }]
      })
      expect(cellColors(svg)).toEqual(["#222222"])
    }
  })

  it("Scatterplot — points hold cells too", () => {
    const svg = renderChart("Scatterplot", {
      data: [{ x: 1, y: 1 }, { x: 2, y: 2 }],
      xAccessor: "x",
      yAccessor: "y",
      pointRadius: 14,
      color: "#3366ff",
      styleRules: [{ when: { axis: "x", gt: 1 }, style: grid }]
    })
    expect(cellColors(svg)).toEqual(["#3366ff"])
  })

  it("AreaChart — a whole series, on the shared plot lattice", () => {
    const svg = renderChart("AreaChart", {
      data: [{ x: 0, y: 10 }, { x: 1, y: 30 }, { x: 2, y: 20 }],
      xAccessor: "x",
      yAccessor: "y",
      color: "#3366ff",
      styleRules: [{ style: { ...grid, strokeDasharray: "6 4" } }]
    })
    expect(cellColors(svg)).toEqual(["#3366ff"])
    expect(svg).toContain('stroke-dasharray="6 4"')
  })

  it("Network — force nodes, chord arcs, sankey nodes and treemap cells", () => {
    const nodes = [{ id: "a", kind: "db" }, { id: "b", kind: "svc" }, { id: "c", kind: "svc" }]
    const edges = [{ source: "a", target: "b", value: 3 }, { source: "b", target: "c", value: 2 }]
    const rule = [{ when: { field: "kind", eq: "db" }, style: grid }]
    for (const chart of ["ForceDirectedGraph", "ChordDiagram", "SankeyDiagram"] as const) {
      const svg = renderChart(chart, { nodes, edges, nodeSize: 16, styleRules: rule })
      expect(patternGroups(svg).length, chart).toBe(1)
    }
    const treemap = renderChart("Treemap", {
      data: {
        name: "root",
        children: [{ name: "Alpha", value: 20, status: "alert" }, { name: "Beta", value: 12, status: "ok" }]
      },
      valueAccessor: "value",
      styleRules: [{ when: { field: "status", eq: "alert" }, style: grid }]
    })
    expect(patternGroups(treemap).length).toBe(1)
  })

  it("Geo ChoroplethMap — a flagged feature", () => {
    const svg = renderChart("ChoroplethMap", {
      areas: [square],
      valueAccessor: (d: { properties: { v: number } }) => d.properties.v,
      styleRules: [{ when: (d: { properties?: { status?: string } }) => d.properties?.status === "review", style: grid }]
    })
    expect(patternGroups(svg).length).toBe(1)
  })

  it("Physics GaltonBoardChart — balls over a threshold", () => {
    const svg = renderChart("GaltonBoardChart", {
      data: [{ value: 2 }, { value: 14 }],
      valueAccessor: "value",
      styleRules: [{ when: { gte: 10 }, style: { fillPattern: { pitch: 3, size: 1.5 } } }]
    })
    expect(patternGroups(svg).length).toBe(1)
  })

  it("thins coverage across a mark with a density ramp", () => {
    const render = (density: unknown) =>
      renderChart("BarChart", {
        data: [{ month: "Jun", value: 60 }],
        categoryAccessor: "month",
        valueAccessor: "value",
        styleRules: [{ style: { fillPattern: { density } } }]
      })
    const cells = (svg: string) =>
      (patternGroups(svg)[0].querySelector("path")!.getAttribute("d")!.match(/M/g) ?? []).length
    const ys = (svg: string) =>
      Array.from(patternGroups(svg)[0].querySelector("path")!.getAttribute("d")!.matchAll(/M[\d.]+ ([\d.]+)/g))
        .map((match) => Number(match[1]))
    const ramp = render({ from: 1, to: 0.1 })
    const half = render(0.5)
    // Thinned patterns draw one segment per kept cell.
    expect(cells(ramp)).toBeGreaterThan(100)
    const sorted = ys(ramp).sort((a, b) => a - b)
    const middle = sorted[Math.floor(sorted.length / 2)]
    const span = [sorted[0], sorted[sorted.length - 1]]
    // More than half of the kept cells sit in the lower half of the bar.
    expect(middle).toBeGreaterThan((span[0] + span[1]) / 2)
    expect(cells(half)).toBeLessThan(cells(render({ from: 1, to: 0.99 })))
  })

  it("tints the backdrop under the cells", () => {
    const svg = renderChart("BarChart", {
      data: [{ month: "Jun", value: 60 }],
      categoryAccessor: "month",
      valueAccessor: "value",
      color: "#3366ff",
      styleRules: [{ style: { fillPattern: { backgroundOpacity: 0.08 } } }]
    })
    const bar = Array.from(parse(svg).querySelectorAll("rect")).find(
      (rect) => rect.getAttribute("fill") === "#3366ff"
    )
    expect(bar?.getAttribute("fill-opacity")).toBe("0.08")
    expect(cellColors(svg)).toEqual(["#3366ff"])
  })

  it("tints each mark with its own dot color, and `background` picks another", () => {
    const tints = (svg: string) =>
      patternGroups(svg).map((group) => {
        const backdrop = group.previousElementSibling
        return [backdrop?.getAttribute("fill"), backdrop?.getAttribute("fill-opacity")]
      })
    const render = (fillPattern: object) =>
      renderChart("BarChart", {
        data: [{ team: "a", value: 40 }, { team: "b", value: 60 }],
        categoryAccessor: "team",
        valueAccessor: "value",
        colorBy: "team",
        colorScheme: { a: "#3366ff", b: "#b5446e" },
        styleRules: [{ style: { fillPattern } }]
      })

    // A quarter-strength fill of each bar's color, under cells of that color.
    const quarter = render({ backgroundOpacity: 0.25 })
    expect(cellColors(quarter)).toEqual(["#3366ff", "#b5446e"])
    expect(tints(quarter)).toEqual([["#3366ff", "0.25"], ["#b5446e", "0.25"]])

    // Recolored cells keep the mark's tint by default; `background` changes it.
    const recolored = render({ color: "#161616", backgroundOpacity: 0.25 })
    expect(cellColors(recolored)).toEqual(["#161616", "#161616"])
    expect(tints(recolored)).toEqual([["#3366ff", "0.25"], ["#b5446e", "0.25"]])
    const matched = render({ color: "#161616", background: "#161616", backgroundOpacity: 0.25 })
    expect(tints(matched)).toEqual([["#161616", "0.25"], ["#161616", "0.25"]])
  })

  it("fills cells with a pictogram", () => {
    const svg = renderChart("BarChart", {
      data: [{ month: "Jun", value: 60 }],
      categoryAccessor: "month",
      valueAccessor: "value",
      styleRules: [
        {
          style: {
            fillPattern: {
              cell: { viewBox: [10, 10], parts: [{ d: "M5,0L10,10H0Z" }] },
              pitch: 14,
              size: 10
            }
          }
        }
      ]
    })
    expect(svg).toContain("<pattern")
    expect(svg).toContain('d="M5,0L10,10H0Z"')
  })
})

describe("marks a pattern cannot tile (server / renderChart)", () => {
  const withIds = (svg: string) => svg.replace(/semiotic-[a-z0-9]+-/g, "semiotic-ID-")

  it("keeps points too small to hold a cell solid", () => {
    const config = {
      data: [{ x: 1, y: 1 }, { x: 2, y: 2 }],
      xAccessor: "x",
      yAccessor: "y",
      pointRadius: 2,
      color: "#3366ff"
    }
    const svg = renderChart("Scatterplot", { ...config, styleRules: [{ style: { fillPattern: { pitch: 6, size: 4 } } }] })
    expect(patternGroups(svg).length).toBe(0)
    expect(withIds(svg)).toBe(withIds(renderChart("Scatterplot", config)))
  })

  it("leaves a candlestick untouched and leaks nothing into its markup", () => {
    const config = {
      data: [
        { t: 1, open: 10, high: 14, low: 8, close: 12 },
        { t: 2, open: 12, high: 15, low: 11, close: 11 }
      ],
      xAccessor: "t",
      openAccessor: "open",
      highAccessor: "high",
      lowAccessor: "low",
      closeAccessor: "close"
    }
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const svg = renderChart("CandlestickChart", { ...config, styleRules: [{ style: { fillPattern: "grid" } }] })
    warn.mockRestore()
    expect(svg).not.toContain("fill-pattern")
    expect(svg).not.toContain("[object Object]")
    expect(withIds(svg)).toBe(withIds(renderChart("CandlestickChart", config)))
  })

  it("ProcessSankey bands carry a pattern through their own rule handling", () => {
    const svg = renderChart("ProcessSankey", {
      ...structuredClone(fillPatternSeeds.ProcessSankey),
      styleRules: [{ style: { fillPattern: { pitch: 6, size: 3 } } }]
    })
    expect(patternGroups(svg).length).toBeGreaterThan(0)
  })

  it("PacketFlowChart applies style rules on the server", () => {
    const seed = structuredClone(fillPatternSeeds.PacketFlowChart)
    const plain = renderChart("PacketFlowChart", seed)
    const ruled = renderChart("PacketFlowChart", { ...seed, styleRules: [{ style: { fill: "#010203" } }] })
    expect(plain).not.toContain("#010203")
    expect(ruled).toContain("#010203")
  })
})

describe("splitting an area series at an x threshold (server / renderChart)", () => {
  const NOW = 3
  const rows = [0, 1, 2, 3, 4, 5].flatMap((x) => [
    { x, y: 10 + x, region: "east" },
    { x, y: 20 - x, region: "west" }
  ])
  const projected = [
    { when: { axis: "x" as const, gte: NOW }, style: { ...grid, strokeDasharray: "6 4" } }
  ]
  const areaPaths = (svg: string) => {
    const doc = parse(svg)
    return Array.from(doc.querySelectorAll('path[stroke="none"][d], use[stroke="none"]')).map(mark => {
      if (mark.hasAttribute("d")) return mark.getAttribute("d")
      const source = doc.getElementById(mark.getAttribute("href")!.slice(1))
      expect(source?.tagName).toBe("path")
      return source!.getAttribute("d")
    })
  }

  it.each(["AreaChart", "StackedAreaChart"] as const)(
    "%s — each series is solid before the threshold and patterned after",
    (chart) => {
      const config = {
        data: rows,
        xAccessor: "x",
        yAccessor: "y",
        areaBy: "region",
        colorBy: "region",
        colorScheme: { east: "#3366ff", west: "#255f7d" },
        showLegend: false
      }
      const plain = renderChart(chart, config)
      const split = renderChart(chart, { ...config, styleRules: projected })

      // One patterned part per series, each in its series color.
      expect(cellColors(split).sort()).toEqual(["#255f7d", "#3366ff"])
      // Two parts per series, each clipped to its side of the threshold.
      expect(seriesClips(split).length).toBe(4)
      // Only the projected parts dash their top line.
      expect((split.match(/stroke-dasharray="6 4"/g) ?? []).length).toBe(2)
      // Each clipped part paints the geometry of its original series.
      const before = areaPaths(plain)
      const after = areaPaths(split)
      expect(new Set(after)).toEqual(new Set(before))
      expect(after.length).toBe(before.length * 2)
      // Cells stay on the projected side of the threshold.
      const cuts = seriesClips(split).map((clip) =>
        Number(clip.querySelector("rect")!.getAttribute("x"))
      )
      const boundary = Math.max(...cuts)
      for (const group of patternGroups(split)) {
        const xs = Array.from(group.querySelector("path")!.getAttribute("d")!.matchAll(/M([\d.]+) /g))
        expect(Math.min(...xs.map((match) => Number(match[1])))).toBeGreaterThan(boundary)
      }
    }
  )

  it("leaves a series alone when no rule splits it", () => {
    const svg = renderChart("StackedAreaChart", {
      data: rows,
      xAccessor: "x",
      yAccessor: "y",
      areaBy: "region",
      styleRules: [{ when: { field: "region", eq: "east" }, style: grid }]
    })
    expect(seriesClips(svg).length).toBe(0)
    expect(patternGroups(svg).length).toBe(1)
  })

  it("splits on a time axis with an epoch-millisecond threshold", () => {
    const day = (n: number) => new Date(Date.UTC(2026, 0, n))
    const svg = renderChart("AreaChart", {
      data: [1, 2, 3, 4, 5, 6].map((n) => ({ date: day(n), value: n * 2 })),
      xAccessor: "date",
      yAccessor: "value",
      styleRules: [{ when: { axis: "x", gte: day(4).getTime() }, style: grid }]
    })
    expect(patternGroups(svg).length).toBe(1)
    expect(seriesClips(svg).length).toBe(2)
  })
})

describe("a pattern follows a curved area (server paths)", () => {
  // Curve code reaches the engine only as an argument from each XY paint
  // path. A path that forgot it would lay cells along straight segments and
  // warn; this pins the static path. (GIF frames pass the resolver as well,
  // but they draw every area with straight segments today.)
  const rows = [
    { x: 0, y: 10 }, { x: 1, y: 70 }, { x: 2, y: 15 }, { x: 3, y: 80 }, { x: 4, y: 20 }
  ]
  const cellPaths = (svg: string) =>
    patternGroups(svg).map((group) => group.querySelector("path")?.getAttribute("d"))
  const curveWarnings = (warn: { mock: { calls: unknown[][] } }) =>
    warn.mock.calls.filter((call) => String(call[0]).includes("curve resolver"))

  it("renderChart lays cells inside the drawn curve, not the straight vertices", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const render = (curve: string) =>
      renderChart("AreaChart", {
        data: rows,
        xAccessor: "x",
        yAccessor: "y",
        curve,
        color: "#3366ff",
        styleRules: [{ style: grid }]
      })
    const curved = cellPaths(render("monotoneX"))
    expect(curved).toHaveLength(1)
    expect(curved).not.toEqual(cellPaths(render("linear")))
    expect(curveWarnings(warn)).toEqual([])
    warn.mockRestore()
  })
})
