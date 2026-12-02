import * as React from "react"
import { ordinalFillRegion } from "./ordinalRegions"
import { physicsBodyFillRegion } from "./physicsRegions"
import type { FillRegion } from "./region"
import { isFillableNodeType, type FillPatternCurveResolver, type FillPatternEngine } from "./runtime"
import { fillPatternToSVG } from "./svg"
import { fillPatternBackdropStyle, resolveFillPattern } from "./types"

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
export function regionOf(mark: {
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

/** Static exports install just the SVG painter. */
export const fillPatternSVGEngine: Pick<FillPatternEngine, "render" | "bodyRegion"> = {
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
