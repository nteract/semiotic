// What a request says of animation. It is read apart from the player, so that
// a chart that does not animate never fetches the player.
import type { AnimationSpec } from "./animation.js"

/** Authored JSON and programmatic mount options share one top-level shape. */
export function selectAnimation(override: AnimationSpec | undefined, authored?: AnimationSpec,
  rules?: readonly { style: { dataState?: string } }[]) {
  const result = override === undefined ? authored : override
  if (result !== undefined && typeof result !== "boolean" &&
      (result === null || typeof result !== "object" || Array.isArray(result))) {
    throw TypeError("Expected a boolean or object for animation")
  }
  // Match the v3 pending fill on a live chart. Preserve an explicit opt-out
  // and keep the player out of charts without any pending data rules.
  if (result !== false && !(result && result !== true && result.texture !== undefined) &&
      Array.isArray(rules) && rules.some(rule => rule?.style?.dataState === "pending")) {
    return { ...(typeof result === "object" ? result : { transition: result === true }),
      texture: { when: "pending" as const, periodMs: 1600, amount: .5 } }
  }
  return result
}
