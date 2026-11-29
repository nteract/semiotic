/**
 * XY scene graph → SVG elements for the browser frame and static renderer.
 * Import this leaf module at runtime so other families' serializers stay out
 * of the XY entry graph. SceneToSVG.tsx retains the shared export facade.
 */

import type * as React from "react"
import { Fragment } from "react"
import { area as d3Area, line as d3Line } from "d3-shape"
import { isNoneCanvasPaint, resolveCurveFactory } from "./renderers/canvasRenderHelpers"
import { buildThresholdLineSegments } from "./renderers/thresholdLineSegments"

import type {
  SceneNode,
  LineSceneNode,
  AreaSceneNode,
  PointSceneNode,
  SymbolSceneNode,
  GlyphSceneNode,
  RectSceneNode,
  HeatcellSceneNode,
  CandlestickSceneNode
} from "./types"

import { isHatchFill, hatchPatternDef } from "../charts/shared/hatchFill"
import type { GradientConfig } from "../charts/shared/gradient"

import {
  pointOrRectSceneNodeToSVG,
  svgFill,
  svgPaintStyle,
  safeSvgId,
  glyphNodeToSVG,
  colorStopElements,
  symbolSceneNodeToSVG
} from "./sceneToSVGShared"
import { sceneMarkCursor, withSceneMarkCursor } from "./sceneCursor"

// ── Color parsing helper (for heatcell contrast text) ───────────────────

function parseHeatcellColor(color: string): [number, number, number] {
  if (color.startsWith("#")) {
    let hex = color.slice(1)
    if (hex.length === 3)
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2]
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16)
      ]
    }
  }
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (m) return [+m[1], +m[2], +m[3]]
  return [128, 128, 128]
}

/**
 * Build an area fill gradient using the same top-to-bottom geometry and
 * opacity semantics as `areaCanvasRenderer`. Area gradients span the visible
 * extrema (or the y-domain, via `fillGradientSpan`) rather than each datum's
 * local segment, so the fill reads as one continuous field in both SVG/SSR
 * and canvas.
 */
function buildAreaSVGGradient(
  n: AreaSceneNode,
  id: string
): React.ReactElement | null {
  const fg = n.fillGradient
  if (!fg || typeof fg !== "object") return null

  let topY = Infinity
  let bottomY = -Infinity
  if (n.fillGradientSpan) {
    [topY, bottomY] = n.fillGradientSpan
  } else {
    for (const [, y] of n.topPath) topY = Math.min(topY, y)
    for (const [, y] of n.bottomPath) bottomY = Math.max(bottomY, y)
  }
  if (!Number.isFinite(topY) || !Number.isFinite(bottomY)) return null

  const stops = colorStopElements(fg.stops, svgFill(n.style.fill))
  if (!stops) return null

  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={0}
      y1={topY}
      x2={0}
      y2={bottomY}
    >
      {stops}
    </linearGradient>
  )
}

function buildStrokeSVGGradient(
  gradient: GradientConfig | undefined,
  path: Array<[number, number]>,
  id: string,
  baseColor: string
): React.ReactElement | null {
  if (!gradient || path.length < 2) return null
  const stops = colorStopElements(gradient.stops, baseColor)
  if (!stops) return null
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={path[0][0]}
      y1={0}
      x2={path[path.length - 1][0]}
      y2={0}
    >
      {stops}
    </linearGradient>
  )
}

// ── XY Scene Nodes ───────────────────────────────────────────────────────

export function xySceneNodeToSVG(
  node: SceneNode,
  i: number,
  idPrefix?: string,
  cursorHitRadius = 30
): React.ReactNode {
  const element = xySceneNodeToSVGMark(node, i, idPrefix, cursorHitRadius)
  // Built-in areas interact through their top path, not their filled polygon.
  // The area serializer already added the matching cursor target.
  if (node.type === "area") return element
  return withSceneMarkCursor(element, node, `xy-cursor-${i}`)
}

function xySceneNodeToSVGMark(
  node: SceneNode,
  i: number,
  idPrefix?: string,
  cursorHitRadius = 30
): React.ReactNode {
  switch (node.type) {
    case "line": {
      const n = node as LineSceneNode
      if (n.path.length === 0) return null
      // The SVG serializer is also the SSR renderer. Use the same d3 curve
      // factory as canvas instead of flattening every scene path to `L`
      // commands, otherwise a curved client line becomes a straight SSR line.
      const curveFactory = resolveCurveFactory(n.curve)
      const d = curveFactory
        ? (d3Line<[number, number]>()
            .x(([x]) => x)
            .y(([, y]) => y)
            .curve(curveFactory)(n.path) ?? "")
        : "M" + n.path.map(([x, y]) => `${x},${y}`).join("L")
      const gradientId = safeSvgId(
        `${idPrefix ? `${idPrefix}-` : ""}line-${i}-stroke-gradient`
      )
      // `"none"` wins over a stroke gradient, matching the canvas line renderer.
      // The gradient URL would otherwise paint a visible stroke in SVG and SSR.
      const strokeIsNone = isNoneCanvasPaint(n.style.stroke)
      const strokeGradient = strokeIsNone
        ? null
        : buildStrokeSVGGradient(
            n.strokeGradient,
            n.path,
            gradientId,
            n.style.stroke || "#4e79a7"
          )
      // A series split along x is one clipped node per part.
      const lineClipId = n.clipRect
        ? safeSvgId(`${idPrefix ? `${idPrefix}-` : ""}line-clip-${i}`)
        : undefined
      return (
        <Fragment key={`line-${i}`}>
          {strokeGradient && <defs>{strokeGradient}</defs>}
          {n.clipRect && (
            <defs>
              <clipPath id={lineClipId}>
                <rect x={n.clipRect.x} y={n.clipRect.y} width={n.clipRect.width} height={n.clipRect.height} />
              </clipPath>
            </defs>
          )}
          <path
            d={d}
            clipPath={lineClipId && `url(#${lineClipId})`}
            fill="none"
            stroke={
              strokeGradient
                ? `url(#${gradientId})`
                : strokeIsNone
                  ? "none"
                  : n.style.stroke || "#4e79a7"
            }
            strokeWidth={strokeIsNone ? 0 : (n.style.strokeWidth ?? 2)}
            strokeDasharray={n.style.strokeDasharray}
            strokeLinecap={n.style.strokeLinecap}
            opacity={n.style.opacity}
            strokeOpacity={n.style.strokeOpacity}
          />
        </Fragment>
      )
    }
    case "area": {
      const n = node as AreaSceneNode
      if (n.topPath.length === 0) return null
      // Match `traceAreaPath` in the canvas renderer: d3 interpolates both
      // the top and baseline edges, then closes the filled region.
      const curveFactory = resolveCurveFactory(n.curve)
      const d =
        curveFactory && n.topPath.length >= 2 && n.bottomPath.length >= 2
          ? (d3Area<[number, number]>()
              .x(([x]) => x)
              .y0((_point, index) => n.bottomPath[index][1])
              .y1(([, y]) => y)
              .curve(curveFactory)(n.topPath) ?? "")
          : (() => {
              const top = n.topPath.map(([x, y]) => `${x},${y}`).join("L")
              const bottom = [...n.bottomPath]
                .reverse()
                .map(([x, y]) => `${x},${y}`)
                .join("L")
              return `M${top}L${bottom}Z`
            })()
      // HatchFill → inline <pattern>, referenced instead of the flat fill.
      const areaHatchId = `${idPrefix ? `${idPrefix}-` : ""}area-${i}-hatch`
      const areaHatch = isHatchFill(n.style.fill)
        ? hatchPatternDef(n.style.fill, areaHatchId)
        : undefined
      const areaGradientId = safeSvgId(
        `${idPrefix ? `${idPrefix}-` : ""}area-${i}-gradient`
      )
      const areaGradient = buildAreaSVGGradient(n, areaGradientId)
      const areaFill = areaGradient
        ? `url(#${areaGradientId})`
        : areaHatch
          ? `url(#${areaHatchId})`
          : svgFill(n.style.fill)
      // Canvas multiplies a flat fill's `fillOpacity` (default 0.7) by
      // `style.opacity`; SVG composes the same product from `fill-opacity`
      // and `opacity`. A gradient takes `style.opacity` alone, since its stops
      // carry their own alpha.
      const areaFillOpacity = areaGradient
        ? undefined
        : (n.style.fillOpacity ?? 0.7)
      // Canvas fills the closed area, then strokes only its top edge. SVG's
      // `stroke` on the closed fill path outlines the baseline and vertical
      // ends too, producing the conspicuous SSR-only border.
      const topStrokePath = curveFactory
        ? (d3Line<[number, number]>()
            .x(([x]) => x)
            .y(([, y]) => y)
            .curve(curveFactory)(n.topPath) ?? "")
        : "M" + n.topPath.map(([x, y]) => `${x},${y}`).join("L")
      const areaCursor = sceneMarkCursor(n)
      // Canvas hover/click/cursor semantics for areas are deliberately tied to
      // the top path rather than the filled polygon. Mirror that target in
      // SVG/SSR with an invisible stroke; using the configured hit radius
      // keeps a hydrated canvas and its server fallback perceptually aligned.
      const cursorTarget =
        areaCursor && cursorHitRadius >= 0 ? (
          <path
            key={`area-${i}-cursor-target`}
            d={topStrokePath}
            fill="none"
            stroke="transparent"
            strokeWidth={Math.max(1, cursorHitRadius * 2)}
            strokeLinecap="round"
            pointerEvents="stroke"
            style={{ cursor: areaCursor }}
            data-semiotic-mark-cursor={areaCursor}
            data-semiotic-cursor-hit-target="area-top-path"
            aria-hidden="true"
          />
        ) : null
      const strokeGradientId = safeSvgId(
        `${idPrefix ? `${idPrefix}-` : ""}area-${i}-stroke-gradient`
      )
      const hasThresholds = Boolean(
        n.colorThresholds?.length &&
        n.rawValues &&
        n.rawValues.length === n.topPath.length
      )
      const hasStrokeColorBands = Boolean(n.strokeColorBands?.length)
      const strokeGradient =
        hasThresholds || hasStrokeColorBands
          ? null
          : buildStrokeSVGGradient(
              n.strokeGradient,
              n.topPath,
              strokeGradientId,
              n.style.stroke || "#4e79a7"
            )
      const strokeWidth = n.style.strokeWidth ?? 2
      // Loop rather than Math.min(...spread): a large area's topPath can exceed
      // the JS argument-count limit, and the canvas renderer folds the same way.
      let minTopX = Infinity
      let maxTopX = -Infinity
      for (const [x] of n.topPath) {
        if (x < minTopX) minTopX = x
        if (x > maxTopX) maxTopX = x
      }
      const thresholdClipIds = hasStrokeColorBands
        ? n.strokeColorBands!.map((_band, bandIndex) =>
            safeSvgId(
              `${idPrefix ? `${idPrefix}-` : ""}area-${i}-stroke-band-${bandIndex}`
            )
          )
        : []
      const thresholdClipDefs = hasStrokeColorBands
        ? n.strokeColorBands!.map((band, bandIndex) => (
            <clipPath
              id={thresholdClipIds[bandIndex]}
              key={thresholdClipIds[bandIndex]}
            >
              <rect
                x={minTopX - strokeWidth}
                y={band.y}
                width={maxTopX - minTopX + strokeWidth * 2}
                height={band.height}
              />
            </clipPath>
          ))
        : null
      const topStroke =
        n.style.stroke && n.style.stroke !== "none" ? (
          hasStrokeColorBands ? (
            n.strokeColorBands!.map((band, bandIndex) => (
              <path
                key={`area-${i}-stroke-band-${bandIndex}`}
                d={topStrokePath}
                fill="none"
                stroke={band.color ?? svgFill(n.style.stroke)}
                strokeWidth={strokeWidth}
                opacity={(n.style.opacity ?? 1) * (band.opacity ?? 1)}
                strokeOpacity={n.style.strokeOpacity}
                strokeDasharray={n.style.strokeDasharray}
                clipPath={`url(#${thresholdClipIds[bandIndex]})`}
              />
            ))
          ) : hasThresholds ? (
            buildThresholdLineSegments(
              n.topPath,
              n.rawValues!,
              n.colorThresholds!,
              svgFill(n.style.stroke)
            ).map((segment, segmentIndex) => (
              <path
                key={`area-${i}-threshold-${segmentIndex}`}
                d={"M" + segment.path.map(([x, y]) => `${x},${y}`).join("L")}
                fill="none"
                stroke={segment.color}
                strokeWidth={strokeWidth}
                opacity={n.style.opacity}
                strokeOpacity={n.style.strokeOpacity}
              />
            ))
          ) : (
            <path
              d={topStrokePath}
              fill="none"
              stroke={
                strokeGradient
                  ? `url(#${strokeGradientId})`
                  : svgFill(n.style.stroke)
              }
              strokeWidth={strokeWidth}
              opacity={n.style.opacity}
              strokeOpacity={n.style.strokeOpacity}
              strokeDasharray={n.style.strokeDasharray}
            />
          )
        ) : null
      // User-supplied clipRect — hard-clips the area to a rect (used by
      // custom layouts for partial reveals, banding, highlight regions).
      // Inline the clipPath alongside the path so the SSR output is a
      // single self-contained group.
      if (n.clipRect) {
        // idPrefix namespaces the clipPath id so multiple charts on the same
        // page don't collide (e.g. two horizon charts both emitting `area-clip-0`).
        const cid = `${idPrefix ? `${idPrefix}-` : ""}area-clip-${i}`
        return (
          <g key={`area-${i}`}>
            <defs>
              {areaGradient}
              {!areaGradient && areaHatch}
              {strokeGradient}
              {thresholdClipDefs}
              <clipPath id={cid}>
                <rect
                  x={n.clipRect.x}
                  y={n.clipRect.y}
                  width={n.clipRect.width}
                  height={n.clipRect.height}
                />
              </clipPath>
            </defs>
            <g clipPath={`url(#${cid})`}>
              <path
                d={d}
                fill={areaFill}
                fillOpacity={areaFillOpacity}
                opacity={n.style.opacity}
                stroke="none"
              />
              {topStroke}
              {cursorTarget}
            </g>
          </g>
        )
      }
      return (
        <Fragment key={`area-${i}`}>
          {(areaGradient ||
            areaHatch ||
            strokeGradient ||
            thresholdClipDefs) && (
            <defs>
              {areaGradient}
              {!areaGradient && areaHatch}
              {strokeGradient}
              {thresholdClipDefs}
            </defs>
          )}
          <path
            d={d}
            fill={areaFill}
            fillOpacity={areaFillOpacity}
            opacity={n.style.opacity}
            stroke="none"
          />
          {topStroke}
          {cursorTarget}
        </Fragment>
      )
    }
    case "point":
      return pointOrRectSceneNodeToSVG(node as PointSceneNode, i, idPrefix)
    case "symbol":
      return symbolSceneNodeToSVG(node as SymbolSceneNode, i)
    case "glyph": {
      const n = node as GlyphSceneNode
      return glyphNodeToSVG(
        n,
        n.x,
        n.y,
        `${idPrefix ?? ""}glyph-${n.pointId ?? i}`
      )
    }
    case "rect":
      return pointOrRectSceneNodeToSVG(node as RectSceneNode, i, idPrefix)
    case "heatcell": {
      const n = node as HeatcellSceneNode
      // `style.opacity` dims the cell on canvas (heatmapCanvasRenderer sets
      // globalAlpha, covering fill and stroke alike); without it here the
      // static SVG rendered decayed/dimmed cells at full strength.
      const paint = svgPaintStyle(n.style ?? {})
      const cellRect = {
        x: n.x,
        y: n.y,
        width: n.w,
        height: n.h,
        fill: n.fill,
        ...paint,
        // Same default separator as heatmapCanvasRenderer for unstyled cells.
        stroke: paint.stroke ?? "var(--semiotic-surface, #fff)",
        strokeWidth: paint.strokeWidth ?? 1
      }
      if (n.showValues && n.value != null && n.w >= 20 && n.h >= 20) {
        const formatted = n.valueFormat
          ? n.valueFormat(n.value)
          : Number.isInteger(n.value)
            ? String(n.value)
            : Math.abs(n.value) >= 100
              ? n.value.toFixed(0)
              : Math.abs(n.value) >= 1
                ? n.value.toFixed(1)
                : n.value.toPrecision(3)
        const [r, g, b] = parseHeatcellColor(n.fill)
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b
        const textColor = luminance > 128 ? "#000" : "#fff"
        const fontSize = Math.max(10, Math.min(16, Math.min(n.w, n.h) * 0.3))
        return (
          <g key={`heatcell-${i}`}>
            <rect {...cellRect} />
            <text
              className="semiotic-heatmap-value"
              x={n.x + n.w / 2}
              y={n.y + n.h / 2}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={textColor}
              fontSize={`${fontSize}px`}
              fontFamily="var(--semiotic-font-family, sans-serif)"
            >
              {formatted}
            </text>
          </g>
        )
      }
      return <rect key={`heatcell-${i}`} {...cellRect} />
    }
    case "candlestick": {
      const n = node as CandlestickSceneNode
      const hatchId = `${idPrefix ? `${idPrefix}-` : ""}candle-${i}-hatch`
      const hatch = isHatchFill(n.style?.fill) ? hatchPatternDef(n.style.fill, hatchId) : undefined
      const hatchFill = hatch ? `url(#${hatchId})` : undefined
      // `fillPattern` is not a CSS property; a candlestick has no interior to tile.
      const { fill: _overlayFill, fillPattern: _fillPattern, ...groupStyle } = (n.style ?? {}) as Record<string, unknown>
      groupStyle.opacity = (n.style?.opacity ?? 1) * (n._decayOpacity ?? 1)
      void _overlayFill
      void _fillPattern
      if (n.isRange) {
        // Range/dumbbell mode: high→low line + endpoint bulbs.
        const dotRadius = n.dotRadius ?? Math.max(2, n.bodyWidth / 2)
        const rangeFill = hatchFill ?? n.wickColor
        return (
          <Fragment key={`candle-${i}`}>
            {hatch && <defs>{hatch}</defs>}
            <g style={groupStyle as React.CSSProperties}>
              <line
                x1={n.x}
                y1={n.highY}
                x2={n.x}
                y2={n.lowY}
                stroke={n.wickColor}
                strokeWidth={n.wickWidth}
              />
              <circle cx={n.x} cy={n.highY} r={dotRadius} fill={rangeFill} />
              <circle cx={n.x} cy={n.lowY} r={dotRadius} fill={rangeFill} />
            </g>
          </Fragment>
        )
      }
      const bodyTop = Math.min(n.openY, n.closeY)
      const bodyHeight = Math.max(Math.abs(n.openY - n.closeY), 1)
      const bodyColor = n.isUp ? n.upColor : n.downColor
      const bodyFill = hatchFill ?? bodyColor
      return (
        <Fragment key={`candle-${i}`}>
          {hatch && <defs>{hatch}</defs>}
          <g style={groupStyle as React.CSSProperties}>
            <line
              x1={n.x}
              y1={n.highY}
              x2={n.x}
              y2={n.lowY}
              stroke={n.wickColor}
              strokeWidth={n.wickWidth}
            />
            <rect
              x={n.x - n.bodyWidth / 2}
              y={bodyTop}
              width={n.bodyWidth}
              height={bodyHeight}
              fill={bodyFill}
              stroke={hatchFill ? n.wickColor : bodyColor}
              strokeWidth={1}
            />
          </g>
        </Fragment>
      )
    }
    default:
      return null
  }
}

// ── Server detection ─────────────────────────────────────────────────────

/**
 * Returns true when running in a true server/Node.js context where
 * window and document are not available.
 */
export { isServerEnvironment } from "./isServerEnvironment"
