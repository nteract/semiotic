import { stand } from "./network-floor.mjs"
export { perspective } from "./network-floor.mjs"
import { carry, polygons, steps, written } from "./path-geometry.mjs"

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
