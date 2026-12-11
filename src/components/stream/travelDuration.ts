/**
 * Duration from travel: a transition that moves its marks farther takes
 * longer, on a step scale.
 */

/**
 * One step of a duration scale. Steps are ordered by `upTo`; each covers the
 * travel from the previous step's `upTo` up to its own. A last step without
 * `upTo` covers every longer distance.
 */
export interface DurationStep {
  /** The longest travel, in pixels, this step covers. Omit on the last step. */
  upTo?: number
  /** Milliseconds a transition of that travel takes. */
  duration: number
}

/** A duration scale: steps, or a function from travel in pixels to milliseconds. */
export type TravelDuration = readonly DurationStep[] | ((travel: number) => number)

const usable = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

/**
 * The duration, in ms, of a transition whose marks travel `travel` pixels:
 * that of the first step reaching that far, or of the last step beyond them
 * all. `undefined` when no step has a usable duration.
 */
export function durationForTravel(travel: number, steps: readonly DurationStep[]): number | undefined {
  let last: number | undefined
  for (const step of steps) {
    if (!step || !usable(step.duration)) continue
    last = step.duration
    if (step.upTo === undefined || !(travel > step.upTo)) return last
  }
  return last
}

/**
 * The duration a scale gives `travel`, or `fallback` when it gives none or
 * is not a scale at all: the prop reaches the engines unchecked.
 */
export function resolveTravelDuration(
  scale: TravelDuration | undefined,
  travel: number,
  fallback: number
): number {
  const duration = typeof scale === "function"
    ? scale(travel)
    : Array.isArray(scale) ? durationForTravel(travel, scale) : undefined
  return usable(duration) ? duration : fallback
}
