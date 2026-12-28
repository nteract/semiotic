import { TextEncoder, TextDecoder } from "util"
Object.assign(global, { TextEncoder, TextDecoder })

import { renderChartWithEvidence } from "./renderToStaticSVG"

const radarData = [
  { name: "A", attribute: "speed", value: 80 },
  { name: "A", attribute: "power", value: 40 },
  { name: "A", attribute: "range", value: 60 },
  { name: "B", attribute: "speed", value: 55 },
  { name: "B", attribute: "power", value: 70 },
  { name: "B", attribute: "range", value: 45 },
]

const waterfallData = [
  { step: "Start", value: 100 },
  { step: "Sales", value: 40 },
  { step: "Costs", value: -25 },
  { step: "Tax", value: -10 },
]

const cartogramPoints = [
  { id: "London", lon: -0.1, lat: 51.5, flightHours: 0 },
  { id: "Paris", lon: 2.35, lat: 48.86, flightHours: 1.2 },
  { id: "New York", lon: -74.0, lat: 40.71, flightHours: 7.5 },
]

describe("Wave 1 renderChart registry", () => {
  it("renders RadarChart as a closed radial polygon with vertices", () => {
    const { svg, evidence } = renderChartWithEvidence("RadarChart", {
      data: radarData,
      categoryAccessor: "attribute",
      valueAccessor: "value",
      seriesAccessor: "name",
      colorBy: "name",
      width: 400,
      height: 400,
    })
    expect(svg).toContain("<svg")
    expect(svg).toContain("<circle")
    expect(svg).toMatch(/<(line|polygon)/)
    expect(svg).toContain('class="radar-axes"')
    for (const category of ["speed", "power", "range"]) expect(svg).toContain(">" + category + "</text>")
    expect(evidence.empty).toBe(false)
    expect(evidence.markCount).toBeGreaterThan(0)
    expect(evidence.markCountByType.point).toBe(6)
    expect(evidence.markCountByType.connector).toBeGreaterThanOrEqual(6)
  })

  it("renders WaterfallChart signed-delta bars", () => {
    const { svg, evidence } = renderChartWithEvidence("WaterfallChart", {
      data: waterfallData,
      xAccessor: "step",
      yAccessor: "value",
      width: 400,
      height: 300,
    })
    expect(svg).toContain("<svg")
    expect(svg).toContain("<rect")
    expect(evidence.empty).toBe(false)
    expect(evidence.markCountByType.rect).toBe(4)
    expect(svg).toContain("Start")
  })

  it("honors MultiAxisLineChart per-series axis formatters", () => {
    const { svg } = renderChartWithEvidence("MultiAxisLineChart", {
      data: [
        { x: 0, temp: 20, humidity: 40 },
        { x: 1, temp: 22, humidity: 55 },
        { x: 2, temp: 18, humidity: 60 },
      ],
      xAccessor: "x",
      series: [
        { yAccessor: "temp", label: "Temp", format: (v: number) => `${v.toFixed(0)}°` },
        { yAccessor: "humidity", label: "Humidity", format: (v: number) => `${v.toFixed(0)}%` },
      ],
      width: 400,
      height: 300,
    })
    expect(svg).toMatch(/\d°/)
    expect(svg).toMatch(/\d%/)
  })

  it("honors MultiAxisLineChart per-series colors", () => {
    const { svg } = renderChartWithEvidence("MultiAxisLineChart", {
      data: [
        { x: 0, temp: 20, humidity: 40 },
        { x: 1, temp: 22, humidity: 55 },
        { x: 2, temp: 18, humidity: 60 },
      ],
      xAccessor: "x",
      series: [
        { yAccessor: "temp", label: "Temp", color: "#112233" },
        { yAccessor: "humidity", label: "Humidity", color: "#445566" },
      ],
      width: 400,
      height: 300,
    })
    expect(svg).toContain("#112233")
    expect(svg).toContain("#445566")
  })

  it("connects a one-series RadarChart without seriesAccessor", () => {
    const { evidence } = renderChartWithEvidence("RadarChart", {
      data: [
        { attribute: "speed", value: 80 },
        { attribute: "power", value: 40 },
        { attribute: "range", value: 60 },
      ],
      categoryAccessor: "attribute",
      valueAccessor: "value",
      width: 360,
      height: 360,
    })
    expect(evidence.markCountByType.point).toBe(3)
    expect(evidence.markCountByType.connector).toBeGreaterThanOrEqual(3)
  })

  it("renders MultiAxisLineChart dual series", () => {
    const { svg, evidence } = renderChartWithEvidence("MultiAxisLineChart", {
      data: [
        { x: 0, temp: 20, humidity: 40 },
        { x: 1, temp: 22, humidity: 55 },
        { x: 2, temp: 18, humidity: 60 },
      ],
      xAccessor: "x",
      series: [
        { yAccessor: "temp", label: "Temp" },
        { yAccessor: "humidity", label: "Humidity" },
      ],
      width: 400,
      height: 300,
    })
    expect(svg).toContain("<svg")
    expect(svg).toContain("<path")
    expect(evidence.empty).toBe(false)
    expect(evidence.markCount).toBeGreaterThan(0)
    expect(svg).toContain("Temp")
    expect(svg).toContain("Humidity")
  })

  it("labels the same rounded distance guides as the browser for a 7.5 hour extent", () => {
    const { svg } = renderChartWithEvidence("DistanceCartogram", {
      points: cartogramPoints, center: "London", costAccessor: "flightHours",
      costLabel: "hours", width: 640, height: 480
    })
    expect(svg).toContain(">2 hours<")
    expect(svg).toContain(">4 hours<")
    expect(svg).toContain(">6 hours<")
    expect(svg).not.toContain(">3.8 hours<")
  })

  it("renders DistanceCartogram projected points", () => {
    const { svg, evidence } = renderChartWithEvidence("DistanceCartogram", {
      points: cartogramPoints,
      center: "London",
      costAccessor: "flightHours",
      width: 400,
      height: 300,
    })
    expect(svg).toContain("<svg")
    expect(svg).toContain("<circle")
    expect(evidence.empty).toBe(false)
    expect(evidence.markCount).toBeGreaterThan(0)
    const circles = [...svg.matchAll(/<circle[^>]*cx="([^"]+)"[^>]*cy="([^"]+)"/g)]
      .map((match) => [Number(match[1]), Number(match[2])] as const)
    expect(circles.length).toBeGreaterThanOrEqual(3)
    const midX = 400 / 2
    const midY = 300 / 2
    const nearestToCenter = Math.min(
      ...circles.map(([x, y]) => Math.hypot(x - midX, y - midY)),
    )
    // Cost layout puts the named center on the plot origin, not its raw lon/lat.
    expect(nearestToCenter).toBeLessThan(40)
  })

  it("defaults DistanceCartogram sparkline mode to the strip layout", () => {
    const { svg } = renderChartWithEvidence("DistanceCartogram", {
      points: cartogramPoints,
      center: "London",
      costAccessor: "flightHours",
      mode: "sparkline",
      width: 400,
      height: 80,
    })
    const ys = [...svg.matchAll(/<circle[^>]*cy="([^"]+)"/g)].map((match) => Number(match[1]))
    expect(ys.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(40)
  })

  it.each(["primary", "context", "sparkline", "mobile"] as const)(
    "uses responsive %s mode for DistanceCartogram layout and chrome",
    (mode) => {
      const props = {
        _idPrefix: "cartogram-mode",
        points: cartogramPoints,
        center: "London",
        costAccessor: "flightHours",
        showRings: [2],
        costLabel: "hours",
        width: 400,
        height: 300,
      }
      const direct = renderChartWithEvidence("DistanceCartogram", { ...props, mode })
      const responsive = renderChartWithEvidence("DistanceCartogram", {
        ...props,
        mode: mode === "sparkline" ? "primary" : "sparkline",
        responsiveRules: [{ when: { maxWidth: 500 }, transform: { mode } }],
      })
      expect(responsive.svg).toBe(direct.svg)
      expect(responsive.evidence.empty).toBe(false)
      expect(responsive.evidence.markCount).toBeGreaterThanOrEqual(cartogramPoints.length)
      const doc = new DOMParser().parseFromString(responsive.svg, "image/svg+xml")
      const radii = [...doc.querySelectorAll("circle")].map((circle) => Number(circle.getAttribute("r")))
      expect(radii).toContain(mode === "sparkline" ? 1.5 : 5)
      const labels = [...doc.querySelectorAll("text")].map((node) => node.textContent)
      expect(labels.includes("2 hours")).toBe(mode === "primary" || mode === "mobile")
    }
  )
})
