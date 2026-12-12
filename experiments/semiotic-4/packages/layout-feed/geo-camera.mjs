import { fields, position } from "./geo-data.mjs"

const rad = Math.PI / 180
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const wrap = x => x - Math.floor(x)
const latitude = y => Math.atan(Math.sinh((1 - 2 * y) * Math.PI)) / rad

function world(point, projection) {
  const [lon, lat] = position(point)
  const y = projection === "equirectangular" ? .5 - lat / 360 :
    (1 - Math.asinh(Math.tan(clamp(lat, -85.0511287798066, 85.0511287798066) * rad)) / Math.PI) / 2
  return [(lon + 180) / 360, clamp(y, 0, 1)]
}

function degrees([x, y], projection) {
  return [wrap(x) * 360 - 180, projection === "equirectangular"
    ? clamp((.5 - y) * 360, -90, 90) : latitude(clamp(y, 0, 1))]
}

export function camera(plot, projection, view) {
  const { width, height } = plot
  if (![width, height].every(n => Number.isFinite(n) && n >= 1 && n <= 16384))
    throw RangeError("Expected map dimensions from 1 to 16384")
  fields(view, ["center", "zoom"], "map view")
  const { center, zoom } = view
  if (!Number.isFinite(zoom) || zoom < -8 || zoom > 22) throw RangeError("Expected zoom from -8 to 22")
  const [cx, cy] = world(center, projection)
  const scale = 256 * 2 ** zoom
  const x = width / 2, y = height / 2
  const screen = ([u, v], copy = 0) => [x + (u + copy - cx) * scale, y + (v - cy) * scale]
  function project(point) {
    const w = world(point, projection)
    return screen(w, Math.round(cx - w[0]))
  }
  function invert([a, b]) {
    if (![a, b].every(Number.isFinite)) throw RangeError("Expected finite screen coordinates")
    return degrees([cx + (a - x) / scale, cy + (b - y) / scale], projection)
  }
  function zoomAt(delta, anchor = [x, y]) {
    const next = clamp(zoom + delta, -8, 22)
    const ratio = 1 - 2 ** (zoom - next)
    return { zoom: next, center: invert([x + (anchor[0] - x) * ratio, y + (anchor[1] - y) * ratio]) }
  }
  return { project, invert, screen, scale, zoomAt, pan: (dx, dy) => ({ zoom, center: invert([x - dx, y - dy]) }) }
}

// Rust splits paths and polygon rings at the date line in a 256px square.
// Normalize once, while we still know which disconnected pieces belong together.
export function prepareWorld(solved, projection) {
  const flat = projection === "equirectangular"
  return solved.geometry.map(mark => {
    const fromRust = ([x, y]) => {
      if (flat && mark.shape === "path" && (y < 1e-9 || y > 256 - 1e-9))
        throw RangeError("Great-circle route exceeds the solver’s latitude range")
      return [x / 256, flat && mark.shape === "path" ? .5 - latitude(y / 256) / 360 : y / 256]
    }
    const parts = mark.shape === "point" ? [[[mark.x, mark.y]]] :
      mark.shape === "path" ? [mark.points] : mark.rings
    const paths = parts.map(part => part.map(fromRust))
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    for (const path of paths) for (const [x, y] of path) {
      left = Math.min(x, left)
      right = Math.max(x, right)
      top = Math.min(y, top)
      bottom = Math.max(y, bottom)
    }
    return { mark, paths, left, right, top, bottom }
  })
}

// Cover the smallest circular interval containing all *segments*, including
// a polygon's interior. A largest-gap search over vertices alone can cut it.
export function fitView({ width, height }, geometry, padding, projection) {
  if (!Number.isFinite(padding) || padding < 0 || padding >= .5) throw RangeError("Expected 0 ≤ fitPadding < 0.5")
  const ordered = [...geometry].sort((a, b) => a.left - b.left)
  let x = .5, dx = 1, lo = 0, hi = 1
  if (ordered.length) {
    let end = ordered[0].right, gap = -1
    lo = ordered[0].top
    hi = ordered[0].bottom
    for (let i = 0; i < ordered.length; i++) {
      const piece = ordered[i]
      end = Math.max(end, piece.right)
      lo = Math.min(lo, piece.top)
      hi = Math.max(hi, piece.bottom)
      const next = ordered[i + 1]?.left ?? ordered[0].left + 1
      if (next - end > gap) {
        gap = next - end
        dx = 1 - gap
        x = wrap(next + dx / 2)
      }
    }
  }
  const free = 1 - 2 * padding
  const scale = dx < 1e-14 && hi - lo < 1e-14 ? 1024 :
    Math.min(width / Math.max(dx, 1e-14), height / Math.max(hi - lo, 1e-14)) * free
  return { center: degrees([x, (lo + hi) / 2], projection), zoom: clamp(Math.log2(scale / 256), -8, 22) }
}

function clipSegment([x, y], [r, b], w, h) {
  const dx = r - x, dy = b - y
  let low = 0, high = 1
  for (const [d, n] of [[-dx, x], [dx, w - x], [-dy, y], [dy, h - y]]) {
    if (!d && n < 0) return null
    if (d < 0) low = Math.max(low, n / d)
    if (d > 0) high = Math.min(high, n / d)
  }
  return low < high && (dx || dy)
    ? [[x + low * dx, y + low * dy], [x + high * dx, y + high * dy]] : null
}

// Use the same segment test for label placement as for viewport clipping.
export function crossesBox(points, left, top, width, height) {
  const local = ([x, y]) => [x - left, y - top]
  let a = local(points[0])
  for (let i = 1; i < points.length; i++) {
    const b = local(points[i])
    if (clipSegment(a, b, width, height)) return true
    a = b
  }
  return false
}

function clipRing(ring, width, height) {
  for (const [axis, edge, side] of [[0, 0, 1], [1, 0, 1], [0, width, -1], [1, height, -1]]) {
    const clipped = []
    let a = ring.at(-1)
    for (const b of ring) {
      const inside = p => (p[axis] - edge) * side >= 0
      if (inside(a) !== inside(b)) {
        const t = (edge - a[axis]) / (b[axis] - a[axis])
        clipped.push(a.map((v, i) => i === axis ? edge : v + (b[i] - v) * t))
      }
      if (inside(b)) clipped.push(b)
      a = b
    }
    ring = clipped
  }
  return ring
}

function area(points) {
  let sum = 0, a = points.at(-1)
  for (const b of points) {
    sum += a[0] * b[1] - a[1] * b[0]
    a = b
  }
  return Math.abs(sum) / 2
}

// Built-in and authored geometry share clipping and expansion bounds.
export function projectedMarks({ width, height }) {
  const marks = []
  let vertices = 0
  function add(mark, count) {
    vertices += count
    if (vertices > 262144 || marks.length >= 65536) throw RangeError("Too many projected map marks")
    marks.push(mark)
  }
  function point(base, [x, y], radius) {
    if (radius > 0 && x + radius > 0 && x - radius < width && y + radius > 0 && y - radius < height)
      add({ ...base, x, y, radius }, 1)
  }
  function polygon(base, paths) {
    const rings = paths.map(ring => clipRing(ring, width, height))
    if (area(rings[0]) > rings.slice(1).reduce((n, hole) => n + area(hole), 0))
      add({ ...base, rings: rings.filter(ring => ring.length >= 3) }, rings.reduce((n, ring) => n + ring.length, 0))
  }
  function line(base, path, stroke) {
    if (!stroke) return
    let points = [], partIndex = 0
    function flush() {
      if (points.length > 1) add({ ...base, key: [...base.key, String(partIndex++)], closed: false, points, stroke }, points.length)
      points = []
    }
    for (let i = 1; i < path.length; i++) {
      const next = path[i]
      const part = clipSegment(path[i - 1], next, width, height)
      if (part) {
        if (!points.length) points.push(part[0])
        points.push(part[1])
      }
      if (!part || next[0] < 0 || next[0] > width || next[1] < 0 || next[1] > height) flush()
    }
    flush()
  }
  return { marks, point, polygon, line }
}

export function placeWorld(geometry, camera, { width, height }, readings, sizes, repeat) {
  const output = projectedMarks({ width, height })
  const byId = new Map(readings.map(r => [r.id, r]))
  const maxFlow = readings.reduce((peak, r) => r.layer === "lines" ? Math.max(peak, r.value ?? 0) : peak, 0)
  for (const { mark, paths, left, right, top, bottom } of geometry) {
    const { id, role, shape } = mark
    const row = byId.get(id)
    const radius = shape === "point" ? row.value === null ? sizes.point : mark.radius * sizes.symbol / 16 : 0
    const [l, t] = camera.screen([left, top]), [r, b] = camera.screen([right, bottom])
    if (t - radius > height || b + radius < 0) continue
    const first = Math.ceil((-r - radius) / camera.scale), last = Math.floor((width - l + radius) / camera.scale)
    // With an overview, show a single world around the camera. Across the
    // date line both halves remain visible even without repeated world tiles.
    const nearest = Math.round((width - l - r) / (2 * camera.scale))
    const start = repeat ? first : Math.max(first, nearest)
    const end = repeat ? last : Math.min(last, nearest)
    if (end - start > 66) throw RangeError("Too many repeated worlds")
    for (let copy = start; copy <= end; copy++) {
      const base = { id, role, shape, key: [...mark.key, String(copy)] }
      const screen = p => camera.screen(p, copy)
      if (shape === "point") output.point(base, screen(paths[0][0]), radius)
      else if (shape === "polygon") output.polygon(base, paths.map(ring => ring.map(screen)))
      else {
        const stroke = row.value === null ? sizes.edge : maxFlow ? row.value / maxFlow * sizes.edge * 4 : 0
        output.line(base, paths[0].map(screen), stroke)
      }
    }
  }
  return output.marks
}
