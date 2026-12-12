const tooltipGap = 6
const widthProperty = "--semiotic-tooltip-fit"
const wrapCache = new WeakMap<HTMLElement, {
  edge: number, anchor: number, height: number, verticalRoom: number, text: string | null,
  width: number, measuredWidth: number, measuredHeight: number
}>()

/** Find the narrowest side column that holds the whole reading and clears the anchor. */
function fitReading(tip: HTMLElement, edge: number, anchor: number, height: number, verticalRoom: number) {
  const text = tip.textContent
  const cached = wrapCache.get(tip)
  if (cached && edge === cached.edge && anchor === cached.anchor && height === cached.height &&
      verticalRoom === cached.verticalRoom && cached.text === text &&
      tip.offsetWidth === cached.measuredWidth && tip.offsetHeight === cached.measuredHeight &&
      tip.style.getPropertyValue(widthProperty) === (cached.width ? cached.width + "px" : "")) return

  if (cached) {
    tip.style.removeProperty(widthProperty)
    wrapCache.delete(tip)
  }
  if (anchor < 1 || tip.offsetWidth <= edge + tooltipGap || tip.offsetHeight <= verticalRoom) return
  function fits(width: number) {
    tip.style.setProperty(widthProperty, width + "px")
    return tip.offsetHeight <= height && tip.offsetWidth <= width && tip.scrollWidth <= tip.clientWidth
  }
  let width = Math.max(1, edge)
  if (!fits(width)) {
    if (anchor <= width || !fits(anchor)) width = 0
    else {
      // Height decreases as wrapped text gains room. The endpoints bracket a fit.
      let low = width, high = anchor
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2)
        if (fits(mid)) high = mid
        else low = mid
      }
      width = high
    }
  }
  if (width) tip.style.setProperty(widthProperty, width + "px")
  else tip.style.removeProperty(widthProperty)
  wrapCache.set(tip, {
    edge, anchor, height, verticalRoom, text, width,
    measuredWidth: tip.offsetWidth, measuredHeight: tip.offsetHeight
  })
}

type Bounds = { left: number, right: number, top: number, bottom: number }

// SVG reports zero extent across an axis-aligned line, even with a stroke.
// In that dimension count a covered coordinate once, so we rank by hidden
// length for a segment and by containment for a point.
function overlap(start: number, end: number, low: number, high: number) {
  if (low === high) return Number(start < low && low < end)
  return Math.max(0, Math.min(end, high) - Math.max(start, low))
}

function pickPlacement(width: number, height: number, tipWidth: number, tipHeight: number,
  mark: Bounds, anchor = { x: 0.5, y: 0.5 }, gap = tooltipGap, requireClearAnchor = false) {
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
    if (requireClearAnchor && x > left - gap && x < left + tipWidth + gap &&
        y > top - gap && y < top + tipHeight + gap) continue
    const covered = overlap(left, left + tipWidth, mark.left, mark.right)
      * overlap(top, top + tipHeight, mark.top, mark.bottom)
    const shift = Math.abs(left - px) + Math.abs(top - py)
    if (covered < best.covered || (covered === best.covered && shift < best.shift)) best = { left, top, covered, shift }
  }
  if (best.covered < Infinity) return { left: best.left, top: best.top }
}

/** Coordinates in untransformed local CSS pixels. The four candidates are ranked
 * by covered area, segment length or point containment, then by how far the plot boundary moves them. */
export function beside(width: number, height: number, tipWidth: number, tipHeight: number,
  mark: Bounds, anchor = { x: 0.5, y: 0.5 }, gap = tooltipGap) {
  return pickPlacement(width, height, tipWidth, tipHeight, mark, anchor, gap)!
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
  const anchorX = left + (bounds.right - left) * (anchor?.x ?? 0.5)
  const anchorRoom = Math.max(anchorX, width - anchorX)
  fitReading(tip, Math.floor(sideRoom - tooltipGap), Math.floor(anchorRoom - tooltipGap), height, verticalRoom)
  let location
  if (tip.style.getPropertyValue(widthProperty)) {
    location = pickPlacement(width, height, tip.offsetWidth, tip.offsetHeight, bounds, anchor, tooltipGap, true)
    if (!location) {
      tip.style.removeProperty(widthProperty)
      wrapCache.delete(tip)
    }
  }
  location ??= beside(width, height, tip.offsetWidth, tip.offsetHeight, bounds, anchor)
  tip.style.left = location.left + "px"
  tip.style.top = location.top + "px"
}
