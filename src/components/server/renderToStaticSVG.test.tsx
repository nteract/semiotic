// Polyfill TextEncoder/TextDecoder for react-dom/server in jsdom
import { TextEncoder, TextDecoder } from "util"
import type { Datum } from "../charts/shared/datumTypes"
import * as ReactDOMServer from "react-dom/server"
Object.assign(global, { TextEncoder, TextDecoder })

import {
  renderToStaticSVG,
  renderXYToStaticSVG,
  renderOrdinalToStaticSVG,
  renderNetworkToStaticSVG,
  renderGeoToStaticSVG,
  renderChart,
  serializeSvgPrecision
} from "./renderToStaticSVG"
import { buildGaltonBoardPhysics } from "../charts/physics/physicsChartUtils"
import type { FrameGraphicsContext, StreamScales } from "../stream/types"
import type { OrdinalScales } from "../stream/ordinalTypes"
import type { GeoScales } from "../stream/geoTypes"
import { DARK_THEME } from "../store/ThemeStore"
import { NetworkCustomChart } from "../charts/custom/NetworkCustomChart"
import { transitDiagramLayout } from "../recipes/transitDiagram"
import { lineageDagLayout } from "../recipes/lineageDag"

// ── Helpers ──────────────────────────────────────────────────────────

function countMatches(svg: string, pattern: RegExp): number {
  return (svg.match(pattern) || []).length
}

type StaticFrameType = Parameters<typeof renderToStaticSVG>[0]
type StaticFrameProps = Parameters<typeof renderToStaticSVG>[1]
type StaticXYProps = Parameters<typeof renderXYToStaticSVG>[0]
type StaticNetworkProps = Parameters<typeof renderNetworkToStaticSVG>[0]
type StaticGeoProps = Parameters<typeof renderGeoToStaticSVG>[0]

// ── Ordinal SSR: Bar charts ─────────────────────────────────────────

describe("renderOrdinalToStaticSVG", () => {
  const barData = [
    { category: "A", value: 10 },
    { category: "B", value: 20 },
    { category: "C", value: 15 }
  ]

  it("serializes title typography from a theme", () => {
    const svg = renderChart("BarChart", {
      data: barData,
      categoryAccessor: "category",
      valueAccessor: "value",
      title: "Revenue",
      theme: {
        typography: {
          titleFontSize: 21,
          titleFontFamily: "Georgia",
          titleFontWeight: 500,
        },
      },
    })

    expect(svg).toContain('font-size="21"')
    expect(svg).toContain('font-family="Georgia"')
    expect(svg).toContain('font-weight="500"')
  })

  it("resolves scale-aware background and foreground graphics around marks", () => {
    const contexts: Array<FrameGraphicsContext<OrdinalScales>> = []
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      size: [360, 240],
      margin: { top: 11, right: 12, bottom: 13, left: 14 },
      backgroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="ordinal-static-background" />
      },
      foregroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="ordinal-static-foreground" />
      }
    })

    expect(contexts).toHaveLength(2)
    for (const context of contexts) {
      expect(context.size).toEqual([360, 240])
      expect(context.margin).toEqual({
        top: 11,
        right: 12,
        bottom: 13,
        left: 14
      })
      expect(context.scales?.projection).toBe("vertical")
      expect(context.scales?.o).toBeTypeOf("function")
      expect(context.scales?.r).toBeTypeOf("function")
    }
    const backgroundIndex = svg.indexOf(
      'data-testid="ordinal-static-background"'
    )
    const markIndex = svg.indexOf("<rect", backgroundIndex)
    const foregroundIndex = svg.indexOf(
      'data-testid="ordinal-static-foreground"'
    )
    expect(backgroundIndex).toBeGreaterThan(-1)
    expect(markIndex).toBeGreaterThan(backgroundIndex)
    expect(foregroundIndex).toBeGreaterThan(markIndex)
  })

  it("renders vertical bar chart", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    expect(svg).toContain("stream-ordinal-frame")
    // 3 categories => 3 rects
    expect(countMatches(svg, /<rect /g)).toBeGreaterThanOrEqual(3)
    // Should have axes
    expect(svg).toContain("ordinal-axes")
  })

  it("renders horizontal bar chart", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      projection: "horizontal",
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    expect(countMatches(svg, /<rect /g)).toBeGreaterThanOrEqual(3)
    expect(svg).toContain("ordinal-axes")
  })

  it("renders empty SVG for empty data", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: [],
      oAccessor: "category",
      rAccessor: "value"
    })

    expect(svg).toContain("<svg")
    expect(svg).toContain("stream-ordinal-frame")
    // No data marks
    expect(countMatches(svg, /<rect /g)).toBe(1)
    expect(svg).toContain('fill="#ffffff"')
  })

  it("renders with title", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      title: "Sales by Region"
    })

    expect(svg).toContain("Sales by Region")
  })

  it("renders category-highlight annotations with their label", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      annotations: [
        { type: "category-highlight", category: "A", label: "Focus category" }
      ]
    })

    expect(svg).toContain("semiotic-annotations")
    expect(svg).toContain("Focus category")
    expect(svg).toContain('y="16"')
  })

  it("renders with background", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      background: "#f0f0f0"
    })

    expect(svg).toContain("#f0f0f0")
  })

  it("renders without axes when showAxes is false", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      showAxes: false
    })

    expect(svg).not.toContain("ordinal-axes")
  })

  it("honors top-level showAxes=false for a vertical FunnelChart", () => {
    const svg = renderChart("FunnelChart", {
      data: barData,
      stepAccessor: "category",
      valueAccessor: "value",
      orientation: "vertical",
      showAxes: false
    })

    expect(svg).not.toMatch(/id="[^"]*-axes"/)
  })

  it("renders with custom className", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      className: "my-chart"
    })

    expect(svg).toContain("stream-ordinal-frame my-chart")
  })

  it("renders axis labels", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "bar",
      data: barData,
      oAccessor: "category",
      rAccessor: "value",
      oLabel: "Category",
      rLabel: "Value"
    })

    expect(svg).toContain("Category")
    expect(svg).toContain("Value")
  })
})

describe("renderChart SVG precision", () => {
  it("reports failing SVG pre-renderers while retaining data marks", () => {
    const error = new Error("custom chrome failed")
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const svg = renderToStaticSVG("xy", {
        chartType: "scatter", data: [{ x: 1, y: 2 }], xAccessor: "x", yAccessor: "y",
        svgPreRenderers: [() => { throw error }]
      })
      expect(svg).toContain("<circle")
      expect(warn).toHaveBeenCalledWith("[Semiotic] SVG pre-renderer 0 failed.", error)
    } finally {
      warn.mockRestore()
    }
  })

  const precisionProps = {
    _idPrefix: "precision",
    data: [
      { x: 0.123456789, y: 12.3456789 },
      { x: 1.987654321, y: 98.7654321 },
      { x: 2.555555555, y: 42.4242424 },
    ],
    xAccessor: "x",
    yAccessor: "y",
    width: 281,
    height: 279,
    title: "Metric 1.23456789",
  }

  it("rounds geometry and path data only when precision is requested", () => {
    const exact = renderChart("LineChart", precisionProps)
    const rounded = renderChart("LineChart", precisionProps, { precision: 3 })

    expect(rounded).not.toBe(exact)
    expect(exact).toMatch(/d="[^"\n]*\.\d{4,}/)
    expect(rounded).not.toMatch(/d="[^"\n]*\.\d{4,}/)
    expect(rounded).toContain(">Metric 1.23456789<")
  })

  it("leaves output byte-for-byte unchanged when precision is omitted", () => {
    expect(renderChart("LineChart", precisionProps)).toBe(
      renderChart("LineChart", precisionProps, {}),
    )
  })

  it("leaves CSS functional values untouched while rounding geometry", () => {
    const svg = serializeSvgPrecision(
      '<svg><path d="M 1.25 2.75" stroke-dasharray="var(--dash-1.25)" transform="translate(1.25 2.75)" /></svg>',
      0,
    )

    expect(svg).toContain('d="M 1 3"')
    expect(svg).toContain('transform="translate(1 3)"')
    expect(svg).toContain('stroke-dasharray="var(--dash-1.25)"')
  })

  it("preserves compact SVG numeric boundaries while rounding", () => {
    const svg = serializeSvgPrecision(
      '<svg><path d="M.4.5L-.6-.6" points=".4.5,-.6-.6" transform="translate(.4.5)" /></svg>',
      0,
    )

    expect(svg).toContain('d="M0 1L-1 -1"')
    expect(svg).toContain('points="0 1,-1 -1"')
    expect(svg).toContain('transform="translate(0 1)"')
  })

  it("rejects prototype component names as unknown charts", () => {
    expect(() => renderChart("toString", {})).toThrow('Unknown chart component: "toString"')
  })

  it("preserves alpha and thin strokes at zero geometry precision", () => {
    const svg = serializeSvgPrecision(
      '<svg><path d="M1.25 2.75" opacity="0.15" fill-opacity="0.3" stroke-opacity="0.45" stroke-width="0.5" stroke-dasharray="0.5 1.25" stroke-dashoffset="0.25" /></svg>',
      0
    )
    expect(svg).toContain('d="M1 3"')
    for (const attribute of ['opacity="0.15"', 'fill-opacity="0.3"', 'stroke-opacity="0.45"', 'stroke-width="0.5"', 'stroke-dasharray="0.5 1.25"', 'stroke-dashoffset="0.25"']) {
      expect(svg).toContain(attribute)
    }
  })

  it.each([
    ["M0 0a10 10 0 0110 10", "M0 0a10 10 0 0 1 10 10"],
    ["M0 0A10.25 10.25 0 10-10.25-.25", "M0 0A10 10 0 1 0 -10 0"],
    ["M0 0a10 10 0 0110 10 10 10 0 0010 10L.25.75", "M0 0a10 10 0 0 1 10 10 10 10 0 0 0 10 10L0 1"],
    ["M1e-3 2e-3A10 10 0 01.25.75z", "M0 0A10 10 0 0 1 0 1z"]
  ])("preserves arc flags and endpoints in %s", (path, expected) => {
    expect(serializeSvgPrecision(`<svg><path d="${path}" /></svg>`, 0))
      .toContain(`d="${expected}"`)
  })
})

// ── Ordinal SSR: Cluster bar ────────────────────────────────────────

describe("renderOrdinalToStaticSVG - clusterbar", () => {
  const clusterData = [
    { category: "A", group: "X", value: 10 },
    { category: "A", group: "Y", value: 15 },
    { category: "B", group: "X", value: 20 },
    { category: "B", group: "Y", value: 25 }
  ]

  it("renders cluster bar chart with grouped bars", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "clusterbar",
      data: clusterData,
      oAccessor: "category",
      rAccessor: "value",
      groupBy: "group",
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    // 4 data points = 4 rects (plus possible axis/background rects)
    expect(countMatches(svg, /<rect /g)).toBeGreaterThanOrEqual(4)
  })
})

// ── Ordinal SSR: Pie / Donut ────────────────────────────────────────

describe("renderOrdinalToStaticSVG - pie", () => {
  const pieData = [
    { category: "A", value: 30 },
    { category: "B", value: 50 },
    { category: "C", value: 20 }
  ]

  it("renders pie chart with wedge paths", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "pie",
      data: pieData,
      oAccessor: "category",
      rAccessor: "value",
      projection: "radial",
      size: [400, 400]
    })

    expect(svg).toContain("<svg")
    // 3 wedges => 3 <path> elements
    expect(countMatches(svg, /<path /g)).toBeGreaterThanOrEqual(3)
    // No axes for radial
    expect(svg).not.toContain("ordinal-axes")
  })

  it("renders donut chart with inner radius", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "donut",
      data: pieData,
      oAccessor: "category",
      rAccessor: "value",
      projection: "radial",
      innerRadius: 50,
      size: [400, 400]
    })

    expect(svg).toContain("<svg")
    expect(countMatches(svg, /<path /g)).toBeGreaterThanOrEqual(3)
  })
})

// ── Ordinal SSR: Point / Swarm ──────────────────────────────────────

describe("renderOrdinalToStaticSVG - point/swarm", () => {
  const pointData = [
    { category: "A", value: 10 },
    { category: "A", value: 12 },
    { category: "B", value: 20 },
    { category: "B", value: 18 }
  ]

  it("renders point chart with circles", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "point",
      data: pointData,
      oAccessor: "category",
      rAccessor: "value",
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    expect(countMatches(svg, /<circle /g)).toBeGreaterThanOrEqual(4)
  })

  it("renders swarm chart with jittered circles", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "swarm",
      data: pointData,
      oAccessor: "category",
      rAccessor: "value",
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    expect(countMatches(svg, /<circle /g)).toBeGreaterThanOrEqual(4)
  })
})

// ── Ordinal SSR: Boxplot ────────────────────────────────────────────

describe("renderOrdinalToStaticSVG - boxplot", () => {
  const boxData = Array.from({ length: 30 }, (_, i) => ({
    category: i < 15 ? "A" : "B",
    value: Math.random() * 100
  }))

  it("renders boxplot with whiskers and box", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "boxplot",
      data: boxData,
      oAccessor: "category",
      rAccessor: "value",
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    // Should contain boxplot group elements with lines and rects
    expect(countMatches(svg, /<line /g)).toBeGreaterThan(0)
    expect(countMatches(svg, /<rect /g)).toBeGreaterThan(0)
  })
})

// ── Ordinal SSR: Violin ─────────────────────────────────────────────

describe("renderOrdinalToStaticSVG - violin", () => {
  const violinData = Array.from({ length: 40 }, (_, i) => ({
    category: i < 20 ? "A" : "B",
    value: Math.random() * 100
  }))

  it("renders violin plot with path shapes", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "violin",
      data: violinData,
      oAccessor: "category",
      rAccessor: "value",
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    // Violin shapes are <path> elements
    expect(countMatches(svg, /<path /g)).toBeGreaterThanOrEqual(2)
  })
})

// ── Ordinal SSR: Histogram ──────────────────────────────────────────

describe("renderOrdinalToStaticSVG - histogram", () => {
  const histData = Array.from({ length: 50 }, (_, _i) => ({
    category: "All",
    value: Math.random() * 100
  }))

  it("renders histogram with binned rects", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "histogram",
      data: histData,
      oAccessor: "category",
      rAccessor: "value",
      bins: 10,
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    // Multiple binned rects
    expect(countMatches(svg, /<rect /g)).toBeGreaterThan(1)
  })
})

// ── Ordinal SSR: Timeline ───────────────────────────────────────────

describe("renderOrdinalToStaticSVG - timeline", () => {
  const timelineData = [
    { category: "Task A", range: [0, 30] },
    { category: "Task B", range: [10, 50] },
    { category: "Task C", range: [25, 70] }
  ]

  it("renders timeline with range bars", () => {
    const svg = renderOrdinalToStaticSVG({
      chartType: "timeline",
      data: timelineData,
      oAccessor: "category",
      rAccessor: (d: Datum) => d.range,
      size: [400, 300]
    })

    expect(svg).toContain("<svg")
    // 3 timeline bars
    expect(countMatches(svg, /<rect /g)).toBeGreaterThanOrEqual(3)
  })
})

// ── renderToStaticSVG dispatch ──────────────────────────────────────

describe("renderToStaticSVG dispatch", () => {
  it("dispatches ordinal frame type correctly", () => {
    const svg = renderToStaticSVG("ordinal", {
      chartType: "bar",
      data: [
        { category: "A", value: 10 },
        { category: "B", value: 20 }
      ],
      oAccessor: "category",
      rAccessor: "value"
    } as StaticFrameProps)

    expect(svg).toContain("stream-ordinal-frame")
    expect(countMatches(svg, /<rect /g)).toBeGreaterThanOrEqual(2)
  })

  it("resolves XY graphics callbacks with the computed scales", () => {
    const contexts: Array<FrameGraphicsContext<StreamScales>> = []
    const svg = renderXYToStaticSVG({
      chartType: "scatter",
      data: [{ x: 1, y: 2 }],
      xAccessor: "x",
      yAccessor: "y",
      backgroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="xy-callback-background" />
      },
      foregroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="xy-callback-foreground" />
      }
    })

    expect(contexts).toHaveLength(2)
    expect(
      contexts.every((context) => typeof context.scales?.x === "function")
    ).toBe(true)
    expect(
      contexts.every((context) => typeof context.scales?.y === "function")
    ).toBe(true)
    expect(svg.indexOf('data-testid="xy-callback-background"')).toBeLessThan(
      svg.indexOf("<circle")
    )
    expect(svg.indexOf('data-testid="xy-callback-foreground"')).toBeGreaterThan(
      svg.indexOf("<circle")
    )
  })

  it("resolves Geo graphics callbacks with the computed projection scales", () => {
    const contexts: Array<FrameGraphicsContext<GeoScales>> = []
    const svg = renderGeoToStaticSVG({
      points: [{ lon: 0, lat: 0 }],
      projection: "mercator",
      xAccessor: "lon",
      yAccessor: "lat",
      backgroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="geo-callback-background" />
      },
      foregroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="geo-callback-foreground" />
      }
    })

    expect(contexts).toHaveLength(2)
    expect(
      contexts.every(
        (context) => typeof context.scales?.projection === "function"
      )
    ).toBe(true)
    expect(
      contexts.every(
        (context) => typeof context.scales?.projectedPoint === "function"
      )
    ).toBe(true)
    expect(svg.indexOf('data-testid="geo-callback-background"')).toBeLessThan(
      svg.indexOf("<circle")
    )
    expect(
      svg.indexOf('data-testid="geo-callback-foreground"')
    ).toBeGreaterThan(svg.indexOf("<circle"))
  })

  it("resolves Network graphics callbacks once with null scales", () => {
    const contexts: Array<FrameGraphicsContext<null>> = []
    const svg = renderNetworkToStaticSVG({
      chartType: "force",
      nodes: [{ id: "a" }],
      edges: [],
      backgroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="network-callback-background" />
      },
      foregroundGraphics: (context) => {
        contexts.push(context)
        return <g data-testid="network-callback-foreground" />
      }
    })

    expect(contexts).toHaveLength(2)
    expect(contexts.every((context) => context.scales === null)).toBe(true)
    expect(
      svg.indexOf('data-testid="network-callback-background"')
    ).toBeLessThan(svg.indexOf("<circle"))
    expect(
      svg.indexOf('data-testid="network-callback-foreground"')
    ).toBeGreaterThan(svg.indexOf("<circle"))
  })

  it("dispatches physics frame type correctly", () => {
    const layout = buildGaltonBoardPhysics({
      data: [
        { id: "a", value: 1 },
        { id: "b", value: 2 },
        { id: "c", value: 3 }
      ],
      valueAccessor: "value",
      bins: 3,
      ballRadius: 4,
      seed: 1,
      size: [300, 180]
    })

    const svg = renderToStaticSVG("physics", {
      config: layout.config,
      initialSpawns: layout.initialSpawns,
      projectionRows: layout.projectionRows,
      size: [300, 180],
      title: "Physics distribution"
    } as unknown as StaticFrameProps)

    expect(svg).toContain("stream-physics-frame")
    expect(countMatches(svg, /<circle /g)).toBeGreaterThanOrEqual(3)
  })

  it("resolves standalone physics themes without changing background precedence", () => {
    const base = {
      config: {
        fixedDt: 0.1,
        kernel: {
          gravity: { x: 0, y: 0 },
          velocityDamping: 1,
          sleepSpeed: 100,
          sleepAfter: 0.01
        }
      },
      initialSpawns: [
        {
          id: "themed-body",
          x: 40,
          y: 35,
          mass: 1,
          shape: { type: "circle" as const, radius: 5 }
        }
      ],
      size: [160, 100] as [number, number]
    }
    const dark = renderToStaticSVG("physics", {
      ...base,
      theme: "dark"
    } as StaticFrameProps)

    expect(dark).toContain(`--semiotic-bg:${DARK_THEME.colors.background}`)
    expect(dark).toContain(
      `<rect x="0" y="0" width="160" height="100" fill="${DARK_THEME.colors.background}">`
    )
    expect(dark).toContain(`fill="${DARK_THEME.colors.primary}"`)
    expect(dark).toContain(`stroke="${DARK_THEME.colors.text}"`)

    const customTheme = renderToStaticSVG("physics", {
      ...base,
      theme: {
        mode: "dark",
        colors: {
          background: "#101820",
          primary: "#3366ff",
          text: "#eeeeee"
        }
      }
    } as StaticFrameProps)
    expect(customTheme).toContain('fill="#101820"')
    expect(customTheme).toContain('fill="#3366ff"')
    expect(customTheme).toContain('stroke="#eeeeee"')

    const explicit = renderToStaticSVG("physics", {
      ...base,
      theme: "dark",
      background: "#112233"
    } as StaticFrameProps)
    expect(explicit).toContain(
      '<rect x="0" y="0" width="160" height="100" fill="#112233">'
    )

    const customGraphics = renderToStaticSVG("physics", {
      ...base,
      theme: "dark",
      background: "#112233",
      backgroundGraphics: <g data-testid="themed-custom-background" />
    } as StaticFrameProps)
    expect(customGraphics).toContain('data-testid="themed-custom-background"')
    expect(customGraphics).not.toContain(
      '<rect x="0" y="0" width="160" height="100" fill="#112233">'
    )
    expect(customGraphics).not.toContain(
      `<rect x="0" y="0" width="160" height="100" fill="${DARK_THEME.colors.background}">`
    )
  })

  it("renders resolved physics graphics below and above settled bodies", () => {
    const contexts: Array<{
      size: number[]
      margin: { top: number; right: number; bottom: number; left: number }
    }> = []
    const svg = renderToStaticSVG("physics", {
      config: {
        fixedDt: 1 / 60,
        kernel: {
          seed: 7,
          gravity: { x: 0, y: 0 },
          sleepSpeed: 100,
          sleepAfter: 0.01
        }
      },
      initialSpawns: [
        {
          id: "server-layer-body",
          x: 50,
          y: 55,
          mass: 1,
          shape: { type: "circle", radius: 5 }
        }
      ],
      size: [200, 120],
      margin: { top: 5, right: 6, bottom: 7, left: 8 },
      _idPrefix: "server-layer-order",
      backgroundGraphics: (context: FrameGraphicsContext) => {
        contexts.push(context)
        return <g data-testid="server-background" />
      },
      foregroundGraphics: (context: FrameGraphicsContext) => {
        contexts.push(context)
        return <g data-testid="server-foreground" />
      }
    } as unknown as StaticFrameProps)

    expect(contexts).toEqual([
      {
        size: [200, 120],
        margin: { top: 5, right: 6, bottom: 7, left: 8 }
      },
      {
        size: [200, 120],
        margin: { top: 5, right: 6, bottom: 7, left: 8 }
      }
    ])
    const backgroundIndex = svg.indexOf('data-testid="server-background"')
    const bodyIndex = svg.indexOf('id="server-layer-order-data-area"')
    const foregroundIndex = svg.indexOf('data-testid="server-foreground"')
    expect(backgroundIndex).toBeGreaterThan(-1)
    expect(bodyIndex).toBeGreaterThan(backgroundIndex)
    expect(foregroundIndex).toBeGreaterThan(bodyIndex)
  })

  it("throws for unknown frame type", () => {
    expect(() =>
      renderToStaticSVG("unknown" as StaticFrameType, {} as StaticFrameProps)
    ).toThrow(/Unknown frame type/)
  })
})

// ── Regression: XY SSR still works ──────────────────────────────────

describe("renderXYToStaticSVG - regression", () => {
  it("renders line chart", () => {
    const svg = renderXYToStaticSVG({
      chartType: "line",
      data: [
        { x: 0, y: 10 },
        { x: 1, y: 20 },
        { x: 2, y: 15 }
      ],
      xAccessor: "x",
      yAccessor: "y",
      size: [400, 300]
    } as StaticXYProps)

    expect(svg).toContain("<svg")
    expect(svg).toContain("stream-xy-frame")
  })
})

// ── Regression: Network SSR still works ─────────────────────────────

describe("renderNetworkToStaticSVG - regression", () => {
  it("renders force directed graph", () => {
    const svg = renderNetworkToStaticSVG({
      chartType: "force",
      nodes: [{ id: "A" }, { id: "B" }, { id: "C" }],
      edges: [
        { source: "A", target: "B" },
        { source: "B", target: "C" }
      ],
      size: [400, 400]
    } as StaticNetworkProps)

    expect(svg).toContain("<svg")
    expect(svg).toContain("stream-network-frame")
  })

  it("renders lineage group hulls behind marks with live-SSR geometry parity", () => {
    const hullNodes = [
      { id: "a", x: 0, y: 0, partition: "topic-source", subtopologyId: "beta" },
      { id: "b", x: 1, y: -0.5, partition: "processor", subtopologyId: "alpha" },
      { id: "c", x: 1, y: 0.5, partition: "processor", subtopologyId: "alpha" },
      { id: "d", x: 2, y: 0, partition: "topic-sink", subtopologyId: "beta" },
    ]
    const hullEdges = [
      { source: "a", target: "b" },
      { source: "b", target: "d" },
    ]
    const layoutConfig = {
      layerCount: 3,
      maxLayerSize: 2,
      hullGroupAccessor: "subtopologyId",
      hullColors: { alpha: "#123456", beta: "#abcdef" },
    }
    const margin = { top: 40, right: 40, bottom: 40, left: 40 }
    const props = {
      _idPrefix: "lineage-hulls",
      nodes: hullNodes,
      edges: hullEdges,
      layout: lineageDagLayout,
      layoutConfig,
      width: 600,
      height: 320,
      margin,
    }

    const svg = renderChart("NetworkCustomChart", props, { precision: 3 })
    const repeated = renderChart("NetworkCustomChart", props, { precision: 3 })
    const liveSsr = ReactDOMServer.renderToStaticMarkup(
      <NetworkCustomChart {...props} />
    )
    const hullPaths = (markup: string) => Array.from(
      markup.matchAll(/data-lineage-hull="([^"]+)"[^>]*><path[^>]* d="([^"]+)"/g),
      (match) => [match[1], match[2]]
    )

    expect(svg).toBe(repeated)
    expect(countMatches(svg, /class="lineage-dag-hull"/g)).toBe(2)
    expect(svg.indexOf('data-lineage-hull="alpha"')).toBeLessThan(
      svg.indexOf('data-lineage-hull="beta"')
    )
    expect(svg.indexOf('class="lineage-dag-hulls"')).toBeLessThan(
      svg.indexOf('fill="#1f7a8c"')
    )
    expect(hullPaths(liveSsr)).toEqual(hullPaths(renderChart("NetworkCustomChart", props)))

    const withoutHulls = renderChart("NetworkCustomChart", {
      ...props,
      layoutConfig: { layerCount: 3, maxLayerSize: 2 },
    })
    expect(withoutHulls).not.toContain("lineage-dag-hull")
    expect(withoutHulls).toBe(renderChart("NetworkCustomChart", {
      ...props,
      layoutConfig: {
        layerCount: 3,
        maxLayerSize: 2,
        hullGroupAccessor: undefined,
      },
    }))
  })
})

// ── Network SSR: Node inference from edges ──────────────────────────

describe("renderNetworkToStaticSVG - node inference", () => {
  it("sankey infers nodes from edge source/target when no nodes provided", () => {
    const svg = renderNetworkToStaticSVG({
      chartType: "sankey",
      edges: [
        { source: "Revenue", target: "Product", value: 80 },
        { source: "Revenue", target: "Services", value: 50 },
        { source: "Product", target: "Profit", value: 60 },
        { source: "Services", target: "Profit", value: 40 }
      ],
      size: [500, 300]
    } as StaticNetworkProps)

    expect(svg).toContain("<svg")
    // 4 unique nodes: Revenue, Product, Services, Profit
    expect(countMatches(svg, /<rect /g)).toBeGreaterThanOrEqual(4)
    // 4 edges
    expect(countMatches(svg, /<path /g)).toBeGreaterThanOrEqual(4)
    // Labels for nodes
    expect(svg).toContain("Revenue")
    expect(svg).toContain("Product")
    expect(svg).toContain("Profit")
  })

  it("force infers nodes from edges when no nodes provided", () => {
    const svg = renderNetworkToStaticSVG({
      chartType: "force",
      edges: [
        { source: "A", target: "B" },
        { source: "B", target: "C" },
        { source: "C", target: "A" }
      ],
      size: [400, 400]
    } as StaticNetworkProps)

    expect(svg).toContain("<svg")
    // 3 unique nodes
    expect(countMatches(svg, /<circle /g)).toBeGreaterThanOrEqual(3)
  })

  it("returns empty SVG when neither nodes nor edges provided", () => {
    const svg = renderNetworkToStaticSVG({
      chartType: "sankey",
      size: [500, 300]
    } as StaticNetworkProps)

    expect(svg).toContain("<svg")
    expect(countMatches(svg, /<rect /g)).toBe(1)
    expect(svg).toContain('fill="#ffffff"')
    expect(countMatches(svg, /<path /g)).toBe(0)
  })

  it("prefers explicit nodes when both nodes and edges provided", () => {
    const svg = renderNetworkToStaticSVG({
      chartType: "force",
      nodes: [{ id: "X" }, { id: "Y" }],
      edges: [{ source: "X", target: "Y" }],
      size: [400, 400]
    } as StaticNetworkProps)

    expect(svg).toContain("<svg")
    expect(countMatches(svg, /<circle /g)).toBeGreaterThanOrEqual(2)
  })
})

// ── Geo SSR: reference string error ──────────────────────────────────

describe("renderGeoToStaticSVG - reference string error", () => {
  it("throws a descriptive error when areas is a reference string", () => {
    expect(() =>
      renderGeoToStaticSVG({
        areas: "world-110m",
        size: [600, 400]
      } as unknown as StaticGeoProps)
    ).toThrow(/resolveReferenceGeography/)
  })

  it("includes the reference string name in the error message", () => {
    expect(() =>
      renderGeoToStaticSVG({
        areas: "world-50m",
        size: [600, 400]
      } as unknown as StaticGeoProps)
    ).toThrow(/world-50m/)
  })
})

describe.each([undefined, "isometric"])("static custom-layout geometry (%s)", perspective => {
  const graph = {
    width: 800, height: 350, perspective,
    nodes: [{ id: "a", x: 0, y: 0, label: "Source" }, { id: "b", x: 1, y: 1, label: "Target" }],
    edges: [{ source: "a", target: "b", line: "red" }, { source: "b", target: "a", edgeType: "bridge" }],
  }
  it("exports the routed lineage edge and matching arrow with native text", () => {
    const svg = renderChart("NetworkCustomChart", {
      ...graph, layout: lineageDagLayout, layoutConfig: {
        lod: "full", edgeShape: "orthogonal", edgeColors: { bridge: "#12ba98", back: null },
      },
    })
    expect(svg).not.toMatch(/<foreignObject|var\(--|dominant-baseline=/)
    expect(svg).toContain("<title>Source</title>")
    expect(svg).toContain('stroke="#12ba98"')
    expect(svg).toContain('fill="#12ba98"')
    expect(svg).toMatch(/<path[^>]*d="M[^"]*Q/)
  })

  it("trims the ground tracks before projection", () => {
    const config = { lineColors: { red: "#b21307" }, stationBounds: () => [52, 52, 18, 18] }
    const path = (trackEnds: string) => {
      const svg = renderChart("NetworkCustomChart", {
        ...graph, edges: [graph.edges[0]], layout: transitDiagramLayout, layoutConfig: { ...config, trackEnds },
      })
      return new DOMParser().parseFromString(svg, "image/svg+xml")
        .querySelector('path[stroke="#b21307"]')?.getAttribute("d")
    }
    expect(path("bounds")).toMatch(/^M/)
    expect(path("bounds")).not.toBe(path("center"))
  })
})
