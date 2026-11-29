/**
 * The fill-pattern engine: layout, regions, and both painters behind the
 * small handle in `runtime.ts`. Loaded on first use in the browser and
 * installed up front by static server renders.
 */
import * as React from "react"
import { fillPatternCellCount, paintFillPattern } from "./canvas"
import { ordinalFillRegion } from "./ordinalRegions"
import { physicsBodyFillRegion } from "./physicsRegions"
import type { FillRegion } from "./region"
import {
  isFillableNodeType,
  type FillPatternCurveResolver,
  type FillPatternEngine
} from "./runtime"
import { fillPatternToSVG } from "./svg"
import { fillPatternBackdropStyle, resolveFillPattern, type ResolvedFillPattern } from "./types"

let warned: Set<string> | null = null

function warnUnpatterned(nodeType: string): void {
  if (process.env.NODE_ENV === "production") return
  if (!warned) warned = new Set()
  if (warned.has(nodeType)) return
  warned.add(nodeType)
  console.warn(
    `[Semiotic] fillPattern does not apply to scene node "${nodeType}"; ` +
    `it keeps its solid fill.`
  )
}

/** The region a mark's cells are laid into, or `null` when it has none. */
function regionOf(mark: {
  node?: { type?: string }
  region?: FillRegion
  resolveCurve?: FillPatternCurveResolver
}): FillRegion | null {
  if (mark.region) return mark.region
  if (!mark.node) return null
  // The ordinal mapping is the shared one plus corner-rounded wedges.
  const region = ordinalFillRegion(mark.node, mark.resolveCurve)
  // A fillable mark with degenerate geometry (a zero-sweep arc) is not a
  // misuse worth reporting; a mark with no interior is.
  if (!region && !isFillableNodeType(mark.node.type)) {
    warnUnpatterned(mark.node.type ?? "unknown")
  }
  return region
}

/**
 * Is the mark in transition toward a size that holds a cell? A bar growing
 * from its baseline has no room for one on its first frames; painting it
 * solid until it does would flash a filled bar before the pattern.
 */
function growsIntoCells(region: FillRegion, pattern: ResolvedFillPattern): boolean {
  const target = region.anchorBounds
  return !!target && target.width >= pattern.pitchX && target.height >= pattern.pitchY
}

export const fillPatternEngine: FillPatternEngine = {
  paint(mark) {
    const pattern = resolveFillPattern(mark.style.fillPattern)
    const region = pattern && regionOf(mark)
    if (!pattern || !region) return false
    const cells = fillPatternCellCount(mark.context, region, pattern, mark.style, mark.owner)
    // A mark too small to hold a cell keeps its solid fill (the caller's path).
    if (cells === 0 && !growsIntoCells(region, pattern)) return false
    // The outline over a backdrop style first, then the cells on top.
    mark.paintMark(fillPatternBackdropStyle(mark.style, pattern))
    if (cells === 0) return true
    // A moving pattern takes the pass's clock while the cell budget lasts.
    const clock = pattern.motion ? mark.motion : undefined
    let time: number | undefined
    if (clock && clock.budget >= cells) {
      clock.budget -= cells
      clock.animated = true
      time = clock.time
    }
    paintFillPattern(mark.context, region, pattern, mark.style, {
      owner: mark.owner,
      datum: mark.datum,
      alpha: mark.alpha,
      time
    })
    return true
  },
  render(mark) {
    const pattern = resolveFillPattern(mark.style.fillPattern)
    const region = pattern && regionOf(mark)
    const cells =
      pattern && region ? fillPatternToSVG(region, pattern, mark.style, mark) : null
    if (!pattern || !cells) return undefined
    return React.createElement(
      React.Fragment,
      { key: `${mark.key}-mark` },
      mark.renderMark(fillPatternBackdropStyle(mark.style, pattern)),
      cells
    )
  },
  bodyRegion: physicsBodyFillRegion
}
