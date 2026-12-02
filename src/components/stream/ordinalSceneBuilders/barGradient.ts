import type { GradientConfig } from "../../charts/shared/gradient"
import { validGradientStops } from "../renderers/colorUtils"

/** The tip supplies the default texture and outline color for a gradient bar. */
export function barStateFill(gradient: GradientConfig | undefined, state: unknown): string | undefined {
  if (!gradient || (state !== "projected" && state !== "pending")) return undefined
  const stops = validGradientStops(gradient.stops)
  return stops.length >= 2 ? stops[0].color : undefined
}
