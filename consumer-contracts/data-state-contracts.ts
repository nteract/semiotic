/**
 * Coverage metadata for `styleRules[].style.dataState`: one behavior contract
 * per chart that carries the `styleRules` wire schema. Source-only (no test
 * runtime), so the server prop inventory can read it.
 */
import { fillPatternSeeds } from "./fill-pattern-seeds"

export const dataStatePath = "styleRules[].style.dataState"

/**
 * Charts whose styled marks have no way to show a state: heat cells and
 * candlesticks. The contract there is that the state changes nothing.
 */
export const dataStateUnmarkedCharts: Readonly<Record<string, string>> = {
  CandlestickChart: "candlestick bodies and wicks",
  Heatmap: "heat cells",
  RealtimeHeatmap: "heat cells"
}

/** Every chart carrying the `styleRules` wire schema. */
export const dataStateCharts: readonly string[] = Object.keys(fillPatternSeeds)

export const dataStateContracts = dataStateCharts.map((component) => ({
  id: `${component}-data-state`,
  component,
  props: [dataStatePath],
  observable: dataStateUnmarkedCharts[component]
    ? `This chart draws ${dataStateUnmarkedCharts[component]}, which have no look for a state: the render is byte-identical.`
    : '"projected" and "pending" each change the SVG in the way their mark type shows a state (a shaded grid, a dash, or a dashed outline; faded or pulsing), "settled" and a later "settled" rule leave the render as it was, a dash the rules set themselves is kept, and a theme\'s dataStates replaces the default look.'
}))
