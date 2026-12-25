import { outline } from "./outline.js"
import { fields, size } from "./author-data.js"
import type { Position } from "./author-data.js"

export type Paint = "series" | "text" | "muted" | "surface" | "edge" | "rise" | "fall" | "caution" | "note" | "none" | `#${string}`
export type Vertex = readonly [number, number]
export interface Stroke {
  stroke?: Paint
  strokeWidth?: number
  opacity?: number
  dash?: readonly number[]
}
export type Glyph = Stroke & { fill?: Paint } & (
  | ({ shape: "point"; radius: number } & Position)
  | ({ shape: "rect"; width: number; height: number } & Position)
  | { shape: "outline"; d: string; x?: number; y?: number }
  | { shape: "path"; points: readonly Vertex[]; closed?: boolean; curve?: "linear" | "quadratic" | "cubic" }
  | ({ shape: "text"; text: string; anchor?: "start" | "middle" | "end"; fontSize?: number } & Position)
)
export type Drawing = Glyph | readonly Glyph[]

const channels = ["shape", "fill", "stroke", "strokeWidth", "opacity", "dash"]
const shapes = {
  point: ["x", "y", "radius"],
  rect: ["x", "y", "width", "height"],
  outline: ["d", "x", "y"],
  path: ["points", "closed", "curve"],
  text: ["x", "y", "text", "fontSize", "anchor"]
}
const colors = new Set(["series", "text", "muted", "surface", "edge", "rise", "fall", "caution", "note", "none"])
function paint(value: Paint | undefined, path: string) {
  if (value === undefined || colors.has(value) ||
      typeof value === "string" && /^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(value)) return value
  throw TypeError("Expected a theme role or hex color for " + path)
}

export function coordinate(n: number, path: string) {
  if (!Number.isFinite(n) || Math.abs(n) > 2 ** 30) throw RangeError("Invalid coordinate for " + path)
  return n
}

// Include the interior extrema of a Bézier, not its off-plot control points.
export function span(points: readonly Vertex[], axis: 0 | 1, curve: string) {
  if (curve === "linear") {
    let low = Infinity, high = -Infinity
    for (const point of points) {
      low = Math.min(low, point[axis])
      high = Math.max(high, point[axis])
    }
    return [low, high]
  }
  const [a, b, c, d] = points.map(point => point[axis])
  const cubic = curve === "cubic"
  const ends = [a, cubic ? d : c]
  const u = cubic ? d - 3 * c + 3 * b - a : 0
  const v = (cubic ? 2 : 1) * (c - 2 * b + a)
  const w = b - a
  const turns = [-w / v]
  if (u !== 0) {
    // Taking the root from the larger sum keeps the turn of a curve that is
    // almost quadratic, which subtracting two nearly equal numbers loses.
    const q = -(v + (v < 0 ? -1 : 1) * Math.sqrt(v * v - 4 * u * w)) / 2
    turns.splice(0, 1, q / u, w / q)
  }
  for (const t of turns) {
    if (!(t > 0 && t < 1)) continue
    const s = 1 - t
    ends.push(cubic ? a * s ** 3 + 3 * b * t * s * s + 3 * c * t * t * s + d * t ** 3 :
      a * s * s + 2 * b * t * s + c * t * t)
  }
  return [Math.min(...ends), Math.max(...ends)]
}

export interface Bounds { left: number; top: number; width: number; height: number }
export interface Part extends Stroke {
  fill?: Paint
  line: boolean
  d?: string
  offset?: Vertex
  transform?: string
  text?: { x: number; y: number; text: string; anchor: string; size: number }
  box?: Bounds
}

/** One budget for the complete scene. Compile once per layout, before a frame can change. */
export function drawingCompiler() {
  let pieces = 0, vertices = 0, pathBytes = 0
  function part(g: Glyph, path: string): Part {
    if (!g || !Object.hasOwn(shapes, g.shape)) throw TypeError("Unknown shape in " + path)
    fields(g, [...channels, ...shapes[g.shape]], path)
    const { opacity, strokeWidth, dash } = g
    const fill = paint(g.fill, path + ".fill"), stroke = paint(g.stroke, path + ".stroke")
    if (opacity !== undefined && !(Number.isFinite(opacity) && opacity > 0 && opacity <= 1))
      throw RangeError("Expected opacity above 0 through 1 for " + path)
    if (strokeWidth !== undefined) size(strokeWidth, path)
    if (dash !== undefined) {
      if (!Array.isArray(dash) || dash.length > 32) throw RangeError("Invalid dash for " + path)
      for (const n of dash) size(n, path)
    }
    const style = { opacity, fill, stroke, strokeWidth, dash: dash && [...dash] }
    if (g.shape === "outline") {
      if (typeof g.d !== "string" || (pathBytes += g.d.length) > 8_388_608) throw RangeError("Invalid outline in " + path)
      const result = outline(g.d, path, span, 262144 - vertices)
      vertices += result.vertices
      const line = fill === "none" || fill === undefined && stroke !== undefined
      if (line && stroke === "none") throw TypeError("Expected outline ink in " + path)
      const { x = 0, y = 0 } = g
      const box = result.box
      if (x === 0 && y === 0) return { ...style, d: g.d, box, line }
      box.left = coordinate(box.left + coordinate(x, path), path)
      box.top = coordinate(box.top + coordinate(y, path), path)
      return { ...style, d: g.d, box, line, offset: [x, y], transform: "translate(" + x + " " + y + ")" }
    }
    if (g.shape === "path") {
      const { points, curve = "linear", closed = false } = g
      if (!Array.isArray(points) || points.length < (closed ? 3 : 2) || (vertices += points.length) > 262144 ||
          typeof closed !== "boolean" || !(curve === "linear" || curve === "quadratic" && points.length === 3 ||
            curve === "cubic" && points.length === 4)) throw RangeError("Invalid path in " + path)
      for (const point of points) {
        if (!Array.isArray(point) || point.length !== 2) throw TypeError("Expected [x,y] in " + path)
        coordinate(point[0], path)
        coordinate(point[1], path)
      }
      if (!closed && (stroke === "none" || fill && fill !== "none")) throw TypeError("Open paths require stroke only in " + path)
      const [left, right] = span(points, 0, curve), [top, bottom] = span(points, 1, curve)
      if (left === right && top === bottom) throw RangeError("Empty path in " + path)
      const command = curve === "linear" ? "L" : curve === "quadratic" ? "Q" : "C"
      const pairs = points.map(([x, y]) => x + "," + y)
      return { ...style, line: !closed, d: "M" + pairs[0] + command + pairs.slice(1).join(" ") + (closed ? "Z" : ""),
        box: { left, top, width: right - left, height: bottom - top } }
    }
    const x = coordinate(g.x, path), y = coordinate(g.y, path)
    if (g.shape === "text") {
      const { text, anchor = "middle" } = g
      if (typeof text !== "string" || !text.trim() || text.length > 2048 || !["start", "middle", "end"].includes(anchor))
        throw TypeError("Invalid text in " + path)
      return { ...style, line: false, text: { x, y, text, anchor, size: size(g.fontSize ?? 12, path) } }
    }
    if (g.shape === "rect") {
      const w = size(g.width, path), h = size(g.height, path)
      return { ...style, line: false, d: "M" + x + "," + y + "h" + w + "v" + h + "h-" + w + "Z",
        box: { left: x, top: y, width: w, height: h } }
    }
    const r = size(g.radius, path)
    const arc = "a" + r + "," + r + " 0 1 0 "
    return { ...style, line: false, d: "M" + (x-r) + "," + y + arc + (2*r) + ",0" + arc + (-2*r) + ",0Z",
      box: { left: x - r, top: y - r, width: 2 * r, height: 2 * r } }
  }
  return (drawing: Drawing, name: string) => {
    const glyphs = Array.isArray(drawing) ? drawing : [drawing]
    if ((pieces += glyphs.length) > 131072) throw RangeError("Too many shapes")
    return Array.from(glyphs, (g, i) => part(g, name + "[" + i + "]"))
  }
}
