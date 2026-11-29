import type { Datum } from "./datumTypes"

// The Wong colorblind-safe palette Semiotic ships
// (COLOR_BLIND_SAFE_CATEGORICAL), mirrored here so the static audit remains
// dependency-free.
const CVD_SAFE_PALETTE = new Set([
  "#0072b2",
  "#e69f00",
  "#009e73",
  "#cc79a7",
  "#56b4e9",
  "#d55e00",
  "#f0e442",
  "#000000"
])

/** The object styles a config's styleRules declare. Function styles are not inspectable. */
function ruleStyles(props: Datum): Datum[] {
  if (!Array.isArray(props.styleRules)) return []
  const styles: Datum[] = []
  for (const rule of props.styleRules as unknown[]) {
    if (typeof rule !== "object" || rule === null) continue
    const style = (rule as Datum).style
    if (typeof style === "object" && style !== null && !Array.isArray(style)) styles.push(style as Datum)
  }
  return styles
}

const stateOf = (style: Datum): "pending" | "projected" | null =>
  style.dataState === "pending" || style.dataState === "projected" ? style.dataState : null

/**
 * Statically detect the serializable texture a styleRule can carry: a
 * HatchFill `fill`, a `fillPattern`, or a `dataState` (which draws pending and
 * projected marks as textures). Returns the name of the first one found.
 * Function-valued rule styles may also return textures at runtime, but the
 * config-only audit cannot inspect those honestly.
 */
export function declaredTextureFill(
  props: Datum
): "HatchFill" | "fillPattern" | "dataState" | null {
  for (const style of ruleStyles(props)) {
    const fill = style.fill
    if (typeof fill === "object" && fill !== null && (fill as Datum).type === "hatch") {
      return "HatchFill"
    }
    const pattern = style.fillPattern
    if (pattern != null && pattern !== "none" && pattern !== false) return "fillPattern"
    if (stateOf(style)) return "dataState"
  }
  return null
}

/** The data states, other than settled data, that a config's styleRules declare. */
export function declaredDataStates(props: Datum): Array<"pending" | "projected"> {
  const states = new Set<"pending" | "projected">()
  for (const style of ruleStyles(props)) {
    const state = stateOf(style)
    if (state) states.add(state)
  }
  return Array.from(states)
}

/**
 * Does a styleRule declare a texture that moves on canvas: a pending data
 * state, the `"pulse"` preset, or a pattern with `motion`?
 */
export function declaresMovingTexture(props: Datum): boolean {
  return ruleStyles(props).some((style) => {
    if (stateOf(style) === "pending") return true
    const pattern = style.fillPattern
    if (pattern === "pulse") return true
    if (typeof pattern !== "object" || pattern === null) return false
    const motion = (pattern as Datum).motion
    return motion === true || (typeof motion === "object" && motion !== null)
  })
}

/** True only when every declared hex color belongs to the safe palette. */
export function usesCvdSafePalette(colorScheme: unknown): boolean {
  if (!Array.isArray(colorScheme)) return false
  const schemeHexes = colorScheme
    .filter(
      (color: unknown): color is string =>
        typeof color === "string" && color.startsWith("#")
    )
    .map((color) => color.toLowerCase())
  return (
    schemeHexes.length > 0 &&
    schemeHexes.every((color) => CVD_SAFE_PALETTE.has(color))
  )
}
