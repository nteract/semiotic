/**
 * CSS for HTML surfaces that show a data state: a sentence pill, a meter bar.
 *
 * Marks inside a chart draw `dataState` through the renderers. These helpers
 * give the same reading to plain elements: pending data is a tint, a
 * projection is lighter and dashed, settled data is the surface's default
 * look.
 *
 * Each look is a CSS custom property with that default as its fallback, so a
 * page restyles every pill or meter in one state without `!important`:
 *
 * - `--semiotic-data-state-pending-background`, `--semiotic-data-state-pending-border`
 * - `--semiotic-data-state-projected-background`, `--semiotic-data-state-projected-border`
 * - `--semiotic-data-state-pending-ink`, `--semiotic-data-state-projected-ink` (meters)
 *
 * A property's value is resolved where it is declared, so write its colors
 * out rather than referring to a pill's own accent.
 *
 * Pure functions, no side effects. Colors may be CSS variables: every tint is
 * written with `color-mix`, which resolves a `var()` at paint time.
 */
import type * as React from "react"
import type { DataState } from "./dataState"

/** `color` at `percent` percent strength over a transparent base. */
function mix(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}

const custom = (state: "pending" | "projected", part: string, fallback: string) =>
  `var(--semiotic-data-state-${state}-${part}, ${fallback})`

export interface DataStateTintOptions {
  /** Background of a `"settled"` surface. @default "transparent" */
  neutral?: string
  /** Background of a `"settled"` surface while hovered or open. Defaults to `neutral`. */
  neutralActive?: string
  /** The surface is hovered or open: the tint is drawn stronger. */
  active?: boolean
}

/**
 * Background and border for a text surface that sits behind its own label.
 *
 * - `"settled"` or unset: the `neutral` background, no border.
 * - `"pending"`: a 13% tint of `accent`.
 * - `"projected"`: an 8% tint of `accent` with a dashed 1 px outline in
 *   `accent`.
 *
 * Every state returns `background` and `border`, so switching states on a
 * mounted element never leaves a stale value behind.
 */
export function dataStateTintStyle(
  state: DataState | null | undefined,
  accent: string,
  options: DataStateTintOptions = {},
): React.CSSProperties {
  const { neutral = "transparent", neutralActive = neutral, active = false } = options
  if (state === "projected") {
    return {
      background: custom("projected", "background", mix(accent, active ? 16 : 8)),
      border: custom("projected", "border", `1px dashed ${accent}`),
    }
  }
  if (state === "pending") {
    return {
      background: custom("pending", "background", mix(accent, active ? 22 : 13)),
      border: custom("pending", "border", "0"),
    }
  }
  return { background: active ? neutralActive : neutral, border: 0 }
}

/**
 * Fill for a bar drawn in its own `color`, such as a meter.
 *
 * - `"settled"` or unset: solid `color`.
 * - `"pending"`: `color` at half strength.
 * - `"projected"`: `color` in 4 px dashes, as a projected line is drawn.
 */
export function dataStateInkStyle(
  state: DataState | null | undefined,
  color: string,
): React.CSSProperties {
  if (state === "projected") {
    return {
      background: custom(
        "projected",
        "ink",
        `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 8px)`
      ),
    }
  }
  if (state === "pending") return { background: custom("pending", "ink", mix(color, 50)) }
  return { background: color }
}
