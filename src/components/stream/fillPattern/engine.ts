import { fillPatternCellCount, paintFillPattern } from "./canvas"
import { fillPatternSVGEngine, regionOf } from "./svgEngine"
import type { FillRegion } from "./region"
import type { FillPatternEngine } from "./runtime"
import { fillPatternBackdropStyle, resolveFillPattern, type ResolvedFillPattern } from "./types"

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
  ...fillPatternSVGEngine,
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
  }
}
