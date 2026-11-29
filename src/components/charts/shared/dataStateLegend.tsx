/**
 * A legend key for data states: what settled, pending and projected marks mean.
 *
 * `legend={dataStateLegend()}` adds the key after a chart's own legend. The
 * default swatches are drawn here by hand, so the key costs a chart nothing
 * beyond this module: it does not load the fill-pattern engine. A chart that
 * gives its states its own looks (a theme's `dataStates`) passes matching
 * `swatches`.
 */
import * as React from "react"
import type { CategoricalLegendConfig, LegendItem } from "../../types/legendTypes"
import { DATA_STATES, type DataState } from "./dataState"

/** What a custom swatch is drawn for. */
export interface DataStateSwatchContext {
  state: DataState
  mark: "fill" | "line" | "point"
  color: string
  /** The swatch box, in px. */
  size: number
}

export interface DataStateLegendOptions {
  /** The states to list, in order. @default ["settled", "pending", "projected"] */
  states?: readonly DataState[]
  /** A label per state. @default "Settled", "Pending", "Projected" */
  labels?: Partial<Record<DataState, string>>
  /** Swatch color. Defaults to the theme's text color: the key explains a look, not a series. */
  color?: string
  /** The mark the swatches imitate: a filled mark, a line, or a point. @default "fill" */
  mark?: "fill" | "line" | "point"
  /** Heading above the key. @default "" (none) */
  label?: string
  /**
   * Draw a state's swatch yourself, as an SVG element in a `size` px box:
   * for a chart whose theme gives that state its own look.
   */
  swatches?: Partial<Record<DataState, (context: DataStateSwatchContext) => React.ReactElement>>
}

const DEFAULT_LABELS: Record<DataState, string> = {
  settled: "Settled",
  pending: "Pending",
  projected: "Projected"
}

/** Swatch box: a 4 by 4 lattice of 3 px squares on a 4 px pitch, as patterns draw by default. */
const BOX = 16
const PITCH = 4
const CELL = 3
/** Row opacities, top to bottom: the default shade, faint at the top. */
const SHADE = [0.35, 0.55, 0.8, 1]

/** The shaded lattice, one path per row. */
function shadedGrid(color: string): React.ReactElement {
  return (
    <g>
      {SHADE.map((opacity, row) => {
        let d = ""
        for (let col = 0; col < BOX / PITCH; col++) {
          d += `M${col * PITCH + 0.5} ${row * PITCH + 0.5}h${CELL}v${CELL}h-${CELL}z`
        }
        return <path key={row} d={d} fill={color} opacity={opacity} />
      })}
    </g>
  )
}

function swatch(state: DataState, mark: "fill" | "line" | "point", color: string): React.ReactElement {
  if (mark === "line") {
    return (
      <line
        x1={0} y1={BOX / 2} x2={BOX} y2={BOX / 2}
        stroke={color}
        strokeWidth={2}
        strokeOpacity={state === "pending" ? 0.5 : undefined}
        strokeDasharray={state === "projected" ? "4 4" : undefined}
      />
    )
  }
  if (mark === "point") {
    return state === "projected"
      ? <circle cx={BOX / 2} cy={BOX / 2} r={5} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={1} strokeDasharray="2 2" />
      : <circle cx={BOX / 2} cy={BOX / 2} r={5} fill={color} fillOpacity={state === "pending" ? 0.5 : undefined} />
  }
  if (state === "pending") return shadedGrid(color)
  if (state === "projected") {
    return (
      <g>
        <rect x={0.5} y={0.5} width={BOX - 1} height={BOX - 1} fill="none" stroke={color} strokeWidth={1} strokeDasharray="4 4" />
        {shadedGrid(color)}
      </g>
    )
  }
  return <rect width={BOX} height={BOX} fill={color} />
}

/**
 * A legend group that explains the data states a chart uses. Pass it as
 * `legend`: it follows the chart's own categories, and takes no part in
 * legend hover or isolation, because a state is not a series.
 *
 * @example
 * ```tsx
 * <LineChart
 *   data={series}
 *   styleRules={[{ when: { axis: "x", gte: now }, style: { dataState: "projected" } }]}
 *   legend={dataStateLegend({ states: ["settled", "projected"], mark: "line" })}
 * />
 * ```
 */
export function dataStateLegend(options: DataStateLegendOptions = {}): CategoricalLegendConfig {
  const { labels, color = "var(--semiotic-text, #333)", mark = "fill", label = "", swatches } = options
  const states = (options.states ?? DATA_STATES).filter((state) => DATA_STATES.includes(state))
  const items: LegendItem[] = states.map((state) => ({
    label: labels?.[state] ?? DEFAULT_LABELS[state],
    color,
    dataState: state
  }))
  return {
    legendGroups: [{
      label,
      items,
      interactive: false,
      styleFn: () => ({}),
      type: (item) => {
        const state = item.dataState as DataState
        const custom = swatches?.[state]
        return custom ? custom({ state, mark, color, size: BOX }) : swatch(state, mark, color)
      }
    }]
  }
}
