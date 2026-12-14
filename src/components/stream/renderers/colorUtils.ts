import { cachePaint, MAX_CACHED_PAINTS, readCachedPaint } from "./canvasPaintCache"
import type { GradientStop } from "../../charts/shared/gradient"
/**
 * Color utilities shared across canvas renderers.
 *
 * Kept here (not in layouts/hierarchyUtils or a deeper shared module) so
 * renderers don't reach into unrelated layers for primitive helpers.
 */

export function isNoneCanvasPaint(paint: unknown): boolean {
  return typeof paint === "string" && paint.trim().toLowerCase() === "none"
}

type ScratchColorContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const FALLBACK_RGB: readonly [number, number, number] = [78, 121, 167]
const SENTINEL = "#010203"

const rasterColorCache = new Map<string, readonly [number, number, number]>()
let scratch: ScratchColorContext | null = null

/** Each caller owns its canvas. Reading a color must never overwrite a hatch tile. */
export function createPaintCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return canvas
}

function rasterizeCanvasColor(normalized: string): [number, number, number] | null {
  // Gradients apply opacity separately. Remove the final alpha from the
  // browser's normalized color before 8-bit premultiplication loses RGB.
  const opaque = normalized.replace(/\s*\/[^()]+\)$/, ")")
  const cached = readCachedPaint(rasterColorCache, opaque)
  if (cached) return [...cached]
  try {
    const ctx = scratch ??= createPaintCanvas(1, 1).getContext("2d") as ScratchColorContext | null
    if (!ctx) return null
    // A rejected assignment must never reuse the previous pixel's color.
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = "transparent"
    ctx.fillStyle = opaque
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data
    // Also rejects non-rasterizing DOM stubs, which return zeroed pixels.
    if (alpha !== 255) return null
    cachePaint(rasterColorCache, opaque, [r, g, b], MAX_CACHED_PAINTS)
    return [r, g, b]
  } catch {
    return null
  }
}

/**
 * Resolve any valid CSS color string to an [r, g, b] tuple.
 *
 * Uses the canvas's own fillStyle round-trip to normalize first: assigning a
 * CSS color to `ctx.fillStyle` and reading it back yields `#rrggbb`,
 * `rgba(r, g, b, a)`, or a CSS Color 4 serialization (`oklch(...)`,
 * `oklab(...)`, `color(srgb ...)`, `color-mix(...)`). Hex, comma-separated
 * `rgb()`, and `color(srgb ...)` are parsed directly; other accepted CSS
 * Color 4 values are rasterized on a cached 1x1 scratch canvas so gradients
 * and contrast checks honor modern CSS color tokens.
 *
 * The prior fillStyle is restored so this is callable from the middle of a
 * draw without disturbing in-progress paint state.
 */
export function parseCanvasColor(ctx: CanvasRenderingContext2D, color: string): [number, number, number] {
  const prev = ctx.fillStyle
  let normalized: string
  try {
    ctx.fillStyle = SENTINEL
    ctx.fillStyle = color
    // Valid space-separated rgb() can serialize to the sentinel itself.
    // A second baseline distinguishes it from a rejected assignment.
    if (ctx.fillStyle === SENTINEL) {
      ctx.fillStyle = "#000000"
      ctx.fillStyle = color
      if (ctx.fillStyle !== SENTINEL) return [...FALLBACK_RGB]
    }
    normalized = ctx.fillStyle
  } catch {
    return [...FALLBACK_RGB]
  } finally {
    ctx.fillStyle = prev
  }

  if (normalized.startsWith("#")) {
    // Canvas returns #rrggbb (never the short form after round-trip)
    return [
      parseInt(normalized.slice(1, 3), 16),
      parseInt(normalized.slice(3, 5), 16),
      parseInt(normalized.slice(5, 7), 16),
    ]
  }
  const m = normalized.match(/^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (m) return [+m[1], +m[2], +m[3]]

  if (normalized.startsWith("color(srgb ")) {
    const channels = normalized.slice(11, -1).split(/[\s/]+/, 3).map(Number)
    if (channels.length === 3 && channels.every(Number.isFinite)) {
      const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
      return [byte(channels[0]), byte(channels[1]), byte(channels[2])]
    }
  }

  return rasterizeCanvasColor(normalized) ?? [...FALLBACK_RGB]
}

/** Invalid numeric stops cannot be painted by either canvas or SVG. */
export function validGradientStops(stops: GradientStop[]): GradientStop[] {
  return stops.filter(stop => Number.isFinite(stop.offset) && (stop.opacity == null || Number.isFinite(stop.opacity)))
}
