import type { HighlightSurface, RowHighlight } from "./core/keyed-table.js"
import type { SemanticEvidence, SemanticShape } from "./core/semantic.js"
import { bitmapLimits } from "./core/scatter-canvas.js"
import { systemInk, watchDisplay } from "./core/display.js"

type Id = string | number
export type LinkRelation = "shared" | "part-of" | "overlap"
export interface LinkMatch {
  readonly view: string
  readonly id: Id
  readonly legend?: true
  readonly relation: LinkRelation
  /** Counts of distinct original records in the intersection, target and source. */
  readonly shared: number
  readonly total: number
  readonly sourceTotal: number
}
export interface LinkStyle {
  stroke: string
  strokeWidth: number
  dash: readonly number[]
  opacity: number
  halo: string
}
export type LinkStyles = Partial<Record<LinkRelation, Partial<LinkStyle>>> |
  ((mark: LinkMatch) => Partial<LinkStyle> | undefined)

const defaults: Record<LinkRelation, LinkStyle> = {
  shared: { stroke: "#5123a8", strokeWidth: 3, dash: [], opacity: 1, halo: "#fff" },
  "part-of": { stroke: "#a63800", strokeWidth: 3, dash: [6, 3], opacity: 1, halo: "#fff" },
  overlap: { stroke: "#00655c", strokeWidth: 3, dash: [2, 3], opacity: 1, halo: "#fff" },
}

// Invalid colors silently preserve the previous Canvas stroke. Two different
// starting values distinguish a rejected assignment from a valid matching color.
function canvasColor(context: CanvasRenderingContext2D, color: string) {
  if (typeof color !== "string") return false
  context.strokeStyle = "#000"
  context.strokeStyle = color
  const first = context.strokeStyle
  context.strokeStyle = "#fff"
  context.strokeStyle = color
  return first === context.strokeStyle
}

function resolveStyle(match: LinkMatch, styles: LinkStyles, context: CanvasRenderingContext2D) {
  const next = typeof styles === "function" ? styles(match) : styles[match.relation]
  const style = { ...defaults[match.relation], ...next }
  if (!Number.isFinite(style.strokeWidth) || style.strokeWidth <= 0 ||
    !Number.isFinite(style.opacity) || style.opacity < 0 || style.opacity > 1 ||
    !Array.isArray(style.dash) || style.dash.some(n => !Number.isFinite(n) || n < 0) ||
    ![style.stroke, style.halo].every(color => canvasColor(context, color)))
    throw TypeError("Invalid link style for " + match.relation)
  return style
}

function describe({ relation, shared, total, sourceTotal }: LinkMatch) {
  if (relation === "shared") return "Shared · same " + total + (total === 1 ? " record" : " records")
  if (relation === "part-of") return shared === total
    ? "Part of the source · " + shared + " of " + sourceTotal + " records"
    : "Source is part of this mark · " + shared + " of " + total + " records"
  return "Partial overlap · " + shared + " of " + total + " records in this mark, " + sourceTotal + " in the source"
}

export interface LinkGeometry {
  evidence: Pick<SemanticEvidence, "width" | "height" | "plot">
  shapes: Map<Id, SemanticShape>
  surface: HighlightSurface
}

/** An independent layer keeps hit testing, selection, authored styling and evidence intact. */
export function highlightLayer({ evidence, shapes, surface }: LinkGeometry) {
  const { element } = surface
  const attachment = Symbol()
  const doc = element.ownerDocument
  const win = doc.defaultView!
  const { width, height, plot } = evidence
  let canvas: HTMLCanvasElement | undefined
  let display: ReturnType<typeof watchDisplay> | undefined
  let repaint: (() => void) | undefined
  function clear() {
    display?.dispose()
    display = undefined
    repaint = undefined
    if (!canvas) return
    canvas.remove()
    surface.highlightRows?.(new Map(), attachment)
    surface.legend?.controls.highlightRows(new Map(), attachment)
    canvas = undefined
  }

  function paint(matches: LinkMatch[], styles: LinkStyles, legendMatches: LinkMatch[] = []) {
    if (!matches.length) return clear()
    const layer = canvas ?? doc.createElement("canvas")
    const context = layer.getContext("2d")
    if (!context) throw Error("Cross-highlighting requires a 2D context")
    layer.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none"
    layer.dataset.linkHighlights = String(matches.length)
    layer.setAttribute("aria-hidden", "true")
    const ratio = Math.min(win.devicePixelRatio || 1, bitmapLimits.dimension / Math.max(width, height),
      Math.sqrt(bitmapLimits.pixels / (width * height)))
    const w = Math.max(1, Math.round(width * ratio))
    const h = Math.max(1, Math.round(height * ratio))
    if (layer.width !== w) layer.width = w
    if (layer.height !== h) layer.height = h
    context.setTransform(w / width, 0, 0, h / height, 0, 0)
    context.clearRect(0, 0, width, height)
    context.translate(plot.x, plot.y)
    const forced = win.matchMedia("(forced-colors: active)").matches ? systemInk(element) : null
    const readings = new Map<Id, RowHighlight>()
    const resolved = new Map<LinkRelation, LinkStyle>()
    const reading = (match: LinkMatch, into: Map<Id, RowHighlight>) => {
      const { id, relation } = match
      const style = resolved.get(relation) ?? resolveStyle(match, styles, context)
      if (typeof styles !== "function") resolved.set(relation, style)
      const stroke = forced?.highlight ?? style.stroke
      into.set(id, { relation, description: describe(match), stroke, dash: style.dash })
      return { style, stroke }
    }
    for (const match of matches) {
      const { id } = match
      const shape = shapes.get(id)!
      const { style, stroke } = reading(match, readings)
      let paths = surface.paths?.(id)
      if (!paths?.length) {
        const path = new win.Path2D()
        if (shape.kind === "point") path.arc(shape.x, shape.y, shape.radius + 3, 0, 2 * Math.PI)
        else path.rect(shape.x, shape.y, shape.width, shape.height)
        paths = [path]
      }
      context.globalAlpha = forced ? 1 : style.opacity
      context.setLineDash([...style.dash])
      context.lineJoin = "round"
      context.strokeStyle = forced?.background ?? style.halo
      context.lineWidth = style.strokeWidth + 2
      for (const path of paths) context.stroke(path)
      context.strokeStyle = stroke
      context.lineWidth = style.strokeWidth
      for (const path of paths) context.stroke(path)
    }
    // A second matched mark can sit under the first mark's tooltip.
    if (layer.parentElement !== element) element.insertBefore(layer, element.querySelector(':scope > [role="tooltip"]'))
    canvas = layer
    surface.highlightRows?.(readings, attachment)
    if (surface.legend) {
      const keys = new Map<Id, RowHighlight>()
      for (const match of legendMatches) reading(match, keys)
      surface.legend.controls.highlightRows(keys, attachment)
    }
    repaint = () => paint(matches, styles, legendMatches)
    display ??= watchDisplay(win, () => repaint?.())
  }
  return { paint, clear }
}
