import type { Bounds, Vertex } from "./author-geometry.js"

type Include = (x: number, y: number) => void
type Span = (points: readonly Vertex[], axis: 0 | 1, curve: string) => number[]

// SVG endpoint to center conversion, including radius correction. As in
// V3's svgPathBounds, only extrema on the swept portion enter the bounds.
function arc(start: Vertex, end: Vertex, args: number[], include: Include) {
  const [a, b, degrees, large, clockwise] = args
  const phi = degrees * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi)
  const dx = (start[0] - end[0]) / 2, dy = (start[1] - end[1]) / 2
  if (!a || !b || (!dx && !dy)) return
  const u = c * dx + s * dy, v = c * dy - s * dx
  const scale = Math.max(1, Math.hypot(u / a, v / b))
  const rx = a * scale, ry = b * scale
  const factor = (large === clockwise ? -1 : 1) * Math.sqrt(Math.max(0, 1 / ((u / rx) ** 2 + (v / ry) ** 2) - 1))
  const x = factor * rx * v / ry, y = -factor * ry * u / rx
  if (![x, y].every(Number.isFinite)) throw RangeError("Unrepresentable elliptical arc")
  const first = Math.atan2((v - y) / ry, (u - x) / rx)
  const last = Math.atan2((-v - y) / ry, (-u - x) / rx)
  const tau = 2 * Math.PI
  const distance = (t: number) => ((clockwise ? t - first : first - t) % tau + tau) % tau
  const ex = Math.atan2(-ry * s, rx * c), ey = Math.atan2(ry * c, rx * s)
  for (const t of [ex, ex + Math.PI, ey, ey + Math.PI]) {
    if (distance(t) > distance(last) + 1e-12) continue
    const px = x + rx * Math.cos(t), py = y + ry * Math.sin(t)
    include(end[0] + dx + c * px - s * py, end[1] + dy + s * px + c * py)
  }
}

// Validate the entire path before handing the same string to Canvas and SVG.
// A browser can otherwise silently paint just a prefix of a malformed route.
export function outline(d: string, name: string, span: Span, remaining: number): { box: Bounds; vertices: number } {
  function invalid(): never { throw RangeError("Invalid outline in " + name) }
  if (typeof d !== "string" || d.length > 1_048_576) invalid()
  let i = 0, vertices = 0, command = "", previous = ""
  let at: Vertex = [0, 0], origin = at, control = at
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  function include(x: number, y: number) {
    if (!(Math.abs(x) <= 2 ** 30 && Math.abs(y) <= 2 ** 30)) invalid()
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  function spaces() { while (i < d.length && /[ \n\r\t]/.test(d[i])) i++ }
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y
  spaces()
  while (i < d.length) {
    const explicit = /[a-z]/i.test(d[i])
    if (explicit) command = d[i++]
    const op = command.toUpperCase()
    if (!previous && op !== "M") invalid()
    const n = ({ M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 } as Record<string, number>)[op]
    if (n === undefined || (vertices += op === "C" ? 3 : /[SQ]/.test(op) ? 2 : 1) > remaining) invalid()
    const args: number[] = []
    for (let k = 0; k < n; k++) {
      spaces()
      if ((k || !explicit) && d[i] === ",") { i++; spaces() }
      if (op === "A" && (k === 3 || k === 4)) {
        if (d[i] !== "0" && d[i] !== "1") invalid()
        args.push(Number(d[i++]))
      } else {
        number.lastIndex = i
        const v = Number(number.exec(d)?.[0])
        if (!(Math.abs(v) <= 2 ** 30) || op === "A" && k < 2 && v < 0) invalid()
        args.push(v)
        i = number.lastIndex
      }
    }
    const [x, y] = op === command ? [0, 0] : at
    const point = (k: number): Vertex => [args[k] + x, args[k + 1] + y]
    const end: Vertex = op === "Z" ? origin : op === "H" ? [args[0] + x, at[1]] :
      op === "V" ? [at[0], args[0] + y] : point(n - 2)
    if (op === "M") {
      origin = end
      command = op === command ? "L" : "l"
    } else {
      include(...at)
      include(...end)
      if (op === "A") arc(at, end, args, include)
      if (/[CQST]/.test(op)) {
        const cubic = op === "C" || op === "S"
        const reflect = (cubic ? /[CS]/ : /[QT]/).test(previous)
        const first: Vertex = op === "C" || op === "Q" ? point(0) : reflect ?
          [2 * at[0] - control[0], 2 * at[1] - control[1]] : at
        control = cubic ? point(n - 4) : first
        const points = cubic ? [at, first, control, end] : [at, first, end]
        const curve = cubic ? "cubic" : "quadratic"
        const [x0, x1] = span(points, 0, curve), [y0, y1] = span(points, 1, curve)
        include(x0, y0)
        include(x1, y1)
      }
      if (op === "Z") command = ""
    }
    at = end
    previous = op
    spaces()
  }
  if (left === Infinity || (left === right && top === bottom)) invalid()
  return { box: { left, top, width: right - left, height: bottom - top }, vertices }
}
