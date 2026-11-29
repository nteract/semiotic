/**
 * Executable server contracts for `styleRules[].style.dataState`.
 *
 * One assertion, run once per chart. Which look a chart shows depends on its
 * marks, so the assertion checks what holds for every mark type: a state other
 * than "settled" changes the render in one of the documented ways, "settled"
 * changes nothing, keys the rules set themselves are kept, and a theme's
 * `dataStates` is drawn in place of the default look.
 */
import { expect } from "vitest"
import type { ServerPropContract } from "./server-props"
import { dataStateUnmarkedCharts } from "./data-state-contracts"
import { fillPatternSeeds } from "./fill-pattern-seeds"
import { renderChartWithEvidence } from "../src/components/server/renderToStaticSVG"

interface Context {
  contract: ServerPropContract
}

const withoutIds = (svg: string) =>
  svg
    .replace(/semiotic-[a-z0-9]+-/g, "semiotic-ID-")
    .replace(/sfp[a-z0-9]+/g, "sfpID")

function dataStateRule({ contract }: Context) {
  const component = contract.component
  const seed = fillPatternSeeds[component]
  expect(seed, `${component}: seed props`).toBeDefined()
  const render = (theme: unknown, styles: Array<Record<string, unknown>>) => {
    const { svg } = renderChartWithEvidence(component, {
      ...structuredClone(seed),
      ...(theme !== undefined && { theme }),
      ...(styles.length > 0 && { styleRules: styles.map((style) => ({ style })) })
    })
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    expect(doc.querySelector("parsererror"), `${component}: valid SVG`).toBeNull()
    return { svg: withoutIds(svg), doc }
  }
  const draw = (...styles: Array<Record<string, unknown>>) => render(undefined, styles)
  const plain = draw()
  const projected = draw({ dataState: "projected" })
  const pending = draw({ dataState: "pending" })
  /** The default projected dashes: an outline or a line, or a point's outline. */
  const defaultDashes = (doc: Document) =>
    doc.querySelectorAll('[stroke-dasharray="4 4"], [stroke-dasharray="2 2"]').length

  // The token itself never reaches the markup.
  for (const result of [projected, pending]) {
    expect(result.svg, `${component}: the token is not serialized`).not.toMatch(/data-?state/i)
  }
  // Settled data is the default look, and resets an earlier rule.
  expect(draw({ dataState: "settled" }).svg, `${component}: "settled" is the plain render`).toBe(plain.svg)
  expect(
    draw({ dataState: "projected" }, { dataState: "settled" }).svg,
    `${component}: a later "settled" resets the state`
  ).toBe(plain.svg)

  if (dataStateUnmarkedCharts[component]) {
    expect(projected.svg, `${component}: no look for a state`).toBe(plain.svg)
    expect(pending.svg, `${component}: no look for a state`).toBe(plain.svg)
    return
  }

  // Projected: a dashed line, outline, or point outline.
  expect(projected.svg, `${component}: "projected" changes the render`).not.toBe(plain.svg)
  const dashed = defaultDashes(projected.doc)
  expect(dashed, `${component}: a projection is dashed`).toBeGreaterThan(0)

  // Pending: its own look, different from both, and never dashed.
  expect(pending.svg, `${component}: "pending" changes the render`).not.toBe(plain.svg)
  expect(pending.svg, `${component}: "pending" is not "projected"`).not.toBe(projected.svg)
  expect(defaultDashes(pending.doc), `${component}: pending data is not dashed`).toBe(0)

  // A dash the rules set themselves is kept; the state adds only what is missing.
  const own = draw({ dataState: "projected", strokeDasharray: "1 5" })
  expect(defaultDashes(own.doc), `${component}: the rule's dash wins`).toBe(0)
  expect(own.doc.querySelectorAll('[stroke-dasharray="1 5"]').length).toBeGreaterThan(0)

  // A theme's looks replace the defaults, on every mark type.
  const themed = render(
    {
      dataStates: {
        projected: {
          fill: { stroke: "mark", strokeWidth: 1, strokeDasharray: "1 3" },
          line: { strokeDasharray: "1 3" },
          point: { stroke: "mark", strokeWidth: 1, strokeDasharray: "1 3" }
        }
      }
    },
    [{ dataState: "projected" }]
  )
  expect(defaultDashes(themed.doc), `${component}: the theme's look replaces the default`).toBe(0)
  expect(themed.doc.querySelectorAll('[stroke-dasharray="1 3"]').length, `${component}: the theme's dash`).toBeGreaterThan(0)
}

// Written out, not computed: the server prop inventory reads these keys from source.
export const dataStateAssertions: Record<string, (context: Context) => void> =
  {
    "AreaChart-data-state": dataStateRule,
    "BarChart-data-state": dataStateRule,
    "BoxPlot-data-state": dataStateRule,
    "BubbleChart-data-state": dataStateRule,
    "BumpChart-data-state": dataStateRule,
    "CandlestickChart-data-state": dataStateRule,
    "ChordDiagram-data-state": dataStateRule,
    "ChoroplethMap-data-state": dataStateRule,
    "CirclePack-data-state": dataStateRule,
    "CollisionSwarmChart-data-state": dataStateRule,
    "ConnectedScatterplot-data-state": dataStateRule,
    "DifferenceChart-data-state": dataStateRule,
    "DistanceCartogram-data-state": dataStateRule,
    "DonutChart-data-state": dataStateRule,
    "DotPlot-data-state": dataStateRule,
    "EventDropChart-data-state": dataStateRule,
    "FlowMap-data-state": dataStateRule,
    "ForceDirectedGraph-data-state": dataStateRule,
    "FunnelChart-data-state": dataStateRule,
    "GaltonBoardChart-data-state": dataStateRule,
    "GaugeChart-data-state": dataStateRule,
    "GroupedBarChart-data-state": dataStateRule,
    "Heatmap-data-state": dataStateRule,
    "Histogram-data-state": dataStateRule,
    "LikertChart-data-state": dataStateRule,
    "LineChart-data-state": dataStateRule,
    "MinimapChart-data-state": dataStateRule,
    "MultiAxisLineChart-data-state": dataStateRule,
    "OrbitDiagram-data-state": dataStateRule,
    "PacketFlowChart-data-state": dataStateRule,
    "PieChart-data-state": dataStateRule,
    "ProcessFlowChart-data-state": dataStateRule,
    "ProcessSankey-data-state": dataStateRule,
    "ProportionalSymbolMap-data-state": dataStateRule,
    "QuadrantChart-data-state": dataStateRule,
    "RadarChart-data-state": dataStateRule,
    "RealtimeHeatmap-data-state": dataStateRule,
    "RealtimeHistogram-data-state": dataStateRule,
    "RealtimeLineChart-data-state": dataStateRule,
    "RealtimeSwarmChart-data-state": dataStateRule,
    "RealtimeWaterfallChart-data-state": dataStateRule,
    "RidgelinePlot-data-state": dataStateRule,
    "SankeyDiagram-data-state": dataStateRule,
    "Scatterplot-data-state": dataStateRule,
    "ScatterplotMatrix-data-state": dataStateRule,
    "StackedAreaChart-data-state": dataStateRule,
    "StackedBarChart-data-state": dataStateRule,
    "SwarmPlot-data-state": dataStateRule,
    "SwimlaneChart-data-state": dataStateRule,
    "TemporalHistogram-data-state": dataStateRule,
    "TreeDiagram-data-state": dataStateRule,
    "Treemap-data-state": dataStateRule,
    "UnitPileChart-data-state": dataStateRule,
    "ViolinPlot-data-state": dataStateRule,
    "WaterfallChart-data-state": dataStateRule
  }
