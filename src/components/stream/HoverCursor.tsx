"use client"
import * as React from "react"
import type { CrosshairStyle, HoverAnnotationConfig, HoverCursorContext, HoverCursorPip, HoverData } from "../realtime/types"
import { resolveNodeColor } from "./sceneUtils"
import type { SceneNode } from "./types"

/**
 * The hover cursor as an SVG layer: the line through the hovered position
 * and a pip on every series it crosses.
 *
 * The canvas crosshair paints the same thing and stays the default. This
 * layer is for charts whose cursor should be styled or animated from CSS:
 * every part carries a `data-semiotic-cursor-*` attribute, takes its place
 * from a CSS `transform` (so a `transition` on it eases the move), and the
 * layer carries `data-semiotic-hover-run` so an entrance can play once per
 * run of hovers. Colors are presentation attributes on the theme roles the
 * canvas crosshair reads, so a stylesheet rule restyles a part.
 */

export interface HoverCursorProps {
  hoverPoint: HoverData
  /** The frame's `hoverAnnotation`, whose `crosshair` asked for this layer. */
  config: HoverAnnotationConfig
  /** The hovered mark, whose color a single pip takes. */
  node: SceneNode | null
  /** The pip's color when neither the config nor the mark names one. */
  fallbackColor: string
  margin: { top: number; left: number }
  /** Plot size, excluding margins. */
  width: number
  height: number
}

const PIP_RADIUS = 4

/** The cursor's line position and pips for a hover. */
export function hoverCursorContext(
  hover: HoverData,
  pointColor: string,
  width: number,
  height: number
): HoverCursorContext {
  const series = hover.allSeries
  const multi = Boolean(series && series.length > 0)
  const x = multi ? hover.xPx ?? hover.x : hover.x
  const pips: HoverCursorPip[] = multi
    ? series!.flatMap((row) =>
        row.valuePx == null ? [] : [{ key: row.group, x, y: row.valuePx, color: row.color || pointColor }])
    : [{ key: "point", x, y: hover.y, color: pointColor }]
  return { hover, x, ...(!multi && { y: hover.y }), pips, width, height, hoverRun: hover.hoverRun }
}

const translate = (x: number, y: number): React.CSSProperties => ({ transform: `translate(${x}px, ${y}px)` })

export default function HoverCursor({ hoverPoint, config, node, fallbackColor, margin, width, height }: HoverCursorProps) {
  if (!Number.isFinite(hoverPoint.x) || !Number.isFinite(hoverPoint.y)) return null
  const style: CrosshairStyle = typeof config.crosshair === "object" ? config.crosshair : {}
  const pointColor = config.pointColor || resolveNodeColor(node) || fallbackColor
  const context = hoverCursorContext(hoverPoint, pointColor, width, height)
  const custom = typeof style.render === "function" ? style.render(context) : undefined

  const strokeWidth = style.strokeWidth ?? 1
  const line = {
    stroke: style.stroke ?? "var(--semiotic-text-secondary, #666)",
    strokeOpacity: style.stroke ? undefined : 0.4,
    strokeWidth,
    strokeDasharray: style.strokeDasharray ?? "4 4"
  }

  return (
    <svg
      className="semiotic-hover-cursor"
      data-semiotic-hover-cursor=""
      data-semiotic-hover-run={hoverPoint.hoverRun}
      aria-hidden="true"
      width={width}
      height={height}
      style={{ position: "absolute", left: margin.left, top: margin.top, overflow: "visible", pointerEvents: "none" }}
    >
      {custom !== undefined ? custom : (
        <>
          {strokeWidth > 0 && (
            <line data-semiotic-cursor-line="x" y2={height} style={translate(context.x, 0)} {...line} />
          )}
          {strokeWidth > 0 && context.y !== undefined && (
            <line data-semiotic-cursor-line="y" x2={width} style={translate(0, context.y)} {...line} />
          )}
          {context.pips.map((pip) => (
            <circle
              key={pip.key}
              data-semiotic-cursor-pip={pip.key}
              r={PIP_RADIUS}
              fill={pip.color}
              stroke="var(--semiotic-bg, #fff)"
              strokeWidth={2}
              style={translate(pip.x, pip.y)}
            />
          ))}
        </>
      )}
    </svg>
  )
}
