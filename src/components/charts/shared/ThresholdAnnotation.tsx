import * as React from "react"
import type { Datum } from "./datumTypes"
import {
  AnnotationLabel,
  estimateLabelWidth,
  labelBackgroundPadding,
  type AnnotationLabelBackground,
  type AnnotationLabelBackgroundConfig
} from "./AnnotationLabel"
import { renderThresholdEndCap } from "./ThresholdEndCap"
import { TOP_LABEL_BASELINE } from "./annotationLabelLayout"

/** Gap between the plot's right edge and an end label on a horizontal threshold. */
const END_LABEL_GAP = 5
/** How far above the plot's top edge an end label on a vertical threshold is centered. */
const END_LABEL_RISE = 22
/** How far a vertical threshold's line extends above the plot toward its end label. */
const END_LINE_RISE = 8
const PLOT_BACKGROUND = "var(--semiotic-bg, #fff)"

/** The tag settings in a threshold's `labelBackground`, or null when it is not a tag. */
function tagBackground(labelBackground: unknown): AnnotationLabelBackgroundConfig | null {
  if (labelBackground === "tag") return {}
  return typeof labelBackground === "object" &&
    labelBackground !== null &&
    (labelBackground as AnnotationLabelBackgroundConfig).type === "tag"
    ? (labelBackground as AnnotationLabelBackgroundConfig)
    : null
}

/**
 * Shared threshold geometry; callers retain their renderer-specific theme
 * defaults. The label text uses `ann.labelColor` when set, otherwise the line
 * `color`, so a light-on-dark label chip (`labelBackground: { type: "box" }`)
 * can sit on a colored line.
 *
 * Label fields read from the annotation:
 * - `labelPosition`: inside the plot, along a `y-threshold` (`"left"`,
 *   `"center"`, `"right"`, the default) or beside an `x-threshold` (`"top"`,
 *   the default, `"center"`, `"bottom"`). `"end"` moves the label outside the
 *   plot, past the line's far end: right of the plot for a `y-threshold`,
 *   above it for an `x-threshold`, whose line then rises to meet it. Nothing
 *   is clipped, so the chart's margin has to leave room.
 * - `labelBackground`: any annotation label backdrop, or `"tag"` (also
 *   `{ type: "tag", ... }`) for a filled pill in the line `color` with the
 *   text in the plot background color.
 * - `labelColor`: the text color.
 * - `labelFontSize`: the label size in px, over the caller's default.
 */
export function ThresholdAnnotation({
  ann,
  position,
  vertical,
  width,
  height,
  color,
  fontSize: defaultFontSize = 12,
  fontFamily,
  bold,
  background,
  dash = "6,3",
  labelGap = 4
}: {
  ann: Datum
  position: number
  vertical: boolean
  width: number
  height: number
  color: string
  fontSize?: number
  fontFamily?: string
  bold?: boolean
  background?: AnnotationLabelBackground
  dash?: string
  labelGap?: number
}) {
  const side = ann.labelPosition
  // An end label needs a label: without one the line keeps its usual span.
  const atEnd = side === "end" && Boolean(ann.label)
  const fontSize =
    typeof ann.labelFontSize === "number" && ann.labelFontSize > 0
      ? ann.labelFontSize
      : defaultFontSize

  // A tag is resolved here, from the annotation itself, so it reads the same
  // whichever renderer calls. The caller's resolved `background` still tells
  // a standalone SVG what the plot background is: the server bakes the theme
  // background into its `fill`, where the browser uses the CSS variable.
  const tag = tagBackground(ann.labelBackground)
  const plotBackground =
    tag && tag.fill === undefined && typeof background === "object" && background.fill
      ? background.fill
      : PLOT_BACKGROUND
  const labelBackground: AnnotationLabelBackground = tag
    ? { ...tag, type: "tag", fill: tag.fill ?? color }
    : background ?? ann.labelBackground ?? "halo"
  const labelFill = ann.labelColor ?? (tag ? plotBackground : color)
  const pad = labelBackgroundPadding(labelBackground)
  // A tag is a solid panel: keep it clear of the line and the plot edge.
  const inset = tag ? pad.x : 0
  const lift = tag ? pad.y : 0

  const nearRight = position > width * 0.6
  let x = vertical
    ? position + (nearRight ? -(4 + inset) : 4 + inset)
    : side === "left"
      ? 4 + inset
      : side === "center"
        ? width / 2
        : width - 4 - inset
  let y = vertical
    ? side === "bottom"
      ? height - 4 - lift
      : side === "center"
        ? height / 2
        : TOP_LABEL_BASELINE
    : position < 20
      ? Math.min(height - 4, position + TOP_LABEL_BASELINE)
      : position - labelGap - lift
  let anchor: "start" | "middle" | "end" = vertical
    ? nearRight
      ? "end"
      : "start"
    : side === "left"
      ? "start"
      : side === "center"
        ? "middle"
        : "end"
  let baseline: "central" | undefined
  if (atEnd && vertical) {
    // Centered on the line, kept within the plot's horizontal span.
    const half = estimateLabelWidth(ann.label ?? "", fontSize) / 2 + pad.x
    x = half * 2 >= width ? width / 2 : Math.min(width - half, Math.max(half, position))
    y = -END_LABEL_RISE
    anchor = "middle"
    baseline = "central"
  } else if (atEnd) {
    // The label and its panel start past the plot's right edge.
    x = width + END_LABEL_GAP + pad.x
    y = position
    anchor = "start"
    baseline = "central"
  }

  const start: [number, number] = vertical ? [position, 0] : [0, position]
  const end: [number, number] = vertical
    ? [position, height]
    : [width, position]
  return (
    <g opacity={ann.opacity}>
      <line
        x1={start[0]}
        y1={atEnd && vertical ? -END_LINE_RISE : start[1]}
        x2={end[0]}
        y2={end[1]}
        stroke={color}
        strokeWidth={ann.strokeWidth ?? 1.5}
        strokeDasharray={ann.strokeDasharray || dash}
      />
      {renderThresholdEndCap(ann.endCap, start, color)}
      {ann.label && (
        <AnnotationLabel
          x={x}
          y={y}
          text={ann.label}
          textAnchor={anchor}
          dominantBaseline={baseline}
          fill={labelFill}
          fontSize={fontSize}
          fontFamily={fontFamily}
          fontWeight={bold ? "bold" : undefined}
          background={labelBackground}
        />
      )}
    </g>
  )
}
