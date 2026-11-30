import { clamp } from "../utils/clamp"
import type { PositionInput } from "./FlippingTooltip"

const TOOLTIP_OFFSET_X = 12
const TOOLTIP_OFFSET_Y = 4

export type Viewport = { left: number; right: number; top: number; bottom: number }

/** Browser viewport in the same (unscaled) plot coordinates as the tooltip anchor. */
function plotViewport(el: HTMLElement, marginLeft: number, marginTop: number): Viewport | undefined {
  const host = el.offsetParent as HTMLElement | null
  if (!host?.offsetWidth || !host.offsetHeight) return
  const rect = host.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const scaleX = rect.width / host.offsetWidth
  const scaleY = rect.height / host.offsetHeight
  const left = -rect.left / scaleX - host.clientLeft + host.scrollLeft - marginLeft
  const top = -rect.top / scaleY - host.clientTop + host.scrollTop - marginTop
  const root = el.ownerDocument.documentElement
  return { left, top, right: left + root.clientWidth / scaleX, bottom: top + root.clientHeight / scaleY }
}

/** Place the measured box in plot coordinates, preserving the default flip thresholds. */
export function placeBesideTooltip(
  { x, y, width, height, containerWidth, containerHeight, margin, overflowsFrame }: PositionInput,
  viewport?: Viewport
) {
  const right = x + TOOLTIP_OFFSET_X
  const left = x - TOOLTIP_OFFSET_X - width
  const viewLeft = viewport?.left ?? -Infinity
  const viewRight = viewport?.right ?? Infinity
  let minX = Math.max(0, viewLeft)
  let maxX = Math.min(containerWidth, viewRight)
  let minY = 0
  let maxY = containerHeight
  let flipX = right + width > maxX
  if (flipX && left < minX) {
    minX = Math.max(-margin.left, viewLeft)
    maxX = Math.min(containerWidth + margin.right, viewRight)
    flipX = right + width > maxX
    if (flipX && left < minX) {
      flipX = x - minX > maxX - x
      if (overflowsFrame) {
        minX = viewLeft
        maxX = viewRight
        if (flipX ? left < minX : right + width > maxX) {
          flipX = x - minX > maxX - x
        }
      }
    }
  }
  if (height > containerHeight) {
    minY = -margin.top
    maxY += margin.bottom
  }
  const flipY = height <= maxY - minY && y + height + TOOLTIP_OFFSET_X > maxY
  let top = clamp(y + (flipY ? -height - TOOLTIP_OFFSET_Y : TOOLTIP_OFFSET_Y), minY, maxY - height)
  if (viewport) {
    top = clamp(top, viewport.top, viewport.bottom - height)
    if (!overflowsFrame) top = clamp(top, minY, maxY - height)
  }
  return {
    left: clamp(flipX ? left : right, minX, maxX - width),
    top,
    flipX,
    flipY
  }
}

export const besidePlacement = {
  position: placeBesideTooltip,
  observe(el: HTMLElement, left: number, top: number, onChange: (viewport?: Viewport) => void) {
    const view = el.ownerDocument.defaultView
    const measure = () => onChange(plotViewport(el, left, top))
    measure()
    view?.addEventListener("scroll", measure, true)
    view?.addEventListener("resize", measure)
    return () => {
      view?.removeEventListener("scroll", measure, true)
      view?.removeEventListener("resize", measure)
    }
  }
}
