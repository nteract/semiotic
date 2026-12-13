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
const MAX_RASTER_CACHE_SIZE = 256

const rasterColorCache = new Map<string, readonly [number, number, number]>()
let scratchColorCtx: ScratchColorContext | null = null
let scratchOffscreenCtor: unknown = undefined

function getScratchColorContext(): ScratchColorContext | null {
  const currentOffscreen = typeof OffscreenCanvas !== "undefined" ? OffscreenCanvas : undefined
  if (scratchColorCtx && scratchOffscreenCtor === currentOffscreen) {
    return scratchColorCtx
  }

  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null
  try {
    if (currentOffscreen) {
      canvas = new currentOffscreen(1, 1)
    } else if (typeof document !== "undefined") {
      const el = document.createElement("canvas")
      el.width = 1
      el.height = 1
      canvas = el
    }
  } catch {
    return null
  }
  if (!canvas) return null

  let ctx: ScratchColorContext | null = null
  try {
    ctx = canvas.getContext("2d", { willReadFrequently: true }) as ScratchColorContext | null
  } catch {
    return null
  }
  if (!ctx || typeof ctx.getImageData !== "function") return null

  // Confirm the 1x1 context actually rasterizes pixels so stubbed DOM
  // canvases (e.g. jsdom returning zeroed ImageData) fall back cleanly.
  try {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = SENTINEL
    ctx.fillRect(0, 0, 1, 1)
    const probe = ctx.getImageData(0, 0, 1, 1)?.data
    if (!probe || probe[0] !== 1 || probe[1] !== 2 || probe[2] !== 3 || probe[3] !== 255) {
      return null
    }
  } catch {
    return null
  }

  scratchColorCtx = ctx
  scratchOffscreenCtor = currentOffscreen
  return ctx
}

function parseColorSrgb(normalized: string): [number, number, number] | null {
  const m = normalized.match(
    /^color\(\s*srgb\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*\/\s*[^)]+)?\s*\)$/i,
  )
  if (!m) return null
  const clampByte = (value: string) => Math.max(0, Math.min(255, Math.round(Number(value) * 255)))
  return [clampByte(m[1]), clampByte(m[2]), clampByte(m[3])]
}

function rasterizeCanvasColor(normalized: string): [number, number, number] | null {
  const cached = rasterColorCache.get(normalized)
  if (cached) return [cached[0], cached[1], cached[2]]

  const scratch = getScratchColorContext()
  if (!scratch) return null

  try {
    scratch.clearRect(0, 0, 1, 1)
    scratch.fillStyle = normalized
    scratch.fillRect(0, 0, 1, 1)
    const data = scratch.getImageData(0, 0, 1, 1)?.data
    if (!data || data.length < 4) return null
    const rgb: readonly [number, number, number] = [data[0], data[1], data[2]]
    if (rasterColorCache.size >= MAX_RASTER_CACHE_SIZE) {
      const oldest = rasterColorCache.keys().next().value
      if (oldest !== undefined) rasterColorCache.delete(oldest)
    }
    rasterColorCache.set(normalized, rgb)
    return [rgb[0], rgb[1], rgb[2]]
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
  // Force a known sentinel before trying the user's color so we can detect
  // silent rejections. The browser ignores invalid CSS color assignments
  // without throwing — fillStyle is left at whatever was there before. If
  // that previous value happened to be a string, a naive round-trip check
  // would parse the prior color as if it were the user's input. Setting the
  // sentinel first means a rejected assignment leaves fillStyle === sentinel.
  try {
    ctx.fillStyle = SENTINEL
    ctx.fillStyle = color
  } catch {
    ctx.fillStyle = prev
    return [FALLBACK_RGB[0], FALLBACK_RGB[1], FALLBACK_RGB[2]]
  }
  const normalized = ctx.fillStyle
  ctx.fillStyle = prev
  // Guard against non-string fillStyle (CanvasGradient/CanvasPattern — can't
  // happen after our sentinel assignment, but defensive).
  if (typeof normalized !== "string") return [FALLBACK_RGB[0], FALLBACK_RGB[1], FALLBACK_RGB[2]]
  // Sentinel unchanged means the browser rejected the user's color. Only
  // treat this as rejection if the input wasn't literally the sentinel.
  if (normalized.toLowerCase() === SENTINEL && color.trim().toLowerCase() !== SENTINEL) {
    return [FALLBACK_RGB[0], FALLBACK_RGB[1], FALLBACK_RGB[2]]
  }

  if (normalized.startsWith("#")) {
    // Canvas returns #rrggbb (never the short form after round-trip)
    return [
      parseInt(normalized.slice(1, 3), 16),
      parseInt(normalized.slice(3, 5), 16),
      parseInt(normalized.slice(5, 7), 16),
    ]
  }
  const m = normalized.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (m) return [+m[1], +m[2], +m[3]]

  const srgb = parseColorSrgb(normalized)
  if (srgb) return srgb

  const rasterized = rasterizeCanvasColor(normalized)
  if (rasterized) return rasterized

  return [FALLBACK_RGB[0], FALLBACK_RGB[1], FALLBACK_RGB[2]]
}

/** Invalid numeric stops cannot be painted by either canvas or SVG. */
export function validGradientStops(stops: GradientStop[]): GradientStop[] {
  return stops.filter(stop => Number.isFinite(stop.offset) && (stop.opacity == null || Number.isFinite(stop.opacity)))
}
