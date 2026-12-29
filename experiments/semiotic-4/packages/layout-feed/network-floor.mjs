import { fields, reader } from "@semiotic-experiment/host-core/core/author-data.js"

// The plot is a floor seen from above and to one side. Distances along each
// floor axis keep their proportion, and height goes straight up the screen,
// so one matrix and a lift place everything. The layout never knows.
const views = {
  isometric: [45, Math.asin(Math.tan(Math.PI / 6)) * 180 / Math.PI], pixel: [45, 30], dimetric: [45, 20],
  // These two keep the shape of the floor, or of its front edge.
  military: [45], cabinet: [45]
}
const thick = 6, rise = [0, 1024]

function within(value, [low, high], path) {
  if (!(Number.isFinite(value) && value >= low && value <= high)) throw RangeError("Expected " + low + " to " + high + " for " + path)
  return value
}
/** A number for every node, or one read from each node's own row. */
function height(accessor, path, usual) {
  if (accessor === undefined || typeof accessor === "number") {
    const constant = accessor === undefined ? usual : within(accessor, rise, path)
    return () => constant
  }
  const read = reader(accessor, path)
  return node => node ? within(read(node.datum, node.index), rise, path + " of " + node.id) : usual
}

/** Read a request's `perspective`. Flat, or none, is null. */
export function perspective(given) {
  if (given === undefined || given === "flat") return null
  const config = typeof given === "string" ? { type: given } : given
  fields(config, ["type", "rotation", "tilt", "elevation", "thickness", "upright", "grid"], "perspective")
  const { type = "isometric", grid = false, upright = false } = config
  if (type === "flat") return null
  if (!Object.hasOwn(views, type)) throw TypeError("Expected flat, " + Object.keys(views).join(", ") + " as the perspective")
  const [turned, tilted] = views[type]
  if (config.tilt !== undefined && tilted === undefined) throw TypeError("A " + type + " view has no tilt to set")
  const turn = within(config.rotation ?? turned, [-360, 360], "perspective.rotation") * Math.PI / 180
  const tilt = within(config.tilt ?? tilted ?? 90, [5, 90], "perspective.tilt") * Math.PI / 180
  const cos = Math.cos(turn), sin = Math.sin(turn), squash = Math.sin(tilt)
  const floor = type === "cabinet" ? [1, 0, -cos / 2, sin / 2] : [cos, squash * sin, -sin, squash * cos]
  if (Math.abs(floor[0] * floor[3] - floor[1] * floor[2]) < 0.01) throw RangeError("This perspective.rotation shows the floor edge on")
  if (typeof grid !== "boolean") within(grid, [4, 16384], "perspective.grid")
  const stands = typeof upright === "boolean" ? () => upright : reader(upright, "perspective.upright")
  return {
    floor, up: tilted === undefined ? 1 : Math.cos(tilt), grid: grid === true ? 24 : grid,
    elevation: height(config.elevation, "perspective.elevation", 0),
    thickness: height(config.thickness, "perspective.thickness", thick),
    surface: typeof config.thickness === "number" ? config.thickness : thick,
    upright(node) {
      const value = typeof upright === "boolean" || node ? stands(node?.datum, node?.index) : false
      if (typeof value !== "boolean") throw TypeError("Expected true or false for perspective.upright of " + node.id)
      return value
    }
  }
}

/**
 * Fit the whole floor in the plot, with room for the highest top and for the
 * tallest upright drawing. The fit never depends on where a node is, so a
 * node being dragged does not move the floor under it.
 */
export function stand({ floor: [a, b, c, d], up }, { width, height }, high, tall) {
  const xs = [0, a * width, c * height, a * width + c * height], ys = [0, b * width, d * height, b * width + d * height]
  const left = Math.min(...xs), wide = Math.max(...xs) - left, top = Math.min(...ys), deep = Math.max(...ys) - top
  const pad = Math.min(12, width / 20, height / 20), over = Math.min(tall, height / 3)
  const k = Math.min((width - 2 * pad) / wide, (height - 2 * pad - over) / (deep + up * high)), lift = k * up
  const m = [a * k, b * k, c * k, d * k, (width - k * wide) / 2 - k * left, (height - k * deep + lift * high + over) / 2 - k * top]
  const det = m[0] * m[3] - m[1] * m[2]
  return {
    matrix: m, lift,
    at: z => [m[0], m[1], m[2], m[3], m[4], m[5] - lift * z],
    project: (x, y, z = 0) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5] - lift * z],
    unproject(sx, sy, z = 0) {
      const x = sx - m[4], y = sy - m[5] + lift * z
      return [(m[3] * x - m[2] * y) / det, (m[0] * y - m[1] * x) / det]
    }
  }
}


// Solved layouts share one elevation. Keep the original paths and use the
// same inverse for points, ribbons, pointer travel and keyboard anchors.
export function solvedFloor(given, plot) {
  if (given && typeof given === "object") {
    fields(given, ["type", "rotation", "tilt", "thickness", "elevation", "grid"], "perspective")
    for (const key of ["thickness", "elevation"]) if (given[key] !== undefined) within(given[key], rise, "perspective." + key)
  }
  const view = perspective(given)
  if (!view) return
  const { width, height } = plot
  const base = view.elevation(), top = base + view.surface
  const frame = stand(view, plot, top, 0)
  const [a,b,c,d] = frame.matrix
  function bounds({ left, top: y, width: w, height: h }) {
    const [cx,cy] = frame.project(left + w/2, y + h/2, top)
    const xSpan = Math.abs(a*w) + Math.abs(c*h), ySpan = Math.abs(b*w) + Math.abs(d*h)
    return { left: cx - xSpan/2, top: cy - ySpan/2, width: xSpan, height: ySpan }
  }
  function label(mark) {
    const [x, y] = frame.project(mark.x, mark.y, top)
    return { ...mark, x, y, box: mark.box && bounds(mark.box), r: mark.r * Math.min(Math.hypot(a,c), Math.hypot(b,d)) }
  }
  function shape(original) {
    if (original?.kind === "point") {
      const [x,y] = frame.project(original.x, original.y, top)
      return { ...original, x, y, radius: original.radius * Math.min(Math.hypot(a,c), Math.hypot(b,d)) }
    }
    if (original?.kind !== "rect") return original
    const box = bounds({ left: original.x, top: original.y, width: original.width, height: original.height })
    return { kind: "rect", x: box.left, y: box.top, width: box.width, height: box.height }
  }
  // Thin projected marks can be shorter than one CSS pixel. Give their
  // centers a three-pixel acquisition radius after exact hits have failed.
  function nearby(marks, x, y, scale) {
    const [cx, cy] = frame.project(x, y, top)
    let nearest = -1, distance = 3 * scale
    for (const [i, mark] of marks.entries()) {
      if (!(mark.r > 0 || mark.kind === "node" && mark.box) || mark.opacity === 0) continue
      const [u,v] = frame.project(mark.x, mark.y, top)
      const gap = Math.hypot(cx-u, cy-v)
      if (gap <= distance) {
        nearest = i
        distance = gap
      }
    }
    return nearest
  }
  let underneath
  function paint(context, look, draw) {
    context.save()
    context.transform(...frame.at(top))
    draw()
    context.restore()
    // Extend the visible silhouette down the vertical axis, behind the
    // actual vector drawing. Work is bounded independently of height.
    const drop = frame.lift * view.surface
    const canvas = context.canvas
    if (drop > 0) {
      underneath ??= canvas.ownerDocument.createElement("canvas")
      if (underneath.width !== canvas.width) underneath.width = canvas.width
      if (underneath.height !== canvas.height) underneath.height = canvas.height
      const shade = underneath.getContext("2d")
      shade.globalCompositeOperation = "copy"
      shade.drawImage(canvas, 0, 0)
      shade.globalCompositeOperation = "source-atop"
      shade.fillStyle = "rgba(0,0,0,.32)"
      shade.fillRect(0, 0, canvas.width, canvas.height)
      context.save()
      context.globalCompositeOperation = "destination-over"
      const steps = Math.min(12, Math.ceil(drop))
      context.globalAlpha = Math.min(1, 1.5 / steps)
      for (let i = 1; i <= steps; i++) context.drawImage(underneath, 0, i * drop / steps, width, height)
      context.restore()
    }
    if (view.grid) {
      context.save()
      context.globalCompositeOperation = "destination-over"
      context.transform(...frame.at(0))
      context.beginPath()
      for (let x = 0; x <= width; x += view.grid) { context.moveTo(x, 0); context.lineTo(x, height) }
      for (let y = 0; y <= height; y += view.grid) { context.moveTo(0, y); context.lineTo(width, y) }
      context.strokeStyle = look.ink("grid", "#ccd3d4")
      context.lineWidth = 1
      context.stroke()
      context.restore()
    }
  }
  return { paint, bounds, nearby, label, shape, drop: frame.lift * view.surface, fit: size => solvedFloor(given, size), unproject: (x, y) => frame.unproject(x, y, top) }
}
