/**
 * Intro choreography shared by the transition engines: how far along its own
 * intro each mark is, and where each mark sits in the stagger order.
 *
 * Loaded only with the engines, which are on-demand chunks. Keep its runtime
 * imports to `computeEasing`: a bundler hoists whatever a lazy chunk takes
 * from a shared module into the eager bundle of every chart.
 */
import { computeEasing, type EasingMode } from "./pipelineTransitionUtils"

/**
 * Eased progress of one mark.
 *
 * `u` is the mark's place in the order (0 first, 1 last) and `stagger` the
 * share of the intro over which starts are spread: the mark starts at
 * `u * stagger` and takes the remaining `1 - stagger` of the duration. With
 * `stagger = 0.4 / 1.4` this is `ease(t * 1.4 - u * 0.4)`.
 */
export function introProgress(
  rawT: number,
  u: number,
  stagger: number,
  easing?: EasingMode
): number {
  if (!(stagger > 0)) return computeEasing(rawT, easing)
  const local = (rawT - u * stagger) / (1 - stagger)
  return computeEasing(local <= 0 ? 0 : local >= 1 ? 1 : local, easing)
}

/**
 * Scale order values to 0–1 across their extent, in place. Marks that share a
 * position share a delay, so a stacked column moves as one. Non-finite values
 * and a zero extent become 0.
 */
export function orderFractions(values: number[]): number[] {
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    if (!Number.isFinite(value)) continue
    if (value < min) min = value
    if (value > max) max = value
  }
  const span = max - min
  for (let i = 0; i < values.length; i++) {
    const value = values[i]
    values[i] = span > 0 && Number.isFinite(value) ? (value - min) / span : 0
  }
  return values
}
