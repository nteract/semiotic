import { fields, reader } from "@semiotic-experiment/host-core/core/author-data.js"
import { coordinate } from "@semiotic-experiment/host-core/core/author-geometry.js"
import { carry, polygons, steps, written } from "./path-geometry.mjs"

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
function stand({ floor: [a, b, c, d], up }, { width, height }, high, tall) {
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

function union(boxes) {
  const left = Math.min(...boxes.map(b => b.left)), top = Math.min(...boxes.map(b => b.top))
  return { left, top, right: Math.max(...boxes.map(b => b.left + b.width)), bottom: Math.max(...boxes.map(b => b.top + b.height)) }
}

const path = part => part.offset ? carry(steps(part.d), [1, 0, 0, 1, ...part.offset]) : steps(part.d)
const placed = (part, route) => ({ ...part, ...written(route), offset: undefined, transform: undefined })
/** Lettering faces the reader wherever its anchor lands. */
const lettered = (part, [x, y]) => ({ ...part, text: { ...part.text, x, y } })
const ring = points => points.map((p, i) => [i ? "L" : "M", ...p]).concat([["Z"]])

/**
 * The sides of a slab whose top is `route`, down to `drop` below it. Only a
 * side that faces the reader shows, and light comes from the left.
 */
function sides(part, route, drop) {
  const found = []
  if (part.line || part.fill === "none" || drop < 0.25) return found
  for (const points of polygons(route)) {
    const n = points.length, next = i => points[(i + 1) % n]
    const sign = Math.sign(points.reduce((sum, [x, y], i) => sum + x * next(i)[1] - next(i)[0] * y, 0))
    const shade = points.map(([x, y], i) => {
      const dx = next(i)[0] - x, dy = next(i)[1] - y, away = -sign * dx / Math.hypot(dx, dy)
      return away > 0.02 ? Math.round((sign * dy / Math.hypot(dx, dy) + 1) * 2) : undefined
    })
    const strip = run => {
      const edge = [...run.map(i => points[i]), next(run.at(-1))]
      return ring([...edge, ...edge.map(([x, y]) => [x, y + drop]).reverse()])
    }
    const start = shade.findIndex((s, i) => s !== undefined && shade.at(i - 1) === undefined)
    if (start < 0) continue
    let wall, face
    for (let j = 0; j <= n; j++) {
      const i = (start + j) % n, tone = j === n ? undefined : shade[i]
      if (face && tone !== face.tone) {
        wall.faces.push(placed({ line: false, fill: "#000000", opacity: 0.12 + 0.06 * face.tone, aside: "shade" }, strip(face.run)))
        face = undefined
      }
      if (tone === undefined) {
        if (wall) found.push([placed({ ...part, stroke: undefined, dash: undefined }, strip(wall.run)), ...wall.faces])
        wall = undefined
        continue
      }
      wall ??= { run: [], faces: [] }
      wall.run.push(i)
      face ??= { tone, run: [] }
      face.run.push(i)
    }
  }
  return found
}

/** Draw a compiled flat scene on the tilted floor. Reading order, IDs and records stay as they were. */
export function tilt(view, { rows, background, foreground }, plot) {
  const byId = new Map(rows.map(row => [row.id, row])), levels = new Map()
  // A part of a reading rests on the reading that encloses it.
  function level(row) {
    const chain = []
    for (let at = row; at && !levels.has(at); at = byId.get(at.navParent)) chain.push(at)
    for (const at of chain.reverse()) {
      const under = levels.get(byId.get(at.navParent)), base = under?.top ?? 0, depth = (under?.depth ?? -1) + 1
      const node = at.kind === "node" ? at.source : undefined, upright = at.kind !== "link" && view.upright(node)
      const foot = base + (node ? view.elevation(node) : 0)
      levels.set(at, { base, foot, depth, upright, top: at.kind === "link" ? base : foot + (upright ? 0 : view.thickness(node)) })
    }
    return levels.get(row)
  }
  const ends = new Map(), centers = new Map()
  let high = 0, tall = 0
  for (const row of rows) {
    const box = union([...row.parts, ...row.items].filter(part => part.d).map(part => part.box))
    const { source, kind } = row, node = kind === "node" && source.x !== undefined
    const at = { box, x: node ? source.x : (box.left + box.right) / 2, y: node ? source.y : (box.top + box.bottom) / 2, node }
    centers.set(row, at)
    const { top, upright } = level(row)
    high = Math.max(high, top)
    if (upright) tall = Math.max(tall, box.bottom - box.top)
    if (kind === "node" && !ends.has(source.id)) ends.set(source.id, row)
  }
  const frame = stand(view, plot, high, tall), { matrix, lift, project } = frame

  function link(row) {
    const [a, b] = [row.source.source, row.source.target].map(end => ends.get(end.id ?? end))
    const base = level(row).base
    // A link drawn as part of a card lies on the card, whatever height its ends stand at.
    if (!a || !b || byId.has(row.navParent)) return { map: frame.at(base) }
    const { x, y } = centers.get(a), to = centers.get(b), dx = to.x - x, dy = to.y - y, length = dx * dx + dy * dy
    const from = levels.get(a).foot, slope = length ? (levels.get(b).foot - from) / length : 0
    // Its height changes evenly from one end to the other, so it stays one matrix.
    const m = frame.at(from)
    m[1] -= lift * slope * dx
    m[3] -= lift * slope * dy
    m[5] += lift * slope * (dx * x + dy * y)
    const up = [[levels.get(a), from], [levels.get(b), from + slope * length]].some(([{ base }, z]) => z > base)
    return { map: m, shadow: up ? frame.at(Math.min(levels.get(a).base, levels.get(b).base)) : undefined }
  }
  const on = (map, parts) => parts.map(part => part.d ? placed(part, carry(path(part), map)) :
    lettered(part, carry([["L", part.text.x, part.text.y]], map)[0].slice(1)))
  const shadow = (part, map) => ({ ...placed({ line: part.line, fill: part.line ? "none" : "text", stroke: part.line ? "text" : "none",
    strokeWidth: part.strokeWidth, dash: part.dash, opacity: 0.12, aside: "guide" }, carry(path(part), map)) })

  const drawn = rows.map(row => {
    if (row.kind === "link") {
      const { map, shadow: ground } = link(row), parts = on(map, row.parts)
      return { ...row, items: row.separate ? on(map, row.items) : parts.filter(part => part.d),
        parts: [...(ground ? row.parts.filter(part => part.d).map(part => shadow(part, ground)) : []), ...parts] }
    }
    const { base, foot, top, upright } = level(row), { x, y, box, node } = centers.get(row)
    const [sx, sy] = project(x, y, top), under = []
    if (foot > base) {
      const solid = row.parts.find(part => part.d && !part.line && part.fill !== "none")
      if (solid && !upright) under.push(shadow(solid, frame.at(base)))
      under.push(placed({ line: true, fill: "none", stroke: "muted", strokeWidth: 1, dash: [2, 2], aside: "guide" },
        [["M", ...project(x, y, base)], ["L", ...project(x, y, foot)]]))
    }
    const map = upright ? [1, 0, 0, 1, sx - x, sy - box.bottom] : frame.at(top)
    // The lines of a label keep their spacing on the screen. They hang from
    // the node, or from their own middle where the layout placed them itself.
    function tops(parts) {
      const words = parts.filter(part => part.text).map(part => part.text)
      const mean = key => words.reduce((sum, text) => sum + text[key], 0) / words.length
      const [ax, ay] = node || !words.length ? [x, y] : [mean("x"), mean("y")], [px, py] = project(ax, ay, top)
      return parts.map(part => part.text && !upright ?
        lettered(part, [px + part.text.x - ax, py + part.text.y - ay]) : on(map, [part])[0])
    }
    const around = parts => upright ? [] : parts.filter(part => part.d)
      .flatMap(part => sides(part, carry(path(part), map), lift * (top - foot)))
      .sort(([a], [b]) => a.box.top + a.box.height - b.box.top - b.box.height).flat()
    const walls = around(row.parts), parts = tops(row.parts)
    const targets = row.separate ? [...(row.proxy ? [] : around(row.items)), ...tops(row.items)] : [...walls, ...parts]
    return { ...row, parts: [...under, ...walls, ...parts], items: targets.filter(part => part.d && !part.aside) }
  })

  const lines = []
  if (view.grid) {
    const { width, height } = plot, step = view.grid
    for (let x = step; x < width; x += step) lines.push(["M", x, 0], ["L", x, height])
    for (let y = step; y < height; y += step) lines.push(["M", 0, y], ["L", width, y])
    lines.push(...ring([[0, 0], [width, 0], [width, height], [0, height]]))
  }
  return {
    rows: drawn, order: paintOrder(rows, drawn, centers, matrix),
    background: [...(lines.length ? [placed({ line: true, fill: "none", stroke: "muted", strokeWidth: 1, opacity: 0.25 }, carry(lines, matrix))] : []),
      ...on(matrix, background)],
    foreground: on(frame.at(view.surface), foreground),
    floor: { project, unproject: frame.unproject, foot: id => ends.has(id) ? levels.get(ends.get(id)).foot : 0 }
  }
}

/**
 * What is nearer the reader is painted later. Links keep their turn. A card
 * is followed at once by its own parts, so a nearer card never covers them
 * and a farther card's parts never cover it.
 */
function paintOrder(rows, drawn, centers, [, right, , down]) {
  const order = rows.map((_, i) => i).sort((a, b) => rows[a].zIndex - rows[b].zIndex)
  const at = new Map(rows.map((row, i) => [row.id, i])), layers = new Map()
  order.forEach((i, turn) => {
    if (rows[i].kind === "link") return
    if (!layers.has(rows[i].zIndex)) layers.set(rows[i].zIndex, [])
    layers.get(rows[i].zIndex).push(turn)
  })
  const near = i => { const { x, y } = centers.get(rows[i]); return right * x + down * y }
  const nearest = line => {
    line.sort((a, b) => near(a) - near(b))
    return line.length > 1000 ? line : apart(line, i => centers.get(rows[i]).box, i => union(drawn[i].items.map(part => part.box)), right, down)
  }
  for (const slots of layers.values()) {
    const members = slots.map(turn => order[turn]), layer = new Set(members), parts = new Map(), tops = []
    for (const i of members) {
      const parent = at.get(rows[i].navParent)
      if (parent === undefined || parent === i || !layer.has(parent)) tops.push(i)
      else if (parts.has(parent)) parts.get(parent).push(i)
      else parts.set(parent, [i])
    }
    const sorted = [], next = nearest(tops).reverse()
    while (next.length) {
      const i = next.pop()
      sorted.push(i)
      if (parts.has(i)) next.push(...nearest(parts.get(i)).reverse())
    }
    slots.forEach((turn, i) => { order[turn] = sorted[i] })
  }
  return order
}

/** Centers mislead for a long card beside a small one. Compare the sides they face each other with. */
function apart(line, foot, ink, right, down) {
  const feet = new Map(line.map(i => [i, foot(i)])), inks = new Map(line.map(i => [i, ink(i)]))
  const side = (a0, a1, b0, b1, way) => a1 <= b0 ? -Math.sign(way) : b1 <= a0 ? Math.sign(way) : 0
  function behind(a, b) {
    const p = inks.get(a), q = inks.get(b)
    if (p.right <= q.left || q.right <= p.left || p.bottom <= q.top || q.bottom <= p.top) return false
    const f = feet.get(a), g = feet.get(b)
    const x = side(f.left, f.right, g.left, g.right, right), y = side(f.top, f.bottom, g.top, g.bottom, down)
    return x * y >= 0 && x + y < 0
  }
  const sorted = [], seen = new Set()
  function add(i) {
    if (seen.has(i)) return
    seen.add(i)
    for (const j of line) if (!seen.has(j) && behind(j, i)) add(j)
    sorted.push(i)
  }
  line.forEach(add)
  return sorted
}
