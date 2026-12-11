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

export const DATA_STATES: readonly DataState[] = ["settled", "pending", "projected"]

// An enumerable symbol survives the style spreads between rules and painters.
// JSON serialization and SVG/CSS attribute enumeration see only public fields.
const RULE_KEYS = /* @__PURE__ */ Symbol.for("semiotic.dataState.ruleKeys")
const contestedKeys = ["fill", "stroke", "strokeWidth", "fillOpacity", "strokeOpacity", "r"] as const
type RuleKey = typeof contestedKeys[number]
type RuleMetadata = { [RULE_KEYS]?: readonly RuleKey[] }

export function recordDataStateRuleKeys<T extends { dataState?: DataState }>(style: T): T {
  if (!style.dataState) return style
  const keys = contestedKeys.filter(key => (style as Partial<Record<RuleKey, unknown>>)[key] !== undefined)
  return keys.length ? { ...style, [RULE_KEYS]: keys } : style
}

export function dataStateRuleKeys(style: object): readonly RuleKey[] | undefined {
  return (style as RuleMetadata)[RULE_KEYS]
}

/** Layouts that select individual style fields must carry their precedence with them. */
export function dataStateFields(style?: object): ({ dataState: DataState } & RuleMetadata) | undefined {
  if (!style || !("dataState" in style)) return undefined
  const state = style.dataState
  if (state !== "pending" && state !== "projected" && state !== "settled") return undefined
  const keys = dataStateRuleKeys(style)
  return { dataState: state, ...(keys && { [RULE_KEYS]: keys }) }
}

/** Preserve the gradient backdrop across pattern rendering, which replaces the
 * flat fill with "none" before drawing the texture cells. */
const GRADIENT_PAINT = /* @__PURE__ */ Symbol("gradientPaint")

interface GradientPaint {
  color: string
  opacity: number
}

type WithGradientPaint = { [GRADIENT_PAINT]?: GradientPaint }

export function setStateGradientPaint(style: object, paint: GradientPaint): void {
  const target: WithGradientPaint = style
  target[GRADIENT_PAINT] = paint
}

export function stateGradientPaint(style: object): GradientPaint | undefined {
  return (style as WithGradientPaint)[GRADIENT_PAINT]
}
