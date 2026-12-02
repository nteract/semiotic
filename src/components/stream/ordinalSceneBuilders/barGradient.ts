import { dataStateRuleKeys } from "../../charts/shared/dataState"
import { validGradientStops } from "../renderers/colorUtils"
import type { GradientConfig } from "../../charts/shared/gradient"
import type { RectSceneNode } from "../types"

/** The first stop is the bar tip and supplies the ink for a state texture. */
export function applyBarGradient(
  node: RectSceneNode,
  gradient: GradientConfig
): void {
  node.fillGradient = gradient
  const { style } = node
  if (
    !style.dataState ||
    style.dataState === "settled" ||
    dataStateRuleKeys(style)?.includes("fill")
  )
    return
  const stops = validGradientStops(gradient.stops)
  if (
    stops.length >= 2 &&
    stops[0].color &&
    (style.fill == null || typeof style.fill === "string")
  ) {
    node.style = { ...style, fill: stops[0].color }
  }
}
