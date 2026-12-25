// Projections with a curved outline. Mercator and equirectangular maps repeat
// sideways and stay with the camera. These draw one world on a sheet, or the
// near side of a globe. Plane units are world widths with y pointing down, so
// a zoom level means the same scale on every map.
import { clipRing, clipSegment, ringArea } from "./geo-clip.mjs"

const { PI, sin, cos, asin, acos, atan2, sqrt, abs, max, min, hypot } = Math
const rad = PI / 180, turn = 2 * PI
const clamp = (n, lo, hi) => max(lo, min(hi, n))
const step = 2.5
// Match camera.rs across round trips through radians and the solver's world coordinates.
const segments = degrees => max(1, Math.ceil((degrees - 1e-10) / step))

export const wrapLongitude = lon => abs(lon) <= 180 ? lon : lon - 360 * Math.floor((lon + 180) / 360)

const M = sqrt(3) / 2
const A = [1.340264, -.081106, .000893, .003796]
const equalEarth = {
  widest: 1 / (M * A[0]),
  angle: phi => asin(M * sin(phi)),
  latitude: l => asin(clamp(sin(l) / M, -1, 1)),
  stretch: l => cos(l) / (M * equalEarth.slope(l)),
  rise(l) {
    const l2 = l * l, l6 = l2 * l2 * l2
    return l * (A[0] + A[1] * l2 + l6 * (A[2] + A[3] * l2))
  },
  slope(l) {
    const l2 = l * l, l6 = l2 * l2 * l2
    return A[0] + 3 * A[1] * l2 + l6 * (7 * A[2] + 9 * A[3] * l2)
  }
}
const naturalEarth = {
  widest: .8707,
  angle: phi => phi,
  latitude: phi => clamp(phi, -PI / 2, PI / 2),
  stretch(phi) {
    const p2 = phi * phi, p4 = p2 * p2
    return .8707 - .131979 * p2 + p4 * (-.013791 + p4 * (.003971 * p2 - .001529 * p4))
  },
  rise(phi) {
    const p2 = phi * phi, p4 = p2 * p2
    return phi * (1.007226 + p2 * (.015085 + p4 * (-.044475 + .028874 * p2 - .005916 * p4)))
  },
  slope(phi) {
    const p2 = phi * phi, p4 = p2 * p2
    return 1.007226 + p2 * (.045255 + p4 * (-.311325 + .259866 * p2 - .065076 * p4))
  }
}

/** Cut long edges so that a straight edge in degrees can bend on the map. */
function dense(points, closed, count) {
  const out = closed ? [] : [points[0]]
  let a = closed ? points.at(-1) : points[0]
  for (let j = closed ? 0 : 1; j < points.length; j++) {
    const b = points[j]
    const n = segments(max(abs(b[0] - a[0]), abs(b[1] - a[1])))
    count(n)
    for (let i = 1; i < n; i++) out.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n])
    out.push(b)
    a = b
  }
  return out
}

function world({ widest, angle, latitude, stretch, rise, slope }, meridian) {
  const unit = 1 / (turn * widest), top = rise(angle(PI / 2))
  const flat = ([lon, lat]) => {
    const l = angle(lat * rad)
    return [lon * rad * stretch(l) * unit, -rise(l) * unit]
  }
  function invert([x, y], hold) {
    const height = -y / unit
    if (!hold && abs(height) > top + 1e-9) return null
    const goal = clamp(height, -top, top)
    let l = goal
    for (let i = 0; i < 25; i++) {
      const move = (rise(l) - goal) / slope(l)
      l -= move
      if (abs(move) < 1e-14) break
    }
    const lon = x / unit / stretch(l) / rad
    if (!hold && abs(lon) > 180 + 1e-7) return null
    // The camera must not jump to the other edge of the sheet.
    const edge = hold ? 180 - 1e-9 : 180
    return [wrapLongitude(clamp(lon, -edge, edge) + meridian), latitude(l) / rad]
  }
  const relative = ([lon, lat]) => [wrapLongitude(lon - meridian), lat]
  return {
    meridian, invert,
    point: p => flat(relative(p)),
    center: p => flat(relative(p)),
    polygon: (rings, count) => [rings.map(ring => dense(ring, true, count).map(flat))],
    path: (points, count) => [dense(points, false, count).map(flat)],
    outline: [[-180, -90], [-180, 90], [180, 90], [180, -90], [-180, -90]],
    home: [-.5, -top * unit, .5, top * unit]
  }
}

function conic(south, north) {
  const low = sin(south * rad), n = (low + sin(north * rad)) / 2
  const c = 1 + low * (2 * n - low), r0 = sqrt(c) / n
  return {
    flat([lon, lat]) {
      const r = sqrt(max(0, c - 2 * n * sin(lat * rad))) / n
      return [r * sin(lon * rad * n), r0 - r * cos(lon * rad * n)]
    },
    invert([x, y]) {
      const down = r0 - y
      return [atan2(x, down) / n / rad, asin(clamp((c - (x * x + down * down) * n * n) / (2 * n), -1, 1)) / rad]
    }
  }
}

const within = ([x, y], [left, top, right, bottom]) => x >= left && x <= right && y >= top && y <= bottom

function clipPath(points, box) {
  const paths = []
  let run = []
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]], part = clipSegment(a, b, box)
    if (part) {
      if (!run.length) run.push(part[0])
      run.push(part[1])
    }
    if (run.length > 1 && (!part || !within(b, box) || i === points.length - 1)) {
      paths.push(run)
      run = []
    }
  }
  return paths
}

// The three Albers maps of the usual U.S. composite, in radians around the
// middle of the lower 48. `reach` is the part of the world, in degrees from
// -96, that can land in the frame. Anything farther would fold back into it.
const usa = [
  { meridian: -96, center: [-.6, 38.7], parallels: [29.5, 45.5], scale: 1, shift: [0, 0],
    frame: [-.455, -.238, .455, .238], reach: [-60, 5, 60, 75] },
  { meridian: -154, center: [-2, 58.5], parallels: [55, 65], scale: .35, shift: [-.307, .201],
    frame: [-.425, .12, -.214, .234], reach: [-118, 35, 2, 85] },
  { meridian: -157, center: [-3, 19.9], parallels: [8, 18], scale: 1, shift: [-.205, .212],
    frame: [-.214, .166, -.115, .234], reach: [-81, 5, -41, 35] }
].map(({ parallels, center, meridian, scale, shift, ...rest }) => {
  const { flat, invert } = conic(...parallels), [cx, cy] = flat(center)
  const turned = meridian + 96
  return {
    ...rest,
    // Longitudes arrive relative to the middle of the lower 48.
    flat([lon, lat]) {
      const [x, y] = flat([lon - turned, lat])
      return [shift[0] + scale * (x - cx), shift[1] - scale * (y - cy)]
    },
    invert([x, y]) {
      const [lon, lat] = invert([(x - shift[0]) / scale + cx, cy - (y - shift[1]) / scale])
      return [wrapLongitude(lon + meridian), lat]
    }
  }
})
function albersUsa() {
  const [mainland, ...insets] = usa
  const shrink = ([x, y]) => [x / turn, y / turn]
  const relative = ([lon, lat]) => [wrapLongitude(lon + 96), lat]
  return {
    meridian: -96,
    point(p) {
      const place = relative(p)
      for (const { flat, frame, reach } of usa) {
        if (!within(place, reach)) continue
        const at = flat(place)
        if (within(at, frame)) return shrink(at)
      }
      return null
    },
    center: p => shrink(mainland.flat(relative(p))),
    invert([x, y], hold) {
      const at = [x * turn, y * turn]
      if (hold) return mainland.invert(at)
      const map = insets.find(({ frame }) => within(at, frame)) ?? (within(at, mainland.frame) && mainland)
      return map ? map.invert(at) : null
    },
    polygon: (rings, count) => usa.map(({ flat, frame, reach }) => rings.map(ring => {
      const near = clipRing(ring, reach)
      return near.length < 3 ? [] : clipRing(dense(near, true, count).map(flat), frame).map(shrink)
    }).filter(ring => ring.length > 2)).filter(rings => rings.length),
    path: (points, count) => usa.flatMap(({ flat, frame, reach }) => clipPath(points, reach)
      .flatMap(near => clipPath(dense(near, false, count).map(flat), frame)).map(path => path.map(shrink))),
    home: mainland.frame.map(v => v / turn)
  }
}

const vector = ([lon, lat]) => {
  const a = lon * rad, b = lat * rad
  return [cos(a) * cos(b), sin(a) * cos(b), sin(b)]
}
const place = ([x, y, z]) => [atan2(y, x) / rad, atan2(z, hypot(x, y)) / rad]

/** Follow the shortest way over the ground, in degrees. */
export function greatCircle(from, to) {
  const a = vector(from), b = vector(to)
  const angle = acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1))
  if (PI - angle <= 1e-7) throw RangeError("antipodal route needs an intermediate waypoint")
  const n = segments(angle / rad)
  const path = [from]
  for (let i = 1; i < n; i++) {
    const u = sin((1 - i / n) * angle) / sin(angle), v = sin(i / n * angle) / sin(angle)
    path.push(place([u * a[0] + v * b[0], u * a[1] + v * b[1], u * a[2] + v * b[2]]))
  }
  path.push(to)
  return path
}

/** Measure longitudes from the middle of a sheet and split a path at its edge. */
export function splitAt(path, meridian) {
  const parts = []
  let run = []
  for (const [lon, lat] of path) {
    const x = wrapLongitude(lon - meridian), a = run.at(-1)
    if (a && abs(x - a[0]) > 180) {
      const side = a[0] > 0 ? 180 : -180, far = x + 2 * side
      const t = far === a[0] ? 0 : (side - a[0]) / (far - a[0]), y = a[1] + t * (lat - a[1])
      run.push([side, y])
      parts.push(run)
      run = [[-side, y]]
    }
    run.push([x, lat])
  }
  parts.push(run)
  return parts
}

/** Keep a ring in one piece over the date line. */
function unwrapped(ring) {
  let last
  return ring.map(([lon, lat]) => {
    last = last === undefined ? lon : lon + 360 * Math.round((last - lon) / 360)
    return [last, lat]
  })
}

const longitudes = ring => ring.reduce(([lo, hi], [x]) => [min(lo, x), max(hi, x)], [Infinity, -Infinity])

function contains(rings, [lon, at]) {
  // A shape closed over a pole has an edge along it. Test just short of the pole.
  const lat = max(-90 + 1e-9, min(90 - 1e-9, at))
  return [-360, 0, 360].some(turned => {
    const x = lon + turned
    let inside = false
    for (const ring of rings) {
      let a = ring.at(-1)
      for (const b of ring) {
        if (a[1] > lat !== b[1] > lat && x < a[0] + (lat - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) inside = !inside
        a = b
      }
    }
    return inside
  })
}

function arc(from, to, points) {
  const a = atan2(from[1], from[0])
  let d = atan2(to[1], to[0]) - a
  if (d > PI) d -= turn
  if (d < -PI) d += turn
  const n = segments(abs(d) / rad)
  for (let i = 1; i <= n; i++) points.push(i === n ? to : [cos(a + d * i / n), sin(a + d * i / n)])
}

const globe = {
  // Geometry is turned for every view. Keep its vectors, not its positions.
  // `drawn` has no seam where the filled shape was closed over a pole.
  polygon({ filled, drawn }, count) {
    const degrees = filled.map(unwrapped)
    const [west, east] = longitudes(degrees[0])
    for (const hole of degrees.slice(1)) {
      const [lo, hi] = longitudes(hole), turned = 360 * Math.floor((west + east - lo - hi) / 720 + .5)
      for (const p of hole) p[0] += turned
    }
    return { degrees, rings: drawn.map(ring => dense(unwrapped(ring), false, count).slice(1).map(vector)) }
  },
  path: (points, count) => {
    count(points.length)
    return points.map(vector)
  },
  /** Everything as the reader sees it from above `center`. */
  facing([lon, lat]) {
    const a = lon * rad, b = lat * rad
    const east = [-sin(a), cos(a), 0]
    const north = [-sin(b) * cos(a), -sin(b) * sin(a), cos(b)]
    const out = [cos(b) * cos(a), cos(b) * sin(a), sin(b)]
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
    const turned = v => [dot(v, east), -dot(v, north), dot(v, out)]
    const shrink = ([x, y]) => [x / turn, y / turn]
    const slide = ([x, y], at) => {
      const r = hypot(x, y)
      return r < 1e-12 ? at : [x / r, y / r]
    }
    const rim = (p, q) => {
      const t = p[2] / (p[2] - q[2]), x = p[0] + t * (q[0] - p[0]), y = p[1] + t * (q[1] - p[1]), r = hypot(x, y)
      return [x / r, y / r]
    }
    const behind = [wrapLongitude(lon + 180), -lat]
    return {
      point(p) {
        const [x, y, z] = turned(vector(p))
        return z >= 0 ? shrink([x, y]) : null
      },
      invert([px, py]) {
        const x = px * turn, y = -py * turn, r2 = x * x + y * y
        if (r2 > 1 + 1e-9) return null
        const z = sqrt(max(0, 1 - r2))
        return place([0, 1, 2].map(i => x * east[i] + y * north[i] + z * out[i]))
      },
      path(vectors) {
        const paths = []
        let run = [], a
        for (const v of vectors) {
          const b = turned(v)
          if (a && a[2] >= 0 !== b[2] >= 0) run.push(rim(a, b))
          if (a && a[2] >= 0 && b[2] < 0) {
            paths.push(run)
            run = []
          }
          if (b[2] >= 0) run.push([b[0], b[1]])
          a = b
        }
        paths.push(run)
        return paths.filter(path => path.length > 1).map(path => path.map(shrink))
      },
      // Slide the hidden part of an outline along the ground, straight away
      // from the point opposite the reader, until it reaches the rim. No
      // visible place is crossed on the way, so the inside stays the inside,
      // unless the opposite point is inside. Then the fill is inside out, and
      // the rim itself turns it back.
      polygon({ degrees, rings }) {
        let faced = rings.map(ring => ring.map(turned)), behind = [wrapLongitude(lon + 180), -lat]
        if (!faced.some(ring => ring.some(p => p[2] >= 0))) return contains(degrees, [lon, lat]) ? [[circle.map(shrink)]] : []
        // An outline through the opposite point leaves open which way it slides.
        // Look from a hair to one side, where the question has an answer.
        for (const angle of aside) {
          if (!faced.some(crossesOpposite)) break
          const lean = [0, 1, 2].map(i => out[i] + hair * (cos(angle) * east[i] + sin(angle) * north[i]))
          const size = hypot(...lean), o = lean.map(v => v / size), along = dot(east, o)
          const e = east.map((v, i) => v - along * o[i]), length = hypot(...e), x = e.map(v => v / length)
          const y = [o[1] * x[2] - o[2] * x[1], o[2] * x[0] - o[0] * x[2], o[0] * x[1] - o[1] * x[0]]
          faced = rings.map(ring => ring.map(v => [dot(v, x), -dot(v, y), dot(v, o)]))
          behind = place(o.map(v => -v))
        }
        const flat = faced.map(ring => {
          const points = []
          let a = ring.at(-1), at = a[2] >= 0 ? a : slide(a, [1, 0])
          for (const b of ring) {
            const near = a[2] >= 0, next = b[2] >= 0
            if (near !== next) {
              const edge = rim(a, b)
              if (near) points.push(edge)
              else arc(at, edge, points)
              at = edge
            }
            const to = next ? [b[0], b[1]] : slide(b, at)
            if (next) points.push(to)
            else arc(at, to, points)
            at = to
            a = b
          }
          return points
        })
        if (contains(degrees, behind)) flat.push(circle)
        // The largest ring bounds the rest, whichever side of the globe it came from.
        return [flat.map(ring => [ringArea(ring), ring]).sort((a, b) => b[0] - a[0]).map(([, ring]) => ring.map(shrink))]
      },
      rim: circle.map(shrink)
    }
  }
}
// A hundredth of a second of arc, in three directions that no two edges can all share.
const hair = 1e-6 * rad, aside = [.5, 2.6, 4.7, 1.3]
/** Whether a hidden stretch of an outline passes through the point opposite the reader. */
function crossesOpposite(ring) {
  let a = ring.at(-1)
  for (const b of ring) {
    if (a[2] < 0 && b[2] < 0) {
      const dx = b[0] - a[0], dy = b[1] - a[1], span = dx * dx + dy * dy
      const t = span ? max(0, min(1, -(a[0] * dx + a[1] * dy) / span)) : 0
      if (hypot(a[0] + t * dx, a[1] + t * dy) < hair / 16) return true
    }
    a = b
  }
  return false
}
const circle = Array.from({ length: 360 / step + 1 }, (_, i) => {
  const a = i * step % 360 * rad
  return [cos(a), sin(a)]
})

const surfaces = {
  equalEarth: meridian => world(equalEarth, meridian),
  naturalEarth: meridian => world(naturalEarth, meridian),
  albersUsa,
  orthographic: () => globe
}
/** The four maps that never repeat, or undefined for a rectangular one. */
export const surfaceOf = (type, meridian = 0) => surfaces[type]?.(meridian)
