/**
 * Enclose the SVG text layout box in the axis coordinate system, in logical
 * SVG units. Mount the label with the font, anchor, baseline and transforms
 * that will be used to paint it. Re-run after a font or layout change.
 */
export function svgLabelBounds(node, axisGroup = node.parentNode) {
  const box = node.getBBox()
  const nodeMatrix = node.getScreenCTM()
  const groupMatrix = axisGroup.getScreenCTM()
  if (!nodeMatrix || !groupMatrix) throw new Error("Axis label must be mounted in a measurable SVG")
  const transform = groupMatrix.inverse().multiply(nodeMatrix)
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const x of [box.x, box.x + box.width]) {
    for (const y of [box.y, box.y + box.height]) {
      const point = new DOMPoint(x, y).matrixTransform(transform)
      left = Math.min(left, point.x)
      top = Math.min(top, point.y)
      right = Math.max(right, point.x)
      bottom = Math.max(bottom, point.y)
    }
  }
  if (![left, top, right, bottom].every(Number.isFinite)) throw new Error("Axis transform must be invertible")
  return { left, top, right, bottom }
}
