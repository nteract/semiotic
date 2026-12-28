import * as React from "react"
import { radarAngle } from "../charts/shared/radialGeometry"
import type { OrdinalScales } from "./ordinalTypes"
import type { OrdinalValueTick } from "./ordinalAxisTicks"

interface RadarAxesProps {
  scales: OrdinalScales
  ticks?: OrdinalValueTick[]
  showLabels?: boolean
  format?: (value: string, index: number) => React.ReactNode
  color?: string
  fontSize?: number
}

/** Render at the same center, radius and bearings as the connected points. */
export function RadarAxes({
  scales, ticks, showLabels = true, format,
  color = "var(--semiotic-text-secondary, #475569)", fontSize = 12
}: RadarAxesProps) {
  const [inner, outer] = scales.r.range()
  return (
    <g className="radar-axes" fill={color} fontSize={fontSize} pointerEvents="none">
      {ticks?.filter(tick => tick.pixel > inner && tick.pixel <= outer).map(tick => (
        <g key={tick.value}>
          <circle r={tick.pixel} fill="none" stroke={color} strokeOpacity={0.2} />
          <text x={4} y={-tick.pixel + fontSize}>{tick.label}</text>
        </g>
      ))}
      {scales.o.domain().map((category, index) => {
        const angle = radarAngle(scales.o(category) ?? 0)
        const x = Math.cos(angle)
        const y = Math.sin(angle)
        const anchor = Math.abs(x) < 0.1 ? "middle" : x > 0 ? "start" : "end"
        return (
          <g key={category}>
            <line x1={x * inner} y1={y * inner} x2={x * outer} y2={y * outer}
              stroke={color} strokeOpacity={0.45} />
            {showLabels && (
              <text x={x * (outer + 10)} y={y * (outer + 10)} textAnchor={anchor} dominantBaseline="middle">
                {format ? format(category, index) : category}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}
