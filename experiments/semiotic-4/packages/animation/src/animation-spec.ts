// What a request says of animation. It is read apart from the player, so that
// a chart that does not animate never fetches the player.
import type { AnimationSpec } from "./animation.js"

/** Authored JSON and programmatic mount options share one top-level shape. */
export function selectAnimation(override: AnimationSpec | undefined, authored?: AnimationSpec) {
  const result = override === undefined ? authored : override
  if (result !== undefined && typeof result !== "boolean" &&
      (result === null || typeof result !== "object" || Array.isArray(result))) {
    throw TypeError("Expected a boolean or object for animation")
  }
  return result
}
