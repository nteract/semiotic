/**
 * Static SVG output for fill patterns — the same cells the canvas painter
 * draws, from the same layout.
 *
 * A uniform dot or square pattern is one `<path>`: each row run is a line
 * segment stroked with a dash the length of one mark, so thousands of dots
 * cost a few bytes per row and need no `<pattern>` or ids. Thinned and
 * per-cell patterns emit one short subpath per cell, grouped by look.
 *
 * No `"use client"` — the server SVG path imports this module.
 */
import * as React from "react"
import { fnv1a32 } from "../../utils/hash"
import type { GlyphDef } from "../glyphDef"
import { glyphNodeToSVG } from "../sceneToSVGShared"
import { symbolPathString } from "../symbolPath"
import {
  cachedCellLayout,
  forEachPlacedCell,
  symbolArea,
  variesPerCell,
  type CellLayout
} from "./layout"
import type { FillRegion } from "./region"
import {
  fillPatternColor,
  type FillPatternShape,
  type FillPatternStyle,
  type ResolvedFillPattern
} from "./types"

/** A dash this short, with round caps, draws as a dot in every SVG renderer. */
const DOT_DASH = 0.01

const fmt = (value: number): string => {
  const rounded = Math.round(value * 1000) / 1000
  return Object.is(rounded, -0) ? "0" : String(rounded)
}

const isSimple = (shape: FillPatternShape): shape is "dot" | "circle" | "square" =>
  shape === "dot" || shape === "circle" || shape === "square"

/** One cell mark centered on `(x, y)`, for symbols and pictograms. */
function shapeElement(
  shape: FillPatternShape,
  x: number,
  y: number,
  size: number,
  color: string,
  key: string
): React.ReactNode {
  if (typeof shape === "object") {
    const centered: GlyphDef = { ...shape, anchor: [0.5, 0.5] }
    return glyphNodeToSVG({ size, glyph: centered, color, style: {} }, x, y, key)
  }
  return (
    <path
      key={key}
      d={symbolPathString(shape, symbolArea(shape, size))}
      transform={`translate(${fmt(x)},${fmt(y)})`}
      fill={color}
    />
  )
}

/** Row runs as dashed strokes: every dash is one mark. */
function uniformStrokePath(
  layout: CellLayout,
  shape: "dot" | "circle" | "square",
  size: number,
  color: string,
  key: string
): React.ReactElement {
  const square = shape === "square"
  const dash = square ? size : DOT_DASH
  let d = ""
  for (const run of layout.runs) {
    const start = square ? run.x - size / 2 : run.x
    d += `M${fmt(start)} ${fmt(run.y)}h${fmt((run.count - 1) * layout.pitchX + dash)}`
  }
  return (
    <path
      key={key}
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={size}
      strokeLinecap={square ? "butt" : "round"}
      // Unrounded, so dash plus gap is exactly one pitch along the whole row.
      strokeDasharray={`${dash} ${layout.pitchX - dash}`}
    />
  )
}

/** Symbols and pictograms repeat through an SVG `<pattern>` over the whole-cell rects. */
function uniformTilePath(
  layout: CellLayout,
  pattern: ResolvedFillPattern,
  size: number,
  color: string,
  key: string
): React.ReactElement {
  const id = `sfp${fnv1a32(
    `${pattern.key}|${color}|${layout.scale}|${layout.originX}|${layout.originY}`
  ).toString(36)}`
  let d = ""
  for (const run of layout.runs) {
    d += `M${fmt(run.x - layout.pitchX / 2)} ${fmt(run.y - layout.pitchY / 2)}h${fmt(
      run.count * layout.pitchX
    )}v${fmt(layout.pitchY)}h${fmt(-run.count * layout.pitchX)}z`
  }
  return (
    <React.Fragment key={key}>
      <defs>
        <pattern
          id={id}
          width={layout.pitchX}
          height={layout.pitchY}
          patternUnits="userSpaceOnUse"
          patternTransform={`translate(${fmt(layout.originX)},${fmt(layout.originY)})`}
        >
          {shapeElement(
            pattern.shape,
            layout.pitchX / 2,
            layout.pitchY / 2,
            size,
            color,
            `${id}-cell`
          )}
        </pattern>
      </defs>
      <path d={d} fill={`url(#${id})`} />
    </React.Fragment>
  )
}

interface CellGroup {
  shape: FillPatternShape
  size: number
  color: string
  opacity: number
  points: number[]
}

function perCellElements(
  layout: CellLayout,
  pattern: ResolvedFillPattern,
  color: string,
  datum: unknown,
  key: string
): React.ReactNode[] {
  const groups = new Map<string, CellGroup>()
  const glyphIds = new Map<object, number>()
  forEachPlacedCell(layout, pattern, datum, (cell) => {
    let shapeId: string
    if (typeof cell.shape === "string") {
      shapeId = cell.shape
    } else {
      let id = glyphIds.get(cell.shape)
      if (id === undefined) {
        id = glyphIds.size
        glyphIds.set(cell.shape, id)
      }
      shapeId = `glyph${id}`
    }
    const cellColor = cell.color ?? color
    const groupKey = `${shapeId}|${cell.size}|${cellColor}|${cell.opacity}`
    let group = groups.get(groupKey)
    if (!group) {
      group = { shape: cell.shape, size: cell.size, color: cellColor, opacity: cell.opacity, points: [] }
      groups.set(groupKey, group)
    }
    group.points.push(cell.x, cell.y)
  })
  const out: React.ReactNode[] = []
  let index = 0
  for (const group of groups.values()) {
    const groupKey = `${key}-${index++}`
    const opacity = group.opacity !== 1 ? group.opacity : undefined
    if (isSimple(group.shape)) {
      const square = group.shape === "square"
      const length = square ? group.size : DOT_DASH
      let d = ""
      for (let i = 0; i < group.points.length; i += 2) {
        const start = square ? group.points[i] - group.size / 2 : group.points[i]
        d += `M${fmt(start)} ${fmt(group.points[i + 1])}h${fmt(length)}`
      }
      out.push(
        <path
          key={groupKey}
          d={d}
          fill="none"
          stroke={group.color}
          strokeWidth={group.size}
          strokeLinecap={square ? "butt" : "round"}
          opacity={opacity}
        />
      )
    } else {
      const marks: React.ReactNode[] = []
      for (let i = 0; i < group.points.length; i += 2) {
        marks.push(
          shapeElement(
            group.shape,
            group.points[i],
            group.points[i + 1],
            group.size,
            group.color,
            `${groupKey}-${i >> 1}`
          )
        )
      }
      out.push(
        <g key={groupKey} opacity={opacity}>
          {marks}
        </g>
      )
    }
  }
  return out
}

export interface FillPatternSVGOptions {
  /** React key (and id seed) for the returned group. */
  key: string
  /** Scene node the layout is cached against. */
  owner?: object
  /** The mark's datum, passed to a per-cell recipe. */
  datum?: unknown
  /** Extra opacity (stream decay) applied to the cells. */
  alpha?: number
}

/**
 * Render a pattern's cells for a region as SVG. Returns `null` when the
 * region holds no cell. Drawn after the mark's own element, in its
 * coordinate space, and transparent to pointer events.
 */
export function fillPatternToSVG(
  region: FillRegion,
  pattern: ResolvedFillPattern,
  style: FillPatternStyle,
  options: FillPatternSVGOptions
): React.ReactElement | null {
  const hasStroke = Boolean(style.stroke) && style.stroke !== "none"
  const layout = cachedCellLayout(
    options.owner,
    region,
    pattern,
    hasStroke ? style.strokeWidth ?? 1 : 0
  )
  if (layout.count === 0) return null
  const color = fillPatternColor(pattern, style)
  const size = pattern.size * layout.scale
  const opacity = (style.opacity ?? 1) * pattern.opacity * (options.alpha ?? 1)
  let content: React.ReactNode
  // Static SVG has no clock: a moving pattern is its still frame, drawn as
  // any still pattern is.
  if (variesPerCell(pattern)) {
    content = perCellElements(layout, pattern, color, options.datum, options.key)
  } else if (isSimple(pattern.shape)) {
    content = uniformStrokePath(layout, pattern.shape, size, color, `${options.key}-cells`)
  } else {
    content = uniformTilePath(layout, pattern, size, color, `${options.key}-cells`)
  }
  return (
    <g
      key={options.key}
      data-semiotic-fill-pattern=""
      pointerEvents="none"
      opacity={opacity !== 1 ? opacity : undefined}
    >
      {content}
    </g>
  )
}
