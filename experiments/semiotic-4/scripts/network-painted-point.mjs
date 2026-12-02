// Target painted SVG geometry. A link's bounding-box center can be empty.
export async function paintedPoint(mark) {
  await mark.scrollIntoViewIfNeeded()
  return mark.evaluate((item) => {
    const shape = item.querySelector(".surface"),
      matrix = shape.getScreenCTM(),
      box = shape.getBoundingClientRect(),
      inverse = matrix.inverse()
    const inside = (x, y) => {
      if (x < 1 || y < 1 || x > innerWidth - 2 || y > innerHeight - 2)
        return false
      if (document.elementFromPoint(x, y)?.closest(".mark") !== item)
        return false
      const p = new DOMPoint(x, y).matrixTransform(inverse)
      return shape.getAttribute("fill") === "none"
        ? shape.isPointInStroke(p)
        : shape.isPointInFill(p)
    }
    let fallback
    const point = (x, y) => {
      x = Math.round(x)
      y = Math.round(y)
      if (!inside(x, y)) return null
      fallback ??= { x, y }
      return inside(x + 1, y) &&
        inside(x - 1, y) &&
        inside(x, y + 1) &&
        inside(x, y - 1)
        ? { x, y }
        : null
    }
    if (shape.tagName === "path" && shape.getAttribute("fill") === "none") {
      const length = shape.getTotalLength()
      for (const f of [0.5, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9, 0.4, 0.6]) {
        const p = shape.getPointAtLength(length * f).matrixTransform(matrix)
        const hit = point(p.x, p.y)
        if (hit) return hit
      }
    }
    const x0 = Math.max(1, box.left),
      x1 = Math.min(innerWidth - 2, box.right),
      y0 = Math.max(1, box.top),
      y1 = Math.min(innerHeight - 2, box.bottom)
    for (const step of [5, 1]) {
      for (let y = Math.ceil(y0); y <= y1; y += step)
        for (let x = Math.ceil(x0); x <= x1; x += step) {
          const hit = point(x, y)
          if (hit) return hit
        }
    }
    return fallback ?? null
  })
}
