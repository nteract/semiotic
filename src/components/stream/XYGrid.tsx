import * as React from "react"
import type { XYFrameAxisConfig } from "./xyFrameAxisTypes"
import type { AxisTick } from "./xyAxisTicks"
import { tickKey } from "./useMovingTicks"
import type { TickPaint } from "./tickTransition"
import { resolveXYAxes } from "./resolveXYAxes"
import { resolveAxisLineStyle, resolveGridDash } from "./svgOverlayUtils"

/** Draw the same positioned tick lines in the live layers and static SVG. */
export function XYGrid({
  axes,
  xTicks,
  yTicks,
  width,
  height,
  id,
  className = "stream-grid",
  opacity,
  stroke = "var(--semiotic-grid, #e0e0e0)",
  strokeWidth = 1
}: {
  axes?: XYFrameAxisConfig[]
  xTicks: (AxisTick & TickPaint)[]
  yTicks: (AxisTick & TickPaint)[]
  width: number
  height: number
  id?: string
  className?: string
  opacity?: number
  stroke?: string
  strokeWidth?: number
}) {
  const { xAxis, yAxis } = resolveXYAxes(axes)
  return (
    <g id={id} className={className} opacity={opacity}>
      {[xAxis, yAxis].map((axis, dimension) => {
        if (axis?.grid === false) return null
        const vertical = dimension === 0
        const style = resolveAxisLineStyle(axis?.gridStyle, { stroke, strokeWidth })
        return (vertical ? xTicks : yTicks).map(tick => (
          <line
            key={tickKey(tick)}
            x1={vertical ? tick.pixel : 0}
            y1={vertical ? 0 : tick.pixel}
            x2={vertical ? tick.pixel : width}
            y2={vertical ? height : tick.pixel}
            {...style}
            opacity={tick.opacity}
            aria-hidden={tick.exiting}
            strokeDasharray={
              resolveGridDash(axis?.gridStyle) ?? style.strokeDasharray
            }
          />
        ))
      })}
    </g>
  )
}
