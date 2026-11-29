/**
 * The marks a zoned axis draws in the plot: a line where each zone after the
 * first begins, and each zone's label at its top-left.
 *
 * Rendered by the frame's SVG overlay and by static renders, in plot
 * coordinates, so a zoned chart reads the same in both.
 */
import * as React from "react"
import type { XScaleChromeOptions } from "../xScaleExtension"
import type { AxisLineStyle } from "../xyFrameAxisTypes"
import type { ResolvedXZone, XZone } from "../xZoneTypes"

/** Per-zone chrome settings, in the order of the resolved zones. */
export interface ZoneChromeStyle {
  separators: Array<XZone["separator"]>
  labels: boolean[]
}

const LABEL_INSET = 6
const LABEL_BASELINE = 14
const LABEL_FONT_SIZE = 11
/** Rough advance per character, enough to decide whether a label fits. */
const LABEL_CHAR_WIDTH = 6.2

export function renderZoneChrome(
  zones: readonly ResolvedXZone[],
  style: ZoneChromeStyle,
  { height, labels, colors }: XScaleChromeOptions
): React.ReactNode {
  const marks: React.ReactNode[] = []
  zones.forEach((zone, i) => {
    const separator = style.separators[i]
    if (i > 0 && separator !== false) {
      const line: AxisLineStyle = typeof separator === "object" && separator ? separator : {}
      marks.push(
        <line
          key={`separator-${zone.index}`}
          className="semiotic-zone-separator"
          x1={zone.x}
          x2={zone.x}
          y1={0}
          y2={height}
          stroke={line.stroke ?? colors?.separator ?? "var(--semiotic-border, #ccc)"}
          strokeWidth={line.strokeWidth ?? 1}
          strokeOpacity={line.strokeOpacity}
          strokeDasharray={line.strokeDasharray}
        />
      )
    }
    const text = zone.label
    if (!labels || !style.labels[i] || !text) return
    if (text.length * LABEL_CHAR_WIDTH + LABEL_INSET * 2 > zone.width) return
    marks.push(
      <text
        key={`label-${zone.index}`}
        className="semiotic-zone-label"
        x={zone.x + LABEL_INSET}
        y={LABEL_BASELINE}
        fontSize={LABEL_FONT_SIZE}
        fontWeight={500}
        fill={colors?.label ?? "var(--semiotic-text-secondary, #666)"}
      >
        {text}
      </text>
    )
  })
  return marks.length > 0 ? <g className="semiotic-x-zones">{marks}</g> : null
}
