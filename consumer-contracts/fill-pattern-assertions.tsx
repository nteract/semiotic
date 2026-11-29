/**
 * Executable server contracts for `styleRules[].style.fillPattern`.
 *
 * One assertion, run once per chart: every serializable field of a pattern
 * must reach the static SVG with its own observable, on each chart whose marks
 * have an interior to tile. A chart that draws only lines, candlesticks or heat
 * cells has nothing to tile, and its render must be left exactly as it was.
 */
import { expect } from "vitest"
import type { ServerPropContract } from "./server-props"
import {
  fillPatternPieCenteredCharts,
  fillPatternUnfillableCharts
} from "./fill-pattern-contracts"
import { fillPatternSeeds } from "./fill-pattern-seeds"
import { renderChartWithEvidence } from "../src/components/server/renderToStaticSVG"

interface Context {
  contract: ServerPropContract
}

const render = (component: string, props: Record<string, unknown>) => {
  const { svg } = renderChartWithEvidence(component, props)
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
  expect(doc.querySelector("parsererror"), `${component}: valid SVG`).toBeNull()
  return { svg, doc }
}

/**
 * Ids are not behavior: the per-render prefix differs between renders of equal
 * charts, and a pattern's id is a hash of its descriptor.
 */
const withoutIds = (svg: string) =>
  svg
    .replace(/semiotic-[a-z0-9]+-/g, "semiotic-ID-")
    .replace(/sfp[a-z0-9]+/g, "sfpID")

const groupsOf = (doc: Document) => [
  ...doc.querySelectorAll("[data-semiotic-fill-pattern]")
]

/** The dashed-stroke paths of uniform patterns, or the per-cell paths of thinned ones. */
const cellPaths = (doc: Document) =>
  groupsOf(doc).flatMap((group) => [...group.querySelectorAll("path[stroke]")])

const pathData = (doc: Document) =>
  cellPaths(doc)
    .map((path) => path.getAttribute("d") ?? "")
    .join("|")

/**
 * Cells drawn across every patterned mark. A uniform pattern is one dashed
 * segment per row run, so its cells are its dashes; a thinned pattern is one
 * short segment per cell.
 */
function cellCount(doc: Document): number {
  let total = 0
  for (const path of cellPaths(doc)) {
    const d = path.getAttribute("d") ?? ""
    const dashes = path.getAttribute("stroke-dasharray")
    if (!dashes) {
      total += (d.match(/M/g) ?? []).length
      continue
    }
    const [dash, gap] = dashes.split(/\s+/).map(Number)
    for (const run of d.split("M").filter(Boolean)) {
      const length = Number(run.split("h")[1])
      total += Math.round((length - dash) / (dash + gap)) + 1
    }
  }
  return total
}

const base = { pitch: 6, size: 3 }

function fillPatternRule({ contract }: Context) {
  const component = contract.component
  const seed = fillPatternSeeds[component]
  expect(seed, `${component}: seed props`).toBeDefined()
  const draw = (fillPattern: unknown) =>
    render(component, {
      ...structuredClone(seed),
      styleRules: [{ style: { fillPattern } }]
    })
  const plain = render(component, structuredClone(seed))

  if (fillPatternUnfillableCharts[component]) {
    // Nothing to tile: the pattern must not disturb the render at all.
    for (const pattern of ["grid", "pulse", base]) {
      const result = draw(pattern)
      expect(groupsOf(result.doc), `${component}: no cells`).toHaveLength(0)
      expect(withoutIds(result.svg), `${component}: render unchanged`).toBe(
        withoutIds(plain.svg)
      )
    }
    return
  }

  // fillPattern: each preset draws cells; "none" switches them off again.
  for (const preset of ["grid", "pulse"]) {
    expect(
      groupsOf(draw(preset).doc).length,
      `${component}: "${preset}" must draw cells`
    ).toBeGreaterThan(0)
  }
  expect(
    groupsOf(plain.doc),
    `${component}: no pattern without a rule`
  ).toHaveLength(0)
  expect(
    withoutIds(draw("none").svg),
    `${component}: "none" restores the solid fill`
  ).toBe(withoutIds(plain.svg))

  // pitch, size, scale, color, opacity, background, backgroundOpacity, cell
  // (a named shape): one pattern, one observable each.
  const full = draw({ ...base, anchor: "plot" })
  const styled = draw({
    cell: "square",
    pitch: [6, 9],
    size: 3,
    scale: 0.5,
    color: "#123456",
    opacity: 0.5,
    background: "#abcdef",
    backgroundOpacity: 0.3,
    anchor: "plot"
  })
  const styledPaths = cellPaths(styled.doc)
  expect(styledPaths.length, `${component}: styled cells`).toBeGreaterThan(0)
  for (const path of styledPaths) {
    expect(path.getAttribute("stroke-linecap"), "cell: square marks").toBe(
      "butt"
    )
    // size × scale = 1.5 px marks; pitch[0] × scale = 3 px columns.
    expect(path.getAttribute("stroke-width"), "size and scale").toBe("1.5")
    expect(path.getAttribute("stroke-dasharray"), "pitch and scale").toBe(
      "1.5 1.5"
    )
    expect(path.getAttribute("stroke"), "color").toBe("#123456")
    // pitch[1] × scale = 4.5 px rows: every row sits a whole number of rows apart.
    const rows = [
      ...new Set(
        [...(path.getAttribute("d") ?? "").matchAll(/M[-\d.]+ ([-\d.]+)/g)].map(
          (m) => Number(m[1])
        )
      )
    ].sort((a, b) => a - b)
    for (let i = 1; i < rows.length; i++) {
      const steps = (rows[i] - rows[i - 1]) / 4.5
      expect(
        Math.abs(steps - Math.round(steps)),
        "pitch: row spacing"
      ).toBeLessThan(0.01)
    }
  }
  const plainOpacity = Number(
    groupsOf(full.doc)[0].getAttribute("opacity") ?? 1
  )
  expect(
    Number(groupsOf(styled.doc)[0].getAttribute("opacity")),
    "opacity multiplies the mark's own"
  ).toBeCloseTo(plainOpacity * 0.5, 5)
  expect(styled.svg, "background").toContain("#abcdef")
  expect(styled.svg, "backgroundOpacity").toMatch(
    /fill-opacity="0\.3"|fill-opacity:0\.3/
  )
  expect(full.svg, "no backdrop by default").not.toContain("#abcdef")

  // fit, padding, anchor: each changes which cells a mark holds. A mark wider
  // than two cells cannot fit whole in any cell next to an edge, and a padding
  // wider than a cell clears every such cell, wherever the lattice falls.
  const wide = { pitch: 5, size: 11, anchor: "plot", padding: 0 }
  expect(
    cellCount(draw({ ...wide, fit: "center" }).doc),
    "fit: center keeps the edge cells that whole drops"
  ).toBeGreaterThan(cellCount(draw({ ...wide, fit: "whole" }).doc))
  expect(
    cellCount(draw({ ...base, anchor: "plot", padding: 6 }).doc),
    "padding clears the edge"
  ).toBeLessThan(cellCount(full.doc))
  // A 7 px pitch rarely divides a mark's extent, so centering shifts the lattice.
  const anchored = (anchor: string) =>
    pathData(draw({ pitch: 7, size: 3, anchor }).doc)
  if (fillPatternPieCenteredCharts.includes(component)) {
    // A wedge's own lattice is centered on the pie, which is the plot origin.
    expect(anchored("mark"), "anchor: the pie's lattice is the plot's").toBe(
      anchored("plot")
    )
  } else {
    expect(anchored("mark"), "anchor moves the lattice").not.toBe(
      anchored("plot")
    )
  }

  // density: a share, then a ramp whose ends, direction and order all matter.
  const fullCells = cellCount(full.doc)
  const half = draw({ ...base, anchor: "plot", density: 0.5 })
  expect(cellCount(half.doc), "density keeps a share").toBeLessThan(fullCells)
  expect(cellCount(half.doc)).toBeGreaterThan(0)
  expect(
    cellPaths(half.doc)[0].getAttribute("stroke-dasharray"),
    "thinned cells are drawn one by one"
  ).toBeNull()
  const ramp = (density: Record<string, unknown>) =>
    pathData(draw({ ...base, anchor: "plot", density }).doc)
  const up = ramp({ from: 1, to: 0.1, direction: "up", order: "ordered" })
  const down = ramp({ from: 1, to: 0.1, direction: "down", order: "ordered" })
  expect(down, "density.direction").not.toBe(up)
  expect(
    ramp({ from: 0.1, to: 1, direction: "up", order: "ordered" }),
    "density.from and density.to"
  ).toBe(down)
  expect(
    ramp({ from: 1, to: 0.1, direction: "up", order: "random" }),
    "density.order"
  ).not.toBe(up)

  // density.edge: with no coverage at all, the only cells left are the ones on
  // the edge the ramp ends at, and every patterned mark has at least one.
  const sparse = (edge: boolean) =>
    cellCount(
      draw({ ...base, anchor: "plot", density: { from: 0, to: 0, edge } }).doc
    )
  expect(sparse(false), "no coverage, no cells").toBe(0)
  expect(sparse(true), "density.edge keeps the edge row").toBeGreaterThan(0)

  // opacity as a ramp: cells shade across the mark. Every patterned mark here
  // holds more than one row (the density direction check above relies on it
  // too), so the direction and the ends each change which cells are fainter.
  const shaded = (opacity: Record<string, unknown>) =>
    withoutIds(draw({ ...base, anchor: "plot", opacity }).svg)
  const shadeUp = shaded({ from: 1, to: 0.2, direction: "up" })
  expect(shadeUp, "opacity ramp shades the cells").not.toBe(withoutIds(full.svg))
  expect(shaded({ from: 1, to: 0.2, direction: "down" }), "opacity.direction").not.toBe(shadeUp)
  expect(shaded({ from: 0.6, to: 0.2, direction: "up" }), "opacity.from").not.toBe(shadeUp)
  expect(shaded({ from: 1, to: 0.6, direction: "up" }), "opacity.to").not.toBe(shadeUp)

  // motion: static SVG draws the pattern's one still frame, the pattern at
  // rest. `amount` sets how far a canvas pulse fades and `period` how fast, so
  // neither changes the still frame.
  const moving = (motion: unknown) =>
    withoutIds(draw({ ...base, anchor: "plot", motion }).svg)
  expect(moving({ amount: 1 }), "motion draws its still frame").toBe(withoutIds(full.svg))
  expect(moving({ amount: 0.1 }), "motion.amount leaves the still frame").toBe(moving({ amount: 1 }))
  expect(
    moving({ amount: 1, period: 400 }),
    "motion.period does not change the still frame"
  ).toBe(moving({ amount: 1, period: 4000 }))
  expect(moving(false), "motion: false is no motion").toBe(withoutIds(full.svg))

  // cell (a pictogram): every part field reaches the repeated tile.
  const pictogram = (anchor?: [number, number]) =>
    draw({
      pitch: 6,
      size: 3,
      cell: {
        viewBox: [10, 20],
        ...(anchor && { anchor }),
        parts: [
          {
            d: "M1,1H9V19H1Z",
            fill: "#fedcba",
            stroke: "#0a0b0c",
            strokeWidth: 2,
            opacity: 0.5,
            strokeLinecap: "round",
            strokeLinejoin: "bevel"
          }
        ]
      }
    })
  const tiled = pictogram()
  const part = tiled.doc.querySelector("pattern path")
  expect(part, `${component}: pictogram tile`).not.toBeNull()
  expect(part!.getAttribute("d"), "cell.parts[].d").toBe("M1,1H9V19H1Z")
  expect(part!.getAttribute("fill"), "cell.parts[].fill").toBe("#fedcba")
  expect(part!.getAttribute("stroke"), "cell.parts[].stroke").toBe("#0a0b0c")
  expect(part!.getAttribute("stroke-width"), "cell.parts[].strokeWidth").toBe(
    "2"
  )
  expect(part!.getAttribute("opacity"), "cell.parts[].opacity").toBe("0.5")
  expect(
    part!.getAttribute("stroke-linecap"),
    "cell.parts[].strokeLinecap"
  ).toBe("round")
  expect(
    part!.getAttribute("stroke-linejoin"),
    "cell.parts[].strokeLinejoin"
  ).toBe("bevel")
  // A 3 px mark from a 20-unit-tall viewBox draws at 3/20 scale.
  expect(
    part!.parentElement!.getAttribute("transform"),
    "cell.viewBox"
  ).toContain("scale(0.15)")
  // A cell centers its pictogram: the definition's own anchor does not move it.
  expect(withoutIds(pictogram([0.5, 1]).svg), "cell.anchor").toBe(
    withoutIds(tiled.svg)
  )
}

export const fillPatternAssertions: Record<string, (context: Context) => void> =
  {
    "AreaChart-fill-pattern": fillPatternRule,
    "BarChart-fill-pattern": fillPatternRule,
    "BoxPlot-fill-pattern": fillPatternRule,
    "BubbleChart-fill-pattern": fillPatternRule,
    "BumpChart-fill-pattern": fillPatternRule,
    "CandlestickChart-fill-pattern": fillPatternRule,
    "ChordDiagram-fill-pattern": fillPatternRule,
    "ChoroplethMap-fill-pattern": fillPatternRule,
    "CirclePack-fill-pattern": fillPatternRule,
    "CollisionSwarmChart-fill-pattern": fillPatternRule,
    "ConnectedScatterplot-fill-pattern": fillPatternRule,
    "DifferenceChart-fill-pattern": fillPatternRule,
    "DistanceCartogram-fill-pattern": fillPatternRule,
    "DonutChart-fill-pattern": fillPatternRule,
    "DotPlot-fill-pattern": fillPatternRule,
    "EventDropChart-fill-pattern": fillPatternRule,
    "FlowMap-fill-pattern": fillPatternRule,
    "ForceDirectedGraph-fill-pattern": fillPatternRule,
    "FunnelChart-fill-pattern": fillPatternRule,
    "GaltonBoardChart-fill-pattern": fillPatternRule,
    "GaugeChart-fill-pattern": fillPatternRule,
    "GroupedBarChart-fill-pattern": fillPatternRule,
    "Heatmap-fill-pattern": fillPatternRule,
    "Histogram-fill-pattern": fillPatternRule,
    "LikertChart-fill-pattern": fillPatternRule,
    "LineChart-fill-pattern": fillPatternRule,
    "MinimapChart-fill-pattern": fillPatternRule,
    "MultiAxisLineChart-fill-pattern": fillPatternRule,
    "OrbitDiagram-fill-pattern": fillPatternRule,
    "PacketFlowChart-fill-pattern": fillPatternRule,
    "PieChart-fill-pattern": fillPatternRule,
    "ProcessFlowChart-fill-pattern": fillPatternRule,
    "ProcessSankey-fill-pattern": fillPatternRule,
    "ProportionalSymbolMap-fill-pattern": fillPatternRule,
    "QuadrantChart-fill-pattern": fillPatternRule,
    "RadarChart-fill-pattern": fillPatternRule,
    "RealtimeHeatmap-fill-pattern": fillPatternRule,
    "RealtimeHistogram-fill-pattern": fillPatternRule,
    "RealtimeLineChart-fill-pattern": fillPatternRule,
    "RealtimeSwarmChart-fill-pattern": fillPatternRule,
    "RealtimeWaterfallChart-fill-pattern": fillPatternRule,
    "RidgelinePlot-fill-pattern": fillPatternRule,
    "SankeyDiagram-fill-pattern": fillPatternRule,
    "Scatterplot-fill-pattern": fillPatternRule,
    "ScatterplotMatrix-fill-pattern": fillPatternRule,
    "StackedAreaChart-fill-pattern": fillPatternRule,
    "StackedBarChart-fill-pattern": fillPatternRule,
    "SwarmPlot-fill-pattern": fillPatternRule,
    "SwimlaneChart-fill-pattern": fillPatternRule,
    "TemporalHistogram-fill-pattern": fillPatternRule,
    "TreeDiagram-fill-pattern": fillPatternRule,
    "Treemap-fill-pattern": fillPatternRule,
    "UnitPileChart-fill-pattern": fillPatternRule,
    "ViolinPlot-fill-pattern": fillPatternRule,
    "WaterfallChart-fill-pattern": fillPatternRule
  }
