/** Coordinates in untransformed local CSS pixels. Prefer a clear right/left
 * side, then above/below. If all four overlap, minimize covered mark area. */
export function beside(width: number, height: number, tipWidth: number, tipHeight: number,
  mark: { left: number, right: number, top: number, bottom: number }, anchor = { x: 0.5, y: 0.5 }, gap = 6) {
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
  const location = beside(plot.clientWidth, plot.clientHeight, tip.offsetWidth, tip.offsetHeight, {
    left, top, right: left + mark.width * sx, bottom: (mark.bottom - host.top) * sy - plot.clientTop
  }, anchor)
  tip.style.left = location.left + "px"
  tip.style.top = location.top + "px"
}
