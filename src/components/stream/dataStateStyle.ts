/**
 * How a mark draws its `dataState`.
 *
 * A style names the state; this module turns it into the style the mark is
 * painted with, by mark type (a filled mark, a line, a point). It runs where
 * marks are painted (canvas and SVG share one choke point), because only
 * there is the mark type known.
 *
 * The looks are a table: Semiotic's defaults, which a theme's `dataStates`
 * replaces per state and mark type.
 *
 * Eager, and small on purpose: the fill-pattern engine it points filled
 * marks at still loads on first use.
 */
import { DATA_STATES, dataStateRuleKeys, setStateGradientPaint, stateGradientPaint, type DataState } from "../charts/shared/dataState"
import { isFillableNodeType, pendingFillPatternStyle } from "./fillPattern/runtime"
import type { FillPatternSpec } from "./fillPattern/types"
import { SHADED_FILL_PATTERN } from "./fillPattern/presetPatterns"
import type { Style } from "./types"

/** The three ways a mark can show a state. */
export type DataStateMarkKind = "fill" | "line" | "point"

/** What a state changes on a mark. Every key is optional. */
export interface DataStateLook {
  /** Texture for the interior, taken only when the style sets none. */
  fillPattern?: FillPatternSpec
  /** `"none"` empties the interior (an outline only). */
  fill?: "none"
  /** Multiplies the mark's own `fillOpacity`. Also what shows if a texture cannot be drawn. */
  fillOpacity?: number
  /** Multiplies the mark's own `strokeOpacity`. */
  strokeOpacity?: number
  /** `"mark"` outlines the mark in its own fill color. */
  stroke?: "mark"
  /** The outline is at least this wide. */
  strokeWidth?: number
  /** Taken only when the style sets none. */
  strokeDasharray?: string
  strokeLinecap?: "butt" | "round" | "square"
  /** Multiplies a point's radius. */
  radius?: number
}

/** A look for each mark type of one state. */
export type DataStateLookSet = Record<DataStateMarkKind, DataStateLook>

/**
 * Replacement looks, as a theme's `dataStates` carries them: any state, any
 * mark type. A look given here replaces the default for that state and mark
 * type whole; the others keep the defaults.
 */
export type DataStateLooks = Partial<Record<DataState, Partial<DataStateLookSet>>>

/**
 * The default looks. `fill` is never changed: it is the mark's color, and a
 * state is always drawn in it.
 */
export const DATA_STATE_LOOKS: Record<DataState, DataStateLookSet> = {
  settled: { fill: {}, line: {}, point: {} },
  pending: {
    fill: { fillPattern: "pulse", fillOpacity: 0.3 },
    line: { strokeOpacity: 0.5 },
    point: { fillOpacity: 0.5 }
  },
  projected: {
    fill: { fillPattern: SHADED_FILL_PATTERN, fillOpacity: 0, stroke: "mark", strokeWidth: 1, strokeDasharray: "4 4" },
    line: { strokeDasharray: "4 4" },
    point: { fillOpacity: 0.2, stroke: "mark", strokeWidth: 1, strokeDasharray: "2 2" }
  }
}

/** The look a state takes on a mark type: the theme's, else the default. */
export function dataStateLook(
  state: DataState,
  kind: DataStateMarkKind,
  looks?: DataStateLooks | null
): DataStateLook {
  return looks?.[state]?.[kind] ?? DATA_STATE_LOOKS[state][kind]
}

const paintable = (value: unknown): value is string =>
  typeof value === "string" && value !== "" && value !== "none" && value !== "transparent"

/**
 * The look a scene node type takes, or `null` for a mark with no way to show
 * a state (pictograms, heat cells, candlesticks): the token is dropped there.
 */
export function dataStateMarkKind(type: string | undefined, style: Style): DataStateMarkKind | null {
  switch (type) {
    case "line":
      return "line"
    case "point":
    case "symbol":
      return "point"
    case "connector":
    case "curved":
      // Drawn as a filled band when it has a fill, as a stroke otherwise.
      return paintable(style.fill) ? "fill" : "line"
    default:
      return isFillableNodeType(type) ? "fill" : null
  }
}

/** A style with its state applied, and the factor to scale a point's radius by. */
export interface ExpandedDataState {
  style: Style
  radius: number
}

type ByKind = Partial<Record<DataStateMarkKind | "none", ExpandedDataState>>

/** Expansions per looks table (the defaults under their own key), then per style. */
let cache: WeakMap<object, WeakMap<Style, ByKind>> | null = null
let warnedFill = false

/**
 * Was this style produced by a state's look? Its `fillOpacity` is then what
 * the state shows when no texture can be drawn (too small a mark, an engine
 * still loading), so a caller keeps the interior instead of emptying it.
 */
export function isDataStateLook(style: Style): boolean {
  return stateGradientPaint(style) !== undefined
}

/** Keep the state fallback while the pattern engine loads. */
export function loadingPatternStyle(style: Style): Style {
  return isDataStateLook(style) ? { ...style, fillPattern: undefined } : pendingFillPatternStyle(style)
}

function expand(style: Style, kind: DataStateMarkKind | null, looks: DataStateLooks | null | undefined): ExpandedDataState {
  const state = style.dataState
  // The token never reaches a renderer: some serialize every style key.
  const out: Style = { ...style, dataState: undefined }
  if (!state || !DATA_STATES.includes(state) || !kind) return { style: out, radius: 1 }
  const look = dataStateLook(state, kind, looks)
  if (Object.keys(look).length === 0) return { style: out, radius: 1 }
  // A hatch or a canvas pattern is not a color a texture or outline can take.
  if (style.fill != null && typeof style.fill !== "string") {
    if (process.env.NODE_ENV !== "production" && !warnedFill) {
      warnedFill = true
      console.warn("[Semiotic] dataState needs a color `fill`; a mark with a hatch or pattern fill keeps its own look.")
    }
    return { style: out, radius: 1 }
  }
  // Keys the style rules set themselves, recorded when the rules were merged.
  const own = dataStateRuleKeys(style)
  const color = paintable(style.fill) ? style.fill : paintable(style.stroke) ? style.stroke : undefined

  if (look.fillPattern !== undefined && style.fillPattern == null) out.fillPattern = look.fillPattern
  if (look.fill === "none" && !own?.includes("fill")) out.fill = "none"
  for (const key of ["fillOpacity", "strokeOpacity"] as const) {
    const multiplier = look[key]
    if (multiplier !== undefined && !own?.includes(key)) out[key] = (style[key] ?? 1) * multiplier
  }
  if (look.stroke === "mark" && color && !own?.includes("stroke")) out.stroke = color
  if (look.strokeWidth !== undefined && !own?.includes("strokeWidth")) {
    out.strokeWidth = Math.max(style.strokeWidth ?? 0, look.strokeWidth)
  }
  if (look.strokeDasharray !== undefined && style.strokeDasharray == null) {
    out.strokeDasharray = look.strokeDasharray
  }
  if (look.strokeLinecap !== undefined && style.strokeLinecap == null) {
    out.strokeLinecap = look.strokeLinecap
  }
  // The backdrop keeps its original ink even when the pattern clears the flat
  // fill. Gradient stops own the base alpha, so only the state's multiplier applies.
  setStateGradientPaint(out, {
    color: color ?? "#4e79a7",
    opacity: out.fill === "none" ? 0 : own?.includes("fillOpacity") ? style.fillOpacity ?? 1 : look.fillOpacity ?? 1
  })
  return { style: out, radius: look.radius !== undefined && !own?.includes("r") ? look.radius : 1 }
}

const DEFAULT_LOOKS_KEY = {}

/**
 * The style a mark with a `dataState` is painted with, under the default
 * looks or a theme's. Cached per looks table, style object and mark kind, so
 * a repaint allocates nothing.
 */
export function expandDataState(
  style: Style,
  kind: DataStateMarkKind | null,
  looks?: DataStateLooks | null
): ExpandedDataState {
  if (!cache) cache = new WeakMap()
  const table = looks ?? DEFAULT_LOOKS_KEY
  let byStyle = cache.get(table)
  if (!byStyle) cache.set(table, (byStyle = new WeakMap()))
  let byKind = byStyle.get(style)
  if (!byKind) byStyle.set(style, (byKind = {}))
  const key = kind ?? "none"
  const hit = byKind[key]
  if (hit) {
    // Enter and exit fades rewrite the mark's opacity on its style in place.
    hit.style.opacity = style.opacity
    return hit
  }
  return (byKind[key] = expand(style, kind, looks))
}

/**
 * A node's style as it is painted: its `dataState` resolved for its mark
 * type. For paint paths that assemble a mark outside the shared choke point
 * (a connector band, a physics body).
 */
export function paintStyleOf(
  node: { type?: string; style?: Style },
  kind?: DataStateMarkKind,
  looks?: DataStateLooks | null
): Style {
  const style = node.style ?? {}
  return style.dataState == null
    ? style
    : expandDataState(style, kind ?? dataStateMarkKind(node.type, style), looks).style
}
