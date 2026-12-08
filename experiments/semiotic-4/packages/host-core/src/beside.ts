const tooltipGap = 6

/** Coordinates in untransformed local CSS pixels. Prefer a clear right/left
 * side, then above/below. If all four overlap, minimize covered mark area. */
export function beside(width: number, height: number, tipWidth: number, tipHeight: number,
  mark: { left: number, right: number, top: number, bottom: number }, anchor = { x: 0.5, y: 0.5 }, gap = tooltipGap) {
  const x = mark.left + (mark.right - mark.left) * anchor.x
  const y = mark.top + (mark.bottom - mark.top) * anchor.y
  const proposals = [
    [mark.right + gap, y - tipHeight / 2],
    [mark.left - gap - tipWidth, y - tipHeight / 2],
    [x - tipWidth / 2, mark.top - gap - tipHeight],
    [x - tipWidth / 2, mark.bottom + gap]
  ]
  let best = { left: 0, top: 0, covered: Infinity, shift: Infinity }
  for (const [px, py] of proposals) {
    const left = Math.max(0, Math.min(px, width - tipWidth))
    const top = Math.max(0, Math.min(py, height - tipHeight))
    const covered = Math.max(0, Math.min(left + tipWidth, mark.right) - Math.max(left, mark.left))
      * Math.max(0, Math.min(top + tipHeight, mark.bottom) - Math.max(top, mark.top))
    const shift = Math.abs(left - px) + Math.abs(top - py)
    if (covered < best.covered || (covered === best.covered && shift < best.shift)) best = { left, top, covered, shift }
  }
  return { left: best.left, top: best.top }
}

export function positionBeside(plot: HTMLElement, tip: HTMLElement,
  mark: { left: number, top: number, width: number, bottom: number }, anchor?: { x: number, y: number }) {
  const host = plot.getBoundingClientRect()
  if (!host.width || !host.height) return
  const sx = plot.offsetWidth / host.width, sy = plot.offsetHeight / host.height
  const left = (mark.left - host.left) * sx - plot.clientLeft
  const top = (mark.top - host.top) * sy - plot.clientTop
  const bounds = { left, top, right: left + mark.width * sx, bottom: (mark.bottom - host.top) * sy - plot.clientTop }
  const width = plot.clientWidth, height = plot.clientHeight
  const sideRoom = Math.max(left, width - bounds.right)
  const verticalRoom = Math.max(top, height - bounds.bottom)
  const available = Math.floor(sideRoom - tooltipGap)
  const limit = available + "px"
  const currentLimit = tip.style.getPropertyValue("--semiotic-tooltip-fit")
  if (currentLimit && (currentLimit !== limit || tip.offsetHeight <= verticalRoom)) {
    tip.style.removeProperty("--semiotic-tooltip-fit")
  }
  // A long reading can wrap into the wider side column when all four natural positions overlap.
  if (available > 0 && tip.offsetWidth > sideRoom && tip.offsetHeight > verticalRoom) {
    tip.style.setProperty("--semiotic-tooltip-fit", limit)
  }
  if (tip.style.getPropertyValue("--semiotic-tooltip-fit") &&
      (tip.offsetHeight > height || tip.scrollWidth > tip.clientWidth || tip.offsetWidth > available)) {
    tip.style.removeProperty("--semiotic-tooltip-fit")
  }
  const location = beside(width, height, tip.offsetWidth, tip.offsetHeight, bounds, anchor)
  tip.style.left = location.left + "px"
  tip.style.top = location.top + "px"
}
