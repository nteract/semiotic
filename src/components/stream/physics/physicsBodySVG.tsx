import type * as React from "react"
import { Fragment, cloneElement } from "react"
import type { Style } from "../types"
import { glyphNodeToSVG, svgFill } from "../sceneToSVGShared"
import { isHatchFill, hatchPatternDef } from "../../charts/shared/hatchFill"
import type { PhysicsBodyState } from "./PhysicsKernel"
import { resolveBodyMark } from "./physicsBodyCanvas"
import { bodyDrawRadius, roundedBodyBounds, physicsPolygonVertices, resolveBodyGlyph } from "./physicsBodyGeometry"
import {
  fillPatternSVGEngineOrLoad,
  wantsFillPattern
} from "../fillPattern/runtime"
import { expandDataState, isDataStateLook, loadingPatternStyle, type DataStateLooks } from "../dataStateStyle"

/** SVG counterpart of the built-in body painter, including datum mark overrides. */
export function physicsBodySVG(
  body: PhysicsBodyState,
  style: Style,
  index: number,
  idPrefix = "physics",
  /** The theme's `dataStates`, replacing default looks per state and mark type. */
  looks?: DataStateLooks,
  drawPlainCircle = false
): React.ReactNode {
  if (style.dataState != null) {
    // As on canvas: a filled look, or nothing for a pictogram.
    const look = expandDataState(style, resolveBodyGlyph(body, style) ? null : "fill", looks).style
    // A plain circle is left to the generic serializer, which reads the node's
    // own style: when a look changed it, draw it here so the look is drawn.
    return physicsBodySVG(body, look, index, idPrefix, undefined, isDataStateLook(look))
  }
  const mark = resolveBodyMark(body, style)
  const r = bodyDrawRadius(body, style)
  const glyph = resolveBodyGlyph(body, style)
  if (glyph)
    return glyphNodeToSVG(
      {
        glyph,
        size: r * 2,
        style,
        color: typeof style.fill === "string" ? style.fill : undefined,
        accent: style.stroke
      },
      body.x,
      body.y,
      `physics-body-${index}`
    )
  if (wantsFillPattern(style)) {
    // Outline and backdrop first, then the cells inside the same outline.
    const renderOutline = (backdrop: Style): React.ReactNode =>
      physicsBodySVG(body, backdrop, index, idPrefix, undefined, true)
    const engine = fillPatternSVGEngineOrLoad()
    // Until the engine loads the body is an outline. One too small to hold a
    // cell keeps its solid fill (the ordinary path below).
    if (!engine) {
      return renderOutline(loadingPatternStyle(style))
    }
    const patterned = engine.render({
      style,
      region: engine.bodyRegion(body, mark, r),
      key: `physics-body-${index}-pattern`,
      datum: body.datum,
      renderMark: renderOutline
    })
    if (patterned !== undefined) return patterned
  }
  const hatchId = `${idPrefix}-body-${index}-hatch`
  const hatch = isHatchFill(style.fill)
    ? hatchPatternDef(style.fill, hatchId)
    : undefined
  const wrap = (node: React.ReactElement) =>
    hatch ? (
      <Fragment key={`physics-body-${index}`}>
        <defs>{hatch}</defs>
        {node}
      </Fragment>
    ) : (
      cloneElement(node, { key: `physics-body-${index}` })
    )
  const paint = {
    fill: hatch ? `url(#${hatchId})` : svgFill(style.fill),
    stroke: style.stroke,
    strokeWidth: style.strokeWidth,
    opacity: style.opacity,
    fillOpacity: style.fillOpacity,
    strokeDasharray: style.strokeDasharray
  }
  // The generic point/rect serializer preserves hatch fill support.
  if (mark === "circle" && !style.r) {
    return drawPlainCircle ? wrap(<circle cx={body.x} cy={body.y} r={r} {...paint} />) : undefined
  }
  const bounds = roundedBodyBounds(body.shape, mark, r)
  if (bounds) {
    const { width: w, height: h, corner } = bounds
    return wrap(
      <rect
        x={body.x - w / 2}
        y={body.y - h / 2}
        width={w}
        height={h}
        rx={corner}
        {...paint}
      />
    )
  }
  if (
    mark === "triangle" ||
    mark === "hexagon" ||
    mark === "faceted" ||
    mark === "diamond"
  ) {
    const points = physicsPolygonVertices(
      body.x,
      body.y,
      r,
      mark === "triangle" ? 3 : mark === "diamond" ? 4 : 6
    )
    return wrap(
      <path
        d={`${points.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join("")}Z`}
        {...paint}
      />
    )
  }
  return wrap(
    <g>
      <circle cx={body.x} cy={body.y} r={r} {...paint} />
      {mark === "halo" && (style.strokeWidth ?? 0) > 0 && (
        <circle
          cx={body.x}
          cy={body.y}
          r={r * 1.35}
          fill="none"
          stroke={style.stroke ?? paint.fill}
          strokeWidth={Math.max(1.5, style.strokeWidth ?? 1.5)}
          opacity={(style.opacity ?? 1) * 0.55}
        />
      )}
    </g>
  )
}
