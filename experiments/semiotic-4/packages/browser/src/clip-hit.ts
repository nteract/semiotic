// A mark centered on a clip boundary can round onto the adjacent CSS pixel.
// Probe half a pixel inside that boundary, retaining native paint order, reveal
// clipping and pointer-events. Decorative chrome stays outside the hit index.
export function clippedMark(layer: SVGSVGElement, selector: string, target: EventTarget | null, clientX: number, clientY: number) {
  const doc = layer.ownerDocument
  if (!(target instanceof doc.defaultView!.Element)) return null
  const direct = target.closest(selector)
  if (direct && layer.contains(direct)) return direct
  if (!layer.ownerSVGElement?.contains(target)) return null
  const matrix = layer.getScreenCTM()
  if (!matrix || matrix.b || matrix.c || matrix.a <= 0 || matrix.d <= 0) return null
  const left = matrix.e, top = matrix.f
  const right = left + matrix.a * layer.viewBox.baseVal.width, bottom = top + matrix.d * layer.viewBox.baseVal.height
  const tolerance = 0.5
  if (clientX < left - tolerance || clientX > right + tolerance || clientY < top - tolerance || clientY > bottom + tolerance) return null
  const x = Math.min(right - tolerance, Math.max(left + tolerance, clientX))
  const y = Math.min(bottom - tolerance, Math.max(top + tolerance, clientY))
  if (x === clientX && y === clientY) return null
  const adjacent = doc.elementFromPoint(x, y)?.closest(selector)
  return adjacent && layer.contains(adjacent) ? adjacent : null
}
