/**
 * Data states: whether a mark shows settled data, data that is still
 * pending, or a projection.
 *
 * `dataState` is a style token. A style or style rule names the state, and
 * each mark type draws it in its own way (a filled mark, a line and a point
 * each have a look per state, which a theme can replace). The same token
 * styles non-chart surfaces (a sentence pill, a meter bar, a legend swatch),
 * so one word means the same thing everywhere a reader meets it.
 *
 * Dependency-free: charts, controls, and value components all import it.
 */

/**
 * - `"settled"`: final data. The default look; also resets a state set by an
 *   earlier style rule.
 * - `"pending"`: data still arriving. The value is provisional.
 * - `"projected"`: estimated, not measured.
 */
export type DataState = "settled" | "pending" | "projected"

/**
 * Internal form carried on a resolved mark style: the state, then the style
 * keys its rules set explicitly (for example `"projected|stroke,strokeWidth"`),
 * so the paint step never overrides an author's own value.
 */
export type SealedDataState = `${DataState}|${string}`

/** A mark style's `dataState`: the public token, or its sealed internal form. */
export type DataStateSpec = DataState | SealedDataState

export const DATA_STATES: readonly DataState[] = ["settled", "pending", "projected"]

/** The public state named by a style's `dataState`, or `null` when it has none. */
export function dataStateOf(spec: unknown): DataState | null {
  if (typeof spec !== "string") return null
  const bar = spec.indexOf("|")
  const state = bar < 0 ? spec : spec.slice(0, bar)
  return state === "settled" || state === "pending" || state === "projected" ? state : null
}
