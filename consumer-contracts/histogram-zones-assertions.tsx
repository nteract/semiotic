/**
 * Executable server contracts for time-binned bars (zones, ladders, mean,
 * geometry), intro settings and the BigNumber meter. See
 * histogram-zones-contracts.ts for the coverage metadata.
 */
import { expect } from "vitest"
import type { ServerPropContract } from "./server-props"
import { fillPatternSeeds } from "./fill-pattern-seeds"
import { renderChartWithEvidence } from "../src/components/server/renderToStaticSVG"

interface Context {
  contract: ServerPropContract
}

const withoutIds = (svg: string) => svg.replace(/semiotic-[a-z0-9]+-/g, "semiotic-ID-")

const parse = (svg: string) => {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
  expect(doc.querySelector("parsererror")).toBeNull()
  return doc
}

// One reading every 10 units for 600 units; 100 in the first half, 300 after.
const readings = Array.from({ length: 60 }, (_unused, i) => ({ time: i * 10, value: i < 30 ? 100 : 300 }))
const histogram = {
  data: readings,
  timeExtent: [0, 600],
  width: 500,
  height: 240,
  margin: { top: 20, right: 20, bottom: 30, left: 80 },
  extentPadding: 0,
  showLegend: false
}

function zonedBars({ contract }: Context) {
  const component = contract.component
  const render = (props: Record<string, unknown>) => {
    const { svg, evidence } = renderChartWithEvidence(component, { ...histogram, ...props })
    return { svg, doc: parse(svg), bars: evidence.markCountByType.rect ?? 0 }
  }
  // The plot is 400 px over 600 units: a bin of n units is n * 2/3 px.
  const bars = (doc: Document) =>
    [...doc.querySelectorAll("rect[fill], path[fill]")].filter((node) => {
      const fill = node.getAttribute("fill")
      return fill && fill !== "none" && !node.closest("clipPath") && node.getAttribute("width") !== "500"
    })

  // aggregation: a mean of ten readings, not their sum.
  const mean = render({ binSize: 100, aggregation: "mean", valueExtent: [0, 300] })
  const sum = render({ binSize: 100, valueExtent: [0, 300] })
  expect(mean.svg, "aggregation: the tallest mean bar fills the plot").toContain('height="190"')
  expect(withoutIds(sum.svg), "aggregation changes the bars").not.toBe(withoutIds(mean.svg))

  // binBoundaries: a bar per bin between the edges, each as wide as its bin, with no binSize.
  const bounded = render({ binBoundaries: [0, 100, 400, 600], valueExtent: [0, 6000] })
  expect(bounded.bars, "binBoundaries: one bar per bin").toBe(3)
  const widths = bars(bounded.doc).map((node) => Number(node.getAttribute("width"))).sort((x, y) => x - y)
  // 100, 300 and 200 units at 2/3 px each, less the 1 px gap.
  expect(widths[0], "binBoundaries: the 100-unit bin").toBeCloseTo(65.667, 2)
  expect(widths[1], "binBoundaries: the 200-unit bin").toBeCloseTo(132.333, 2)
  expect(widths[2], "binBoundaries: the 300-unit bin").toBeCloseTo(199, 2)

  // binSize ladder and minBarWidth.
  const ladder = (minBarWidth?: number) =>
    render({ binSize: [10, 20, 50, 100, 200], ...(minBarWidth && { minBarWidth }) }).bars
  expect(ladder(), "binSize ladder: 50-unit bins at the 20 px default").toBe(12)
  expect(ladder(60), "minBarWidth picks a wider size").toBe(6)

  // barWidth: ratio, and its pixel limits.
  const widthOf = (barWidth: unknown) => {
    const match = /<rect[^>]* width="([\d.]+)" height="190" fill=/.exec(
      render({ binSize: 100, valueExtent: [0, 3000], barWidth }).svg
    )
    return match ? Number(match[1]) : NaN
  }
  expect(widthOf(0.6), "barWidth as a ratio").toBeCloseTo(40, 1)
  expect(widthOf({ ratio: 0.6 }), "barWidth.ratio").toBeCloseTo(40, 1)
  expect(widthOf({ ratio: 0.6, max: 30 }), "barWidth.max").toBeCloseTo(30, 1)
  expect(widthOf({ ratio: 0.1, min: 12 }), "barWidth.min").toBeCloseTo(12, 1)

  // roundedTop: a rounded tip is a path with arcs.
  const rounded = render({ binSize: 100, valueExtent: [0, 3000], roundedTop: 8 })
  expect(rounded.svg, "roundedTop").toMatch(/<path[^>]* d="M[^"]*A8,8 0 0 1 /)
  expect(rounded.bars, "one mark per bin either way").toBe(6)

  // xZones: spans, weights, floors, focus, per-zone bins, separators, labels.
  const zoned = (zones: unknown[]) => render({ binSize: 100, xZones: zones })
  const zones = [
    { to: 300, label: "Past", weight: 1, minShare: 0 },
    { to: 500, label: "Live", weight: 1, minShare: 0 },
    { label: "Forecast", weight: 2, minShare: 0 }
  ]
  const separators = (doc: Document) =>
    [...doc.querySelectorAll(".semiotic-zone-separator")].map((line) => line.getAttribute("x1"))
  const base = zoned(zones)
  // Shares 1:1:2 over 400 px: edges at 100 and 200.
  expect(separators(base.doc), "xZones[].to and xZones[].weight").toEqual(["100", "200"])
  for (const label of ["Past", "Live", "Forecast"]) expect(base.svg, "xZones[].label").toContain(`>${label}<`)
  // Weights 3:1:2: edges at 200 and 266.7.
  const weighted = separators(zoned([{ ...zones[0], weight: 3 }, zones[1], zones[2]]).doc).map(Number)
  expect(weighted[0], "xZones[].weight moves the edges").toBeCloseTo(200, 3)
  expect(weighted[1]).toBeCloseTo(266.667, 2)
  expect(
    separators(zoned([{ ...zones[0], minShare: 0.5 }, zones[1], zones[2]]).doc)[0],
    "xZones[].minShare floors a zone's share"
  ).toBe("200")
  // Focus 0.75: the zone takes 300 px; of the 100 px left, the far zone gives
  // up more of its share than the neighbour does.
  const focused = separators(zoned([zones[0], zones[1], { ...zones[2], focus: 0.75 }]).doc).map(Number)
  expect(focused[1], "xZones[].focus takes its share").toBeCloseTo(100, 3)
  expect(focused[0], "the far zone yields more than the neighbour").toBeLessThan(50)
  expect(
    zoned([zones[0], zones[1], { ...zones[2], binSize: 20 }]).bars,
    "xZones[].binSize bins a zone at its own size"
  ).toBe(base.bars + 4)
  const quiet = zoned([zones[0], { ...zones[1], separator: false, showLabel: false }, zones[2]])
  expect(separators(quiet.doc), "xZones[].separator: false hides the line").toEqual(["200"])
  expect(quiet.svg, "xZones[].showLabel: false hides the label").not.toContain(">Live<")
  const styled = zoned([
    zones[0],
    { ...zones[1], separator: { stroke: "#123456", strokeWidth: 3, strokeDasharray: "2 2", strokeOpacity: 0.5 } },
    zones[2]
  ])
  const line = styled.doc.querySelector('.semiotic-zone-separator[x1="100"]')!
  expect(line.getAttribute("stroke"), "xZones[].separator.stroke").toBe("#123456")
  expect(line.getAttribute("stroke-width"), "xZones[].separator.strokeWidth").toBe("3")
  expect(line.getAttribute("stroke-dasharray"), "xZones[].separator.strokeDasharray").toBe("2 2")
  expect(line.getAttribute("stroke-opacity"), "xZones[].separator.strokeOpacity").toBe("0.5")
  expect(bars(base.doc).length).toBeGreaterThan(0)
}

const KINDS = ["auto", "grow", "scale", "fade", "reveal"]

function animated({ contract }: Context) {
  const component = contract.component
  const seed = fillPatternSeeds[component]
  expect(seed, `${component}: seed props`).toBeDefined()
  const draw = (animate?: unknown) =>
    withoutIds(renderChartWithEvidence(component, {
      ...structuredClone(seed),
      ...(animate !== undefined && { animate })
    }).svg)
  const still = draw()
  const settings: unknown[] = [
    true,
    { duration: 900, easing: "linear" },
    { intro: false },
    ...KINDS.map((kind) => ({ intro: kind })),
    { intro: { kind: "grow", stagger: 0.4, order: "index", duration: 1200, delay: 300, replayKey: "two" } }
  ]
  for (const setting of settings) {
    expect(draw(setting), `${component}: animate ${JSON.stringify(setting)} renders the finished chart`).toBe(still)
  }
}

function bigNumber() {
  const render = (props: Record<string, unknown>) => {
    const { svg } = renderChartWithEvidence("BigNumber", {
      value: 313.4, label: "Past peak", caption: "at 08:39", width: 320, height: 140, precision: 1, ...props
    })
    return { svg, doc: parse(svg) }
  }
  const plain = render({})
  expect(plain.svg, "no fraction span by default").not.toContain("<tspan")
  expect(render({ fraction: "muted" }).svg, "fraction").toMatch(/data-part="fraction">\.4<\/tspan>/)
  const meter = render({ meter: { max: 500 } })
  expect(meter.doc.querySelector('[data-part="meter"]'), "meter").not.toBeNull()
  expect(plain.doc.querySelector('[data-part="meter"]'), "no meter by default").toBeNull()
  expect(render({ meter: { max: 500, dataState: "projected" } }).svg, "meter.dataState").toContain('stroke-dasharray="4 4"')
  expect(render({ value: 620, meter: { max: 500 } }).svg, "a meter past max").toContain('data-part="meter-over"')
  const labelY = (svg: string) => Number(/<text[^>]* y="([\d.]+)"[^>]*>Past peak</.exec(svg)![1])
  const valueY = (svg: string) => Number(/<text[^>]* y="([\d.]+)"[^>]*data-mark-type="value"/.exec(svg)![1])
  const bottom = render({ labelPosition: "bottom" }).svg
  expect(labelY(plain.svg), "the label sits above by default").toBeLessThan(valueY(plain.svg))
  expect(labelY(bottom), "labelPosition: bottom").toBeGreaterThan(valueY(bottom))
}

function bigNumberAnimated() {
  const draw = (animate?: unknown) =>
    renderChartWithEvidence("BigNumber", { value: 1284.5, label: "Peak", precision: 1, ...(animate !== undefined && { animate }) }).svg
  const still = draw()
  for (const animate of [
    true,
    { duration: 900, easing: "linear" },
    { intro: false },
    { intro: "fade" },
    { intro: { kind: "fade", duration: 500, delay: 300 } },
    { intro: { kind: "auto", delay: 200 } }
  ]) {
    expect(draw(animate), `BigNumber: animate ${JSON.stringify(animate)} renders the finished card`).toBe(still)
  }
}

// Written out, not computed: the server prop inventory reads these keys from source.
export const histogramZonesAssertions: Record<string, (context: Context) => void> =
  {
    "RealtimeHistogram-zoned-bars": zonedBars,
    "TemporalHistogram-zoned-bars": zonedBars,
    "BigNumber-meter": bigNumber,
    "BigNumber-animate": bigNumberAnimated,
    "AreaChart-animate": animated,
    "BarChart-animate": animated,
    "BoxPlot-animate": animated,
    "BubbleChart-animate": animated,
    "BumpChart-animate": animated,
    "CandlestickChart-animate": animated,
    "ChordDiagram-animate": animated,
    "ChoroplethMap-animate": animated,
    "CirclePack-animate": animated,
    "ConnectedScatterplot-animate": animated,
    "DifferenceChart-animate": animated,
    "DistanceCartogram-animate": animated,
    "DonutChart-animate": animated,
    "DotPlot-animate": animated,
    "FlowMap-animate": animated,
    "ForceDirectedGraph-animate": animated,
    "FunnelChart-animate": animated,
    "GaugeChart-animate": animated,
    "GroupedBarChart-animate": animated,
    "Heatmap-animate": animated,
    "Histogram-animate": animated,
    "LikertChart-animate": animated,
    "LineChart-animate": animated,
    "MinimapChart-animate": animated,
    "MultiAxisLineChart-animate": animated,
    "OrbitDiagram-animate": animated,
    "PacketFlowChart-animate": animated,
    "PieChart-animate": animated,
    "ProcessSankey-animate": animated,
    "ProportionalSymbolMap-animate": animated,
    "QuadrantChart-animate": animated,
    "RadarChart-animate": animated,
    "RealtimeHeatmap-animate": animated,
    "RealtimeHistogram-animate": animated,
    "RealtimeLineChart-animate": animated,
    "RealtimeSwarmChart-animate": animated,
    "RealtimeWaterfallChart-animate": animated,
    "RidgelinePlot-animate": animated,
    "SankeyDiagram-animate": animated,
    "Scatterplot-animate": animated,
    "ScatterplotMatrix-animate": animated,
    "StackedAreaChart-animate": animated,
    "StackedBarChart-animate": animated,
    "SwarmPlot-animate": animated,
    "SwimlaneChart-animate": animated,
    "TemporalHistogram-animate": animated,
    "TreeDiagram-animate": animated,
    "Treemap-animate": animated,
    "ViolinPlot-animate": animated,
    "WaterfallChart-animate": animated
  }
