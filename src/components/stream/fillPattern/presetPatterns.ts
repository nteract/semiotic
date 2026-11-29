/**
 * The named presets, spelled out. Literals only: the eager data-state looks
 * point at them without loading the pattern resolver.
 */
import type { FillPattern } from "./types"

/** A lattice shaded from full strength at the bottom to faint at the top. */
export const SHADED_FILL_PATTERN: FillPattern = {
  opacity: { from: 1, to: 0.35, direction: "up" }
}

/** The `"pulse"` preset: the shaded lattice, pulsing. */
export const PULSE_FILL_PATTERN: FillPattern = {
  opacity: { from: 1, to: 0.35, direction: "up" },
  motion: true
}
