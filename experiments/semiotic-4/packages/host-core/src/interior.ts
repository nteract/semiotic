// Rust resolves colors, spacing, tint and geometry once for both Canvas and SVG.
// This is a rendering instruction, never a second user-facing pattern language.
export interface Tile {
  side: number
  path: string
  stroke: number
  ink: string | null
  opacity: number
  background: string | null
  tint: number
  shade?: { top: number; bottom: number }
  pulse?: number
}

interface Interior {
  tile?: Tile
  fillOpacity?: number
}

const patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>()

const signatures = new WeakMap<Tile, string>()
function signature(tile: Tile) {
  let key = signatures.get(tile)
  if (!key) {
    const { pulse: _pulse, ...paint } = tile
    signatures.set(tile, key = JSON.stringify(paint))
  }
  return key
}

interface Extent { top: number; height: number }

function repeat(ctx: CanvasRenderingContext2D, tile: Tile, color: string, box?: Extent) {
  let cache = patterns.get(ctx)
  if (!cache) patterns.set(ctx, cache = new Map())
  const shaded = tile.shade && box && box.height > 0 ? box : undefined
  const height = shaded ? Math.min(16384, Math.max(1, Math.ceil(shaded.height))) : tile.side
  // Match the output pixel grid. Downsampling a fixed supersampled tile
  // aliases thin hatch strokes as the pattern repeats across the mark.
  const { a, b, c, d } = ctx.getTransform()
  const scale = Math.min(3, Math.max(1, Math.hypot(a, b), Math.hypot(c, d)))
  const size = Math.min(384, Math.ceil(tile.side * scale))
  // Limit the strip area as well as its height for large sparse grids.
  const pixels = shaded ? Math.min(1536, Math.floor(147456 / size), Math.ceil(height * scale)) : size
  const key = signature(tile) + color + ":" + height + ":" + size + ":" + pixels
  function align(pattern: CanvasPattern) {
    pattern.setTransform({ a: tile.side / size, d: height / pixels, f: shaded?.top ?? 0 })
    return pattern
  }
  const cached = cache.get(key)
  if (cached) return align(cached)
  const canvas = ctx.canvas.ownerDocument.createElement("canvas")
  canvas.width = size
  canvas.height = pixels
  const cell = canvas.getContext("2d")!
  cell.scale(size / tile.side, pixels / height)
  const path = new Path2D(tile.path)
  cell.globalAlpha = tile.opacity
  if (tile.stroke) {
    cell.strokeStyle = tile.ink ?? color
    cell.lineWidth = tile.stroke
    cell.stroke(path)
  } else {
    cell.fillStyle = tile.ink ?? color
    if (shaded && tile.shade) {
      for (let y = 0; y < height; y += tile.side) {
        cell.fill(path)
        cell.translate(0, tile.side)
      }
      cell.setTransform(size / tile.side, 0, 0, pixels / height, 0, 0)
      cell.globalCompositeOperation = "destination-in"
      cell.globalAlpha = 1
      const ramp = cell.createLinearGradient(0, 0, 0, height)
      ramp.addColorStop(0, "rgba(0,0,0," + tile.shade.top + ")")
      ramp.addColorStop(1, "rgba(0,0,0," + tile.shade.bottom + ")")
      cell.fillStyle = ramp
      cell.fillRect(0, 0, tile.side, height)
    } else cell.fill(path)
  }
  if (tile.tint) {
    cell.globalCompositeOperation = "destination-over"
    cell.fillStyle = tile.background ?? color
    cell.globalAlpha = tile.tint
    cell.fillRect(0, 0, tile.side, height)
  }
  const pattern = ctx.createPattern(canvas, "repeat")!
  // A continuously changing ramp should not retain every previous color.
  if (cache.size >= 64) cache.delete(cache.keys().next().value!)
  cache.set(key, pattern)
  return align(pattern)
}

/** Select paint without changing the current path, clip, dash or hit geometry. */
export function interior(ctx: CanvasRenderingContext2D, fill: string, style: Interior | undefined, alpha: number, fallback = 1, box?: Extent) {
  const use = fill !== "none" && style?.tile
  ctx.globalAlpha = alpha * (use ? use.pulse ?? 1 : style?.fillOpacity ?? fallback)
  ctx.fillStyle = use ? repeat(ctx, use, fill, box) : fill === "none" ? "transparent" : fill
}

let sequence = 0
function svgTile(tile: Tile, fill: string, index?: number, box?: Extent) {
  // Standalone exports must be reproducible. A live DOM needs a separate
  // namespace so updating one mount cannot detach a sibling's paint.
  let id: string
  if (index === undefined) id = "semiotic-texture-" + (++sequence)
  else {
    let hash = 0
    for (const ch of signature(tile) + fill + (tile.shade && box ? JSON.stringify(box) : "")) hash = Math.imul(hash, 31) + ch.charCodeAt(0)
    id = "s4-paint-" + (hash >>> 0).toString(36) + "-" + index
  }
  return id
}

interface Definition {
  tag: string
  attrs: Record<string, string>
  children: Definition[]
}

/** Generate the same bounded nodes for in-document SVG and string export. */
export function definition(tile: Tile, fill: string, box?: Extent, index?: number): Definition {
  const id = svgTile(tile, fill, index, box)
  const node = (tag: string, attrs: Record<string,string>, ...children: Definition[]) => ({ tag, attrs, children })
  const width = String(tile.side)
  const ink = tile.ink ?? fill
  const shape = node("path", { d: tile.path, fill: tile.stroke ? "none" : ink, stroke: tile.stroke ? ink : "none",
    "stroke-width": String(tile.stroke), opacity: String(tile.opacity) })
  const patternUnits = "userSpaceOnUse"
  const shaded = tile.shade && box && box.height > 0 ? box : undefined
  const height = shaded ? String(shaded.height) : width
  const face = node("pattern", { id, patternUnits, width, height })
  if (tile.tint) face.children.push(node("rect", { width, height, fill: tile.background ?? fill,
    "fill-opacity": String(tile.tint), stroke: "none" }))
  if (shaded && tile.shade) {
    face.attrs.y = String(shaded.top)
    const stop = (offset: string, alpha: number) => node("stop", { offset, "stop-color": "white", "stop-opacity": String(alpha) })
    face.children.push(node("defs", {},
      node("pattern", {id: id + "-cell", patternUnits, width, height: width}, shape),
      node("linearGradient", { id: id + "-ramp", x2: "0", y2: "1" }, stop("0", tile.shade.top), stop("1", tile.shade.bottom)),
      node("mask", { id: id + "-mask", maskContentUnits: "objectBoundingBox" },
        node("rect", {width:"1", height:"1", fill: "url(#" + id + "-ramp)", stroke:"none"}))
    ), node("rect", {width, height, fill:"url(#" + id + "-cell)", mask:"url(#" + id + "-mask)", stroke:"none"}))
  } else face.children.push(shape)
  return face
}

/** A definition belongs to the painted element and is replaced with it. */
export function svgInterior(mark: SVGElement, tile: Tile, fill: string, box?: Extent) {
  function element(spec: Definition): SVGElement {
    const node = mark.ownerDocument.createElementNS("http://www.w3.org/2000/svg", spec.tag)
    for (const [k, v] of Object.entries(spec.attrs)) node.setAttribute(k, v)
    for (const child of spec.children) node.append(element(child))
    return node
  }
  const rect = box ?? { top: Number(mark.getAttribute("y")), height: Number(mark.getAttribute("height")) }
  const pattern = element(definition(tile, fill, rect))
  mark.before(pattern)
  mark.setAttribute("fill", "url(#" + pattern.id + ")")
  return pattern
}

/** Keep the state key beside its words, outside the categorical legend.
 * Mixed patterns have no single representative swatch. */
export function stateSwatch(doc: Document, patterns: { tile: Tile; fill?: string; state?: string }[], state: string) {
  const first = patterns.find(style => style.state === state)
  if (!first || patterns.some(style => style.state === state && signature(first.tile) !== signature(style.tile))) return
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("width", "30")
  svg.setAttribute("height", "16")
  svg.setAttribute("data-state-key", state)
  svg.style.verticalAlign = "middle"
  const face = doc.createElementNS(svg.namespaceURI!, "rect") as SVGRectElement
  face.setAttribute("width", "30")
  face.setAttribute("height", "16")
  svg.append(face)
  const color = first.fill && !patterns.some(style => style.state === state && style.fill !== first.fill)
    ? first.fill : "currentColor"
  svgInterior(face, first.tile, color)
  return svg
}
