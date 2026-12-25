import { clipRing, clipSegment, ringArea } from "./geo-clip.mjs"
import { fields, position } from "./geo-data.mjs"
import { surfaceOf, wrapLongitude } from "./geo-projections.mjs"

const rad = Math.PI / 180
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const wrap = x => x - Math.floor(x)
const latitude = y => Math.atan(Math.sinh((1 - 2 * y) * Math.PI)) / rad

const kinds = ["mercator", "equirectangular", "equalEarth", "naturalEarth", "orthographic", "albersUsa"]
/** Accept a name, or a name with the meridian down the middle of a world sheet. */
export function readProjection(value) {
  const given = typeof value === "string" ? { type: value } : value
  fields(given, ["type", "meridian"], "map projection")
  const { type, meridian } = given
  if (!kinds.includes(type)) throw RangeError("Unknown geographic projection")
  if (meridian !== undefined && (!["equalEarth", "naturalEarth"].includes(type) || !Number.isFinite(meridian) || Math.abs(meridian) > 180))
    throw RangeError("Set a meridian from -180 to 180 on an equalEarth or naturalEarth map")
  return { type, surface: surfaceOf(type, meridian), value: structuredClone(value) }
}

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

export function camera(plot, { type: projection, surface }, view) {
  const { width, height } = plot
  if (![width, height].every(n => Number.isFinite(n) && n >= 1 && n <= 16384))
    throw RangeError("Expected map dimensions from 1 to 16384")
  fields(view, ["center", "zoom"], "map view")
  const { center, zoom } = view
  if (!Number.isFinite(zoom) || zoom < -8 || zoom > 22) throw RangeError("Expected zoom from -8 to 22")
  const scale = 256 * 2 ** zoom
  const x = width / 2, y = height / 2
  if (surface) return sheetCamera(surface, view, scale, [x, y])
  const [cx, cy] = world(center, projection)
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
    const next = zoomTo(zoom, delta)
    const ratio = 1 - 2 ** (zoom - next)
    return { zoom: next, center: invert([x + (anchor[0] - x) * ratio, y + (anchor[1] - y) * ratio]) }
  }
  return { project, invert, screen, scale, zoomAt, world: p => world(p, projection), pan: (dx, dy) => ({ zoom, center: invert([x - dx, y - dy]) }) }
}

const zoomTo = (zoom, delta) => clamp(zoom + delta, -8, 22)

// One world on a sheet or a globe. A sheet slides under the plot. A globe
// turns, and its view center is the place that faces the reader.
function sheetCamera(surface, { center, zoom }, scale, [x, y]) {
  const [lon, lat] = position(center), globe = surface.facing?.(center), map = globe ?? surface
  const [cx, cy] = globe ? [0, 0] : surface.center(center)
  const screen = ([u, v]) => [x + (u - cx) * scale, y + (v - cy) * scale]
  const plane = ([a, b]) => [cx + (a - x) / scale, cy + (b - y) / scale]
  function pan(dx, dy) {
    if (!globe) return { zoom, center: surface.invert(plane([x - dx, y - dy]), true) }
    // Near a pole a small drag would turn many meridians. Slow it down there.
    const degrees = 360 / scale, across = Math.max(.2, Math.cos(lat * rad))
    return { zoom, center: [wrapLongitude(lon - dx * degrees / across), clamp(lat + dy * degrees, -90, 90)] }
  }
  return {
    map, screen, scale, pan,
    project(point) {
      const at = map.point(position(point))
      return at && screen(at)
    },
    invert(point) {
      if (!point.every(Number.isFinite)) throw RangeError("Expected finite screen coordinates")
      return map.invert(plane(point))
    },
    zoomAt(delta, anchor = [x, y]) {
      const next = zoomTo(zoom, delta)
      if (globe) return { zoom: next, center: [lon, lat] }
      const ratio = 1 - 2 ** (zoom - next)
      return { zoom: next, center: surface.invert(plane([x + (anchor[0] - x) * ratio, y + (anchor[1] - y) * ratio]), true) }
    }
  }
}

// Rust splits paths and polygon rings at the date line in a 256px square.
// Normalize once, while we still know which disconnected pieces belong together.
export function prepareWorld(solved, { type: projection, surface }) {
  if (surface) return prepareSheet(solved.geometry, surface)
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

function prepareSheet(geometry, surface) {
  let vertices = 0
  function count(n) {
    vertices += n
    if (vertices > 262144) throw RangeError("Too many projected map marks")
  }
  return geometry.map(mark => {
    const { shape, degrees } = mark
    return { mark, parts: shape === "point" ? degrees :
      shape === "path" ? surface.path(degrees, count) : surface.polygon(degrees, count) }
  })
}

function fitSheet({ width, height }, geometry, padding, surface) {
  const free = 1 - 2 * padding, zoom = scale => clamp(Math.log2(scale / 256), -8, 22)
  if (surface.facing) {
    // Turn the middle of the records to the reader. Always show the whole globe.
    const sum = [0, 0, 0]
    for (const { mark, parts } of geometry) {
      const points = mark.shape === "point" ? surface.path([parts], () => {}) : mark.shape === "path" ? parts : parts.rings[0]
      const mean = [0, 1, 2].map(i => points.reduce((n, p) => n + p[i], 0) / points.length)
      mean.forEach((v, i) => { sum[i] += v })
    }
    const [a, b, c] = sum, level = Math.hypot(a, b)
    const center = Math.hypot(level, c) < 1e-9 ? [0, 0] : [Math.atan2(b, a) / rad, Math.atan2(c, level) / rad]
    return { center, zoom: zoom(Math.PI * Math.min(width, height) * free) }
  }
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  function reach([x, y]) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  for (const { mark, parts } of geometry) {
    if (mark.shape === "point") {
      const at = surface.point(parts)
      if (at) reach(at)
    } else for (const p of parts.flat(mark.shape === "path" ? 1 : 2)) reach(p)
  }
  if (left > right) [left, top, right, bottom] = surface.home
  const dx = right - left, dy = bottom - top
  const scale = dx < 1e-14 && dy < 1e-14 ? 1024 : Math.min(width / Math.max(dx, 1e-14), height / Math.max(dy, 1e-14)) * free
  return { center: surface.invert([(left + right) / 2, (top + bottom) / 2], true), zoom: zoom(scale) }
}

// Cover the smallest circular interval containing all *segments*, including
// a polygon's interior. A largest-gap search over vertices alone can cut it.
export function fitView({ width, height }, geometry, padding, { type: projection, surface }) {
  if (!Number.isFinite(padding) || padding < 0 || padding >= .5) throw RangeError("Expected 0 ≤ fitPadding < 0.5")
  if (surface) return fitSheet({ width, height }, geometry, padding, surface)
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

// Use the same segment test for label placement as for viewport clipping.
export function crossesBox(points, left, top, width, height) {
  const local = ([x, y]) => [x - left, y - top]
  let a = local(points[0])
  for (let i = 1; i < points.length; i++) {
    const b = local(points[i])
    if (clipSegment(a, b, [0, 0, width, height])) return true
    a = b
  }
  return false
}

// Built-in and authored geometry share clipping and expansion bounds.
export function projectedMarks({ width, height }) {
  const marks = []
  const box = [0, 0, width, height]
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
    const rings = paths.map(ring => clipRing(ring, box))
    if (ringArea(rings[0]) > rings.slice(1).reduce((n, hole) => n + ringArea(hole), 0))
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
      const part = clipSegment(path[i - 1], next, box)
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

// Lines at least 36 pixels apart along the equator, named by their degrees.
export function graticule({ width, height }, { surface }, camera, lines, repeat) {
  const output = projectedMarks({ width, height }), { map, screen, scale } = camera
  const draw = (key, points) => output.line({ role: "graticule", shape: "path", key: ["graticule", ...key] }, points, 1)
  const every = [5, 10, 15].find(n => n * scale / 360 >= 36) ?? 30
  if (!surface) {
    if (!lines) return output.marks
    const [left] = screen([0, 0]), [right] = screen([1, 0]), side = right - left
    const nearest = Math.round((width - left - right) / (2 * side))
    const start = repeat ? Math.ceil(-right / side) : nearest, end = repeat ? Math.floor((width - left) / side) : nearest
    for (let copy = start; copy <= end; copy++) {
      for (let lon = -180; lon <= (copy === end ? 180 : 179); lon += every) {
        draw(["longitude", String(lon), String(copy)], [90, -90].map(lat => screen(camera.world([lon, lat]), copy)))
      }
      for (let lat = every - 90; lat < 90; lat += every) {
        const [, y] = camera.world([0, lat])
        if (y > 0 && y < 1) draw(["latitude", String(lat), String(copy)], [screen([0, y], copy), screen([1, y], copy)])
      }
    }
    return output.marks
  }
  const meridian = surface.meridian ?? 0, globe = map.rim
  const add = (key, from, to) => {
    const n = globe ? Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])) / 2.5 : 1
    const points = Array.from({ length: n + 1 }, (_, i) => [from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n])
    const prepared = surface.path(points, () => {})
    for (const [part, path] of (globe ? map.path(prepared) : prepared).entries()) draw([...key, String(part)], path.map(screen))
  }
  if (lines) {
    for (let lon = -180; lon < 180; lon += every) {
      const x = wrapLongitude(lon - meridian)
      if (!surface.outline || Math.abs(x) < 180) add(["longitude", String(lon)], [x, -90], [x, 90])
    }
    for (let lat = every - 90; lat < 90; lat += every) add(["latitude", String(lat)], [-180, lat], [180, lat])
    if (surface.outline) draw(["edge"], surface.path(surface.outline, () => {})[0].map(screen))
  }
  if (globe) draw(["edge"], map.rim.map(screen))
  return output.marks
}

export function placeWorld(geometry, camera, { width, height }, readings, sizes, repeat) {
  const output = projectedMarks({ width, height })
  const byId = new Map(readings.map(r => [r.id, r]))
  const maxFlow = readings.reduce((peak, r) => r.layer === "lines" ? Math.max(peak, r.value ?? 0) : peak, 0)
  const widthOf = row => row.value === null ? sizes.edge : maxFlow ? row.value / maxFlow * sizes.edge * 4 : 0
  const radiusOf = (row, mark) => row.value === null ? sizes.point : mark.radius * sizes.symbol / 16
  if (camera.map) {
    const { map, screen } = camera
    for (const { mark, parts } of geometry) {
      const { id, role, shape } = mark, row = byId.get(id)
      const base = i => ({ id, role, shape, key: [...mark.key, String(i)] })
      if (shape === "point") {
        const at = map.point(parts)
        if (at) output.point(base(0), screen(at), radiusOf(row, mark))
      } else if (shape === "polygon") {
        const pieces = map.rim ? map.polygon(parts) : parts
        pieces.forEach((rings, i) => output.polygon(base(i), rings.map(ring => ring.map(screen))))
      } else {
        const pieces = map.rim ? map.path(parts) : parts
        pieces.forEach((path, i) => output.line(base(i), path.map(screen), widthOf(row)))
      }
    }
    return output.marks
  }
  for (const { mark, paths, left, right, top, bottom } of geometry) {
    const { id, role, shape } = mark
    const row = byId.get(id)
    const radius = shape === "point" ? radiusOf(row, mark) : 0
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
      else output.line(base, paths[0].map(screen), widthOf(row))
    }
  }
  return output.marks
}
