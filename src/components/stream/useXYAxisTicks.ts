import { useMemo } from "react"
import { xTickRightRoom } from "../legendLayout"
import { useThemeSelector } from "../store/ThemeStore"
import type { SVGUnderlayProps } from "./SVGUnderlay"
import { useMovingTicks } from "./useMovingTicks"
import { primaryXYTicks } from "./xyAxisTicks"

/** Keep the canvas grid and SVG overlay on the same labels as the plot resizes. */
export function useXYAxisTicks(props: SVGUnderlayProps, enabled: boolean) {
  const { scales, width, height, axes, axisExtent, xFormat, yFormat, margin } = props
  const right = xTickRightRoom(margin.right, props)
  const left = margin.left
  // A theme that leaves tickSize unset sizes the text through --semiotic-tick-font-size,
  // whose fallback (12px) is what the label nudge and the collision check measure.
  const tickFontSize = useThemeSelector(state => state.theme.typography.tickSize) ?? 12
  const final = useMemo(() => primaryXYTicks(
    enabled ? scales : null, { width, height }, { axes, axisExtent, xFormat, yFormat },
    { min: -left, max: width + right }, tickFontSize
  ), [enabled, scales, width, height, axes, axisExtent, xFormat, yFormat, left, right, tickFontSize])
  const xTicks = useMovingTicks(final.xTicks, scales?.x, props.tickMotion)
  const yTicks = useMovingTicks(final.yTicks, scales?.y, props.tickMotion)
  return { ...final, xTicks, yTicks, final }
}
