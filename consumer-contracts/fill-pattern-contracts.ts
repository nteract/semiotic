/**
 * Coverage metadata for `styleRules[].style.fillPattern`: one behavior
 * contract per chart that carries the `styleRules` wire schema. Source-only
 * (no test runtime), so the server prop inventory can read it.
 */
import { fillPatternSeeds } from "./fill-pattern-seeds"

const FILL_PATTERN = "styleRules[].style.fillPattern"

/** Every serializable pattern field the static SVG must honor. */
export const fillPatternPaths: readonly string[] = [
  "",
  ".cell",
  ".cell.viewBox",
  ".cell.anchor",
  ".cell.parts",
  ".cell.parts[].d",
  ".cell.parts[].fill",
  ".cell.parts[].stroke",
  ".cell.parts[].strokeWidth",
  ".cell.parts[].opacity",
  ".cell.parts[].strokeLinecap",
  ".cell.parts[].strokeLinejoin",
  ".pitch",
  ".size",
  ".scale",
  ".color",
  ".opacity",
  ".opacity.from",
  ".opacity.to",
  ".opacity.direction",
  ".background",
  ".backgroundOpacity",
  ".density",
  ".density.from",
  ".density.to",
  ".density.direction",
  ".density.order",
  ".density.edge",
  ".fit",
  ".anchor",
  ".padding",
  ".motion",
  ".motion.amount"
].map((path) => `${FILL_PATTERN}${path}`)

/** `snap` rounds marks to device pixels, which only a canvas has. */
export const fillPatternSnapPath = `${FILL_PATTERN}.snap`

/** `motion.period` sets how fast cells pulse, which only a running canvas shows. */
export const fillPatternMotionPeriodPath = `${FILL_PATTERN}.motion.period`

/**
 * Charts whose styled marks have no interior to tile. A pattern is a no-op
 * there by design, and the contract is that it changes nothing.
 */
export const fillPatternUnfillableCharts: Readonly<Record<string, string>> = {
  CandlestickChart: "candlestick bodies and wicks",
  FlowMap: "flow lines",
  Heatmap: "heat cells",
  MultiAxisLineChart: "lines",
  RealtimeHeatmap: "heat cells",
  RealtimeLineChart: "lines"
}

/**
 * Charts whose wedges anchor their lattice on the pie center, which is also
 * the plot origin: `anchor: "mark"` and `"plot"` name the same lattice there.
 */
export const fillPatternPieCenteredCharts: readonly string[] = [
  "PieChart",
  "DonutChart",
  "GaugeChart"
]

/** Every chart carrying the `styleRules` wire schema. */
export const fillPatternCharts: readonly string[] =
  Object.keys(fillPatternSeeds)

export const fillPatternContracts = fillPatternCharts.map((component) => ({
  id: `${component}-fill-pattern`,
  component,
  props: fillPatternPaths,
  observable: fillPatternUnfillableCharts[component]
    ? `This chart draws ${fillPatternUnfillableCharts[component]}, which have no interior to tile: a fill pattern leaves the render byte-identical.`
    : 'Cells are drawn over an unfilled mark; pitch, size, scale, color, opacity and its shade ramp, backdrop, density ramp and its edge row, fit, padding, anchor, named and pictogram cells each change the SVG as documented; a moving pattern serializes its still frame (the pattern at rest); and "none" restores the solid fill.'
}))

export const fillPatternExclusions = fillPatternCharts.flatMap((component) => [{
  component,
  prop: fillPatternMotionPeriodPath,
  status: "intentionally-client-only" as const,
  reason:
    "A moving pattern pulses only on a running canvas. Static SVG draws its one still frame, which is the same for every period (consumer-contracts/fill-pattern-assertions.tsx pins that)."
}, {
  component,
  prop: fillPatternSnapPath,
  status: "intentionally-client-only" as const,
  reason:
    "Device-pixel snapping needs a canvas backing store. Static SVG is resolution-independent and always draws the exact pitch and size (src/components/stream/fillPattern/paint.test.tsx pins both paths)."
}])
