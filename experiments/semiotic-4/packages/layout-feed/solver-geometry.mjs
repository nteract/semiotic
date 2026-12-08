const turn = Math.PI * 2

function bounds(points) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const [x, y] of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { left, top, width: right - left, height: bottom - top }
}

function trace(path, points, closed) {
  path.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) path.lineTo(...points[i])
  if (closed) path.closePath()
}

function sector(path, mark) {
  const { center: [cx, cy], start, end, inner, outer } = mark
  path.arc(cx, cy, outer, start, end)
  if (inner > 0) path.arc(cx, cy, inner, end, start, true)
  else path.lineTo(cx, cy)
  path.closePath()
  const angles = [start, end]
  for (let q = Math.ceil(start / (turn / 4)); q * turn / 4 < end; q++) angles.push(q * turn / 4)
  return bounds(angles.flatMap(a => [inner, outer].map(r => [cx + r * Math.cos(a), cy + r * Math.sin(a)])))
}

export function solverGeometry(Path, mark) {
  const path = new Path()
  let box, fill = true
  switch (mark.shape) {
    case "point": {
      const { x, y, radius: r } = mark
      path.arc(x, y, r, 0, turn)
      box = { left: x - r, top: y - r, width: 2 * r, height: 2 * r }
      fill = mark.role !== "cost-ring"
      break
    }
    case "rect":
      box = { left: mark.x, top: mark.y, width: mark.width, height: mark.height }
      path.rect(box.left, box.top, box.width, box.height)
      break
    case "path":
      box = bounds(mark.points)
      if (mark.points.length === 1) {
        path.arc(...mark.points[0], 2, 0, turn)
        box = { left: box.left - 2, top: box.top - 2, width: 4, height: 4 }
      }
      else trace(path, mark.points, mark.closed)
      fill = mark.closed || mark.points.length === 1
      break
    case "polygon":
      for (const ring of mark.rings) trace(path, ring, true)
      box = bounds(mark.rings[0])
      break
    case "sector":
      box = sector(path, mark)
      break
    case "text":
      box = { left: mark.center[0] - mark.width / 2, top: mark.center[1] - mark.height / 2,
        width: mark.width, height: mark.height }
      path.rect(box.left, box.top, box.width, box.height)
      break
    default: throw new Error("Unsupported solver shape " + mark.shape)
  }
  const empty = mark.shape === "sector" && mark.start === mark.end ||
    mark.shape === "point" && mark.radius === 0
  return { mark, path, box, fill, empty }
}

const colors = ["#267582", "#a65325", "#557640", "#785992", "#3166a1", "#9c4461", "#837029"]
export function seriesColor(index) { return colors[index % colors.length] }

export function paintSolverMark(ctx, item, selected, family) {
  const { mark, path, box, fill, color } = item
  if (item.empty) return
  ctx.fillStyle = color
  ctx.strokeStyle = selected ? "#182831" : color
  ctx.lineWidth = selected ? 3 : 1.75
  if (mark.shape === "text") {
    ctx.font = mark.size + "px " + family
    ctx.textAlign = "left"
    ctx.textBaseline = "alphabetic"
    const { left, ascent, width, height } = item.textMetrics
    ctx.save()
    ctx.translate(box.left, box.top)
    ctx.scale(box.width / width, box.height / height)
    ctx.fillText(mark.text, left, ascent)
    ctx.restore()
    if (selected) ctx.stroke(path)
  } else if (fill) {
    ctx.globalAlpha = item.alpha ?? 1
    ctx.fill(path, "evenodd")
    ctx.globalAlpha = 1
    if (selected || mark.role === "tile" || !box.width || !box.height) ctx.stroke(path)
    if (mark.role === "tile" && item.visible.width >= 75 && item.visible.height >= 18) {
      const tile = item.visible
      ctx.fillStyle = "#182831"
      ctx.font = "12px sans-serif"
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(mark.key.slice(0, 3).join("/"), tile.left + tile.width / 2, tile.top + tile.height / 2, tile.width - 4)
    }
  } else {
    if (mark.role === "residual") ctx.setLineDash([4, 3])
    ctx.stroke(path)
    if (mark.role === "residual") ctx.setLineDash([])
  }
}

export function inside(ctx, item, x, y) {
  const { box, path, fill, empty } = item
  if (empty || x < box.left - 3 || y < box.top - 3 || x > box.left + box.width + 3 || y > box.top + box.height + 3) return false
  return fill && box.width && box.height ? ctx.isPointInPath(path, x, y, "evenodd") : ctx.isPointInStroke(path, x, y)
}
