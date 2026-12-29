import { interior } from "@semiotic-experiment/host-core/core/interior.js"
import { traceDisk, traceSector } from "./chart-frame.mjs"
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

function trace(path, points, closed, corner = 0) {
  if (closed && corner > 0 && points.length > 2) {
    for (const [i, [x,y]] of points.entries()) {
      const toward = ([u,v]) => {
        const fraction = Math.min(.5, corner / Math.hypot(u - x, v - y))
        return [x + (u - x) * fraction, y + (v - y) * fraction]
      }
      const before = toward(points.at(i - 1))
      if (i === 0) path.moveTo(...before)
      else path.lineTo(...before)
      path.quadraticCurveTo(x, y, ...toward(points[(i + 1) % points.length]))
    }
    path.closePath()
    return
  }
  path.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) path.lineTo(...points[i])
  if (closed) path.closePath()
}

// Fillets tangent to the two rims and radial edges. Limit the radius
// by both half-spans so even a nearly empty reading stays inside its wedge.
function roundedSector(path, [x, y], inner, outer, start, end, corner) {
  const half = Math.min(Math.PI, end - start) / 2
  const s = Math.sin(half)
  const c = Math.min(corner, (outer - inner) / 2, outer * s / (1 + s), inner * s / (1 - s))
  const a = Math.min(half, Math.asin(c / (outer - c)))
  const b = Math.min(half, Math.asin(c / (inner + c)))
  const mid = (start + end) / 2
  const cap = (r, angle, from, to) => path.arc(x + r * Math.cos(angle), y + r * Math.sin(angle), c, from, to)
  const left = Math.min(mid, start + a), right = Math.max(mid, end - a)
  const first = Math.min(mid, start + b), last = Math.max(mid, end - b)
  path.arc(x, y, outer, left, right)
  cap(outer - c, right, right, end + Math.PI / 2)
  cap(inner + c, last, end + Math.PI / 2, last + Math.PI)
  path.arc(x, y, inner, last, first, true)
  cap(inner + c, first, first + Math.PI, start + 1.5 * Math.PI)
  cap(outer - c, left, start - Math.PI / 2, left)
  path.closePath()
  return c < Math.min(corner, (outer - inner) / 2)
}

function sector(path, mark, corner) {
  const { center: [cx, cy], start, end, outer } = mark
  // A hole at or beyond the ring's edge leaves nothing; traceSector draws nothing for it.
  const inner = Math.max(0, Math.min(mark.inner, outer))
  if (corner > 0 && outer > inner && inner > 0 && end > start && end - start < turn - 1e-10)
    return roundedSector(path, mark.center, inner, outer, start, end, corner)
  else traceSector(path, cx, cy, inner, outer, start, end)
  return false
}

function sectorBounds({ start, end, center: [cx, cy], inner, outer }) {
  const angles = [start, end]
  for (let q = Math.ceil(start / (turn / 4)); q * turn / 4 < end; q++) angles.push(q * turn / 4)
  // Trig functions can differ by one ulp across engines. Match the native
  // sector bounds at subpixel precision, leaving the actual arc untouched.
  const coord = v => Math.floor(v * 1e9 + .5) / 1e9
  return bounds(angles.flatMap(a => [inner, outer].map(r => [coord(cx + r * Math.cos(a)), coord(cy + r * Math.sin(a))])))
}

/**
 * The radius a point is drawn at. A point the solver sized by a value is
 * scaled with every other such point by `scale`; a point it drew at the
 * usual radius is drawn at the radius the plot has room for.
 */
function pointRadius(mark, sizes) {
  if (!sizes || !(mark.radius > 0)) return Math.max(0, mark.radius)
  // Never larger than the solver allowed: it may have cut a radius to its band.
  const usual = fixedRadius.get(mark.role)
  if (usual) return Math.min(mark.radius, sizes.point * usual / 3)
  return mark.radius * (sizes.scale ?? 1)
}
// The roles a solver draws at a radius of its own choosing, and that radius.
const fixedRadius = new Map([["prefix", 3], ["node", 3], ["source", 3], ["target", 3], ["member", 3], ["place", 3],
  ["outlier", 3], ["internal", 2], ["boundary", 2]])

/**
 * The geometry of one solver mark. `sizes` holds the radius of a point at
 * this plot's size and the `scale` a value-sized point is drawn at; without
 * it every mark is drawn at the size the solver gave it.
 */
export function solverGeometry(Path, mark, sizes, corner) {
  const path = new Path()
  let box, fill = true, shortArc = false
  switch (mark.shape) {
    case "point": {
      const { x, y } = mark
      // The rings of a cost scale are a scale, not a mark: their radius is the solver's.
      const r = mark.role === "cost-ring" ? mark.radius : pointRadius(mark, sizes)
      traceDisk(path, x, y, r)
      box = { left: x - r, top: y - r, width: 2 * r, height: 2 * r }
      fill = mark.role !== "cost-ring"
      break
    }
    case "rect":
      box = { left: mark.x, top: mark.y, width: mark.width, height: mark.height }
      if (sizes?.corner) path.roundRect(box.left, box.top, box.width, box.height, sizes.corner)
      else path.rect(box.left, box.top, box.width, box.height)
      break
    case "path":
      box = bounds(mark.points)
      if (mark.points.length === 1) {
        // A path of one point is drawn as a dot, two thirds of a point's radius.
        const r = (sizes?.point ?? 3) * 2 / 3
        traceDisk(path, ...mark.points[0], r)
        box = { left: box.left - r, top: box.top - r, width: 2 * r, height: 2 * r }
      }
      else trace(path, mark.points, mark.closed, sizes?.corner)
      fill = mark.closed || mark.points.length === 1
      break
    case "polygon":
      for (const ring of mark.rings) trace(path, ring, true)
      box = bounds(mark.rings[0])
      break
    case "sector":
      shortArc = sector(path, mark, corner)
      box = sectorBounds(mark)
      break
    case "text":
      box = { left: mark.center[0] - mark.width / 2, top: mark.center[1] - mark.height / 2,
        width: mark.width, height: mark.height }
      path.rect(box.left, box.top, box.width, box.height)
      break
    default: throw new Error("Unsupported solver shape " + mark.shape)
  }
  const empty = mark.shape === "sector" && (mark.start === mark.end || !(mark.outer > 0) || mark.inner >= mark.outer) ||
    mark.shape === "point" && !(mark.radius > 0)
  return { mark, path, box, fill, empty, shortArc, radius: mark.shape === "point" ? box.width / 2 : undefined }
}

const colors = ["#267582", "#a65325", "#557640", "#785992", "#3166a1", "#9c4461", "#837029"]
export function seriesColor(index) { return colors[index % colors.length] }

const ink = "#182831"

/**
 * Paint one solver mark. `emphasis` is false, `"cursor"` or `"selected"`.
 * `item.color` is the color its look gave it, and `item.style` is what a style
 * rule asked of it, when one matched.
 */
export function paintSolverMark(ctx, item, emphasis, family, look, factor = 1) {
  const { mark, path, box, fill, style } = item
  if (item.empty) return
  const color = style?.fill ?? item.color
  const outline = emphasis ? look?.ink(emphasis === "selected" ? "selection" : "cursor", ink) ?? ink : style?.strokeFromMark ? item.color : style?.stroke ?? color
  const hollow = color === "none"
  ctx.fillStyle = hollow ? "transparent" : color
  ctx.strokeStyle = outline === "none" ? "transparent" : outline
  const sizes = look?.sizes
  ctx.lineWidth = emphasis ? emphasis === "selected" ? look?.selection.strokeWidth ?? 3 : sizes?.outline ?? 3
    : style?.strokeWidth ?? sizes?.stroke ?? 1.75
  const dash = !emphasis && style?.dash ? style.dash : mark.role === "residual" ? [4, 3] : null
  const opacity = factor * (style?.opacity ?? 1)
  if (mark.shape === "text") {
    ctx.font = mark.size + "px " + family
    ctx.textAlign = "left"
    ctx.textBaseline = "alphabetic"
    const { left, ascent, width, height } = item.textMetrics
    ctx.save()
    ctx.globalAlpha = opacity * (style?.fillOpacity ?? 1)
    // Match SVG textLength on x. A supplied box bounds the glyphs, but its
    // height must not enlarge small letters beyond their weighted font size.
    const sy = (item.inkHeight ?? Math.min(box.height, height)) / height
    ctx.translate(box.left, box.top + (box.height - height * sy) / 2)
    ctx.scale(box.width / width, sy)
    ctx.fillText(mark.text, left, ascent)
    ctx.restore()
    if (emphasis) {
      ctx.globalAlpha = opacity
      ctx.stroke(path)
      ctx.globalAlpha = 1
    }
  } else if (fill) {
    if (item.clip) {
      ctx.save()
      ctx.clip(item.clip, "evenodd")
    }
    interior(ctx, color, style, opacity, item.alpha ?? 1, box)
    ctx.fill(path, "evenodd")
    ctx.globalAlpha = opacity * (emphasis ? 1 : style?.strokeOpacity ?? 1)
    if (emphasis || style?.stroke || mark.role === "tile" || mark.role === "quartiles" || !box.width || !box.height) {
      if (dash) ctx.setLineDash(dash)
      ctx.stroke(path)
      if (dash) ctx.setLineDash([])
    }
    if (item.clip) ctx.restore()
    ctx.globalAlpha = 1
    if (mark.role === "tile" && item.visible.width >= 75 && item.visible.height >= 18) {
      const tile = item.visible
      ctx.fillStyle = look?.ink("text", ink) ?? ink
      ctx.font = "12px " + family
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.globalAlpha = opacity
      ctx.fillText(mark.key.slice(0, 3).join("/"), tile.left + tile.width / 2, tile.top + tile.height / 2, tile.width - 4)
      ctx.globalAlpha = 1
    }
  } else {
    // A line has no fill, so a rule's fill is the ink it is drawn in.
    ctx.globalAlpha = opacity * (emphasis ? 1 : style?.strokeOpacity ?? 1)
    if (dash) ctx.setLineDash(dash)
    ctx.stroke(path)
    if (dash) ctx.setLineDash([])
    ctx.globalAlpha = 1
  }
}

export function inside(ctx, item, x, y) {
  const { box, path, fill, empty } = item
  if (empty || x < box.left - 3 || y < box.top - 3 || x > box.left + box.width + 3 || y > box.top + box.height + 3) return false
  if (item.clip && !ctx.isPointInPath(item.clip, x, y, "evenodd")) return false
  return fill && box.width && box.height ? ctx.isPointInPath(path, x, y, "evenodd") : ctx.isPointInStroke(path, x, y)
}
