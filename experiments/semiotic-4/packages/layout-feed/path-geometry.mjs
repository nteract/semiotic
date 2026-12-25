import { span } from "@semiotic-experiment/host-core/core/author-geometry.js"

// Paths here have passed the outline check, so this only has to read them.
const counts = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
const number = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y
const flag = /[\s,]*([01])/y

/** An elliptical arc as cubics, each within a quarter turn. */
function arc([x1, y1], [rx, ry, degrees, large, sweep], [x2, y2]) {
  if (!rx || !ry || x1 === x2 && y1 === y2) return [["L", x2, y2]]
  const phi = degrees * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi)
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2
  const u = cos * dx + sin * dy, v = cos * dy - sin * dx
  const grow = Math.max(1, Math.hypot(u / rx, v / ry)), a = rx * grow, b = ry * grow
  const away = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / ((u / a) ** 2 + (v / b) ** 2) - 1))
  const cx = away * a * v / b, cy = -away * b * u / a
  const first = Math.atan2((v - cy) / b, (u - cx) / a)
  let turn = Math.atan2((-v - cy) / b, (-u - cx) / a) - first
  if (sweep && turn < 0) turn += 2 * Math.PI
  if (!sweep && turn > 0) turn -= 2 * Math.PI
  const n = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9)), step = turn / n, k = 4 / 3 * Math.tan(step / 4)
  const place = (p, q) => [x2 + dx + cos * (cx + a * p) - sin * (cy + b * q), y2 + dy + sin * (cx + a * p) + cos * (cy + b * q)]
  return Array.from({ length: n }, (_, i) => {
    const s = first + step * i, t = s + step
    return ["C", ...place(Math.cos(s) - k * Math.sin(s), Math.sin(s) + k * Math.cos(s)),
      ...place(Math.cos(t) + k * Math.sin(t), Math.sin(t) - k * Math.cos(t)), ...(i === n - 1 ? [x2, y2] : place(Math.cos(t), Math.sin(t)))]
  })
}

/** An SVG path as absolute M, L, Q, C and Z steps, which any affine map carries exactly. */
export function steps(d) {
  const found = []
  let i = 0, command, at = [0, 0], origin = at, control, last
  for (;;) {
    while (/[\s,]/.test(d[i] ?? "")) i++
    if (i >= d.length) return found
    if (/[a-z]/i.test(d[i])) command = d[i++]
    const op = command.toUpperCase(), args = []
    for (let k = 0; k < counts[op]; k++) {
      const read = op === "A" && (k === 3 || k === 4) ? flag : number
      read.lastIndex = i
      args.push(Number(read.exec(d)[1]))
      i = read.lastIndex
    }
    const [x, y] = command === op ? [0, 0] : at
    const point = k => [args[k] + x, args[k + 1] + y]
    const end = op === "Z" ? origin : op === "H" ? [args[0] + x, at[1]] : op === "V" ? [at[0], args[0] + y] : point(counts[op] - 2)
    const reflected = same => same.includes(last) ? [2 * at[0] - control[0], 2 * at[1] - control[1]] : at
    if (op === "M") { origin = end; command = command === op ? "L" : "l"; found.push(["M", ...end]) }
    else if (op === "Z") found.push(["Z"])
    else if (op === "A") found.push(...arc(at, args, end))
    else if (op === "Q" || op === "T") {
      control = op === "Q" ? point(0) : reflected("QT")
      found.push(["Q", ...control, ...end])
    } else if (op === "C" || op === "S") {
      const start = op === "C" ? point(0) : reflected("CS")
      control = point(counts[op] - 4)
      found.push(["C", ...start, ...control, ...end])
    } else found.push(["L", ...end])
    at = end
    last = op
  }
}

/** Carry every step through `[a, b, c, d, e, f]`, as SVG and Canvas read a matrix. */
export function carry(path, [a, b, c, d, e, f]) {
  return path.map(step => {
    const next = [step[0]]
    for (let i = 1; i < step.length; i += 2) next.push(a * step[i] + c * step[i + 1] + e, b * step[i] + d * step[i + 1] + f)
    return next
  })
}

/** The path as text, and the box it fills. */
export function written(path) {
  let d = "", left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, x = 0, y = 0
  function reach(px, py) {
    left = Math.min(left, px); right = Math.max(right, px)
    top = Math.min(top, py); bottom = Math.max(bottom, py)
  }
  for (const step of path) {
    const n = step.length
    d += step[0]
    for (let i = 1; i < n; i++) d += (i > 1 ? " " : "") + Math.round(step[i] * 1000) / 1000
    if (n > 3) {
      const curve = n > 5 ? "cubic" : "quadratic", points = [[x, y]]
      for (let i = 1; i < n; i += 2) points.push([step[i], step[i + 1]])
      const [x0, x1] = span(points, 0, curve), [y0, y1] = span(points, 1, curve)
      reach(x0, y0)
      reach(x1, y1)
    } else if (step[0] === "L") {
      reach(x, y)
      reach(step[1], step[2])
    }
    if (n > 1) { x = step[n - 2]; y = step[n - 1] }
  }
  return { d, box: { left, top, width: right - left, height: bottom - top } }
}

/** Each closed piece of a filled path as a polygon. */
export function polygons(path, parts = 6) {
  const found = []
  let ring, x = 0, y = 0
  function add(px, py) {
    const last = ring.at(-1)
    if (!last || Math.abs(px - last[0]) > 1e-9 || Math.abs(py - last[1]) > 1e-9) ring.push([px, py])
  }
  for (const [op, ...v] of path) {
    if (op === "Z") continue
    if (op === "M") found.push(ring = [])
    if (v.length === 2) add(...v)
    else for (let i = 1; i <= parts; i++) {
      const t = i / parts, u = 1 - t
      const at = v.length === 4 ? (p, k) => u * u * p + 2 * u * t * v[k] + t * t * v[k + 2] :
        (p, k) => u * u * u * p + 3 * u * u * t * v[k] + 3 * u * t * t * v[k + 2] + t * t * t * v[k + 4]
      add(at(x, 0), at(y, 1))
    }
    [x, y] = v.slice(-2)
  }
  for (const ring of found) {
    const [first, last] = [ring[0], ring.at(-1)]
    if (ring.length > 1 && Math.abs(first[0] - last[0]) < 1e-9 && Math.abs(first[1] - last[1]) < 1e-9) ring.pop()
  }
  return found.filter(ring => ring.length > 2)
}
