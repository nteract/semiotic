/**
 * PNG rasterization through the optional `sharp` dependency.
 *
 * The caller races a conversion against its stage limit, and a conversion
 * that loses the race keeps running: image work runs on the process-wide
 * thread pool, which a stopped worker or a rejected promise does not reach.
 * The same limit is therefore given to the image library, so abandoned work
 * stops inside it and frees its thread.
 */

const DEFAULT_MAX_RASTER_PIXELS = 16_777_216
/** The image library takes whole seconds, from one second to one hour. */
const MAX_RASTER_TIMEOUT_SECONDS = 3_600

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value || "", 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** The stage limit in whole seconds, rounded up so a conversion within the limit is never cut short. */
export function rasterTimeoutSeconds(limitMs: number): number {
  if (!Number.isFinite(limitMs) || limitMs <= 0) return 1
  return Math.min(MAX_RASTER_TIMEOUT_SECONDS, Math.max(1, Math.ceil(limitMs / 1000)))
}

// Keep the type checker independent of the optional dependency as well.
type SharpFactory = (input: Buffer, options: { limitInputPixels: number }) => {
  timeout(options: { seconds: number }): { png(): { toBuffer(): Promise<Buffer> } }
}
type SharpModule = SharpFactory | { default: SharpFactory }

export type RasterOptions = {
  env?: Record<string, string | undefined>
  /** Loads the image library. The default import is indirect, which keeps the optional dependency out of the bundle. */
  load?: () => Promise<SharpModule>
}

const loadSharp = () => Function('return import("sharp")')() as Promise<SharpModule>

/** Rasterize SVG to PNG. Throws when `sharp` is absent, and when the work outlasts `limitMs`. */
export async function svgToPngBuffer(
  svg: string,
  limitMs: number,
  { env = process.env, load = loadSharp }: RasterOptions = {}
): Promise<Buffer> {
  const sharpMod = await load()
  const sharpFn = typeof sharpMod === "function" ? sharpMod : sharpMod.default
  return sharpFn(Buffer.from(svg), {
    limitInputPixels: positiveInteger(env.MCP_MAX_RASTER_PIXELS, DEFAULT_MAX_RASTER_PIXELS)
  })
    .timeout({ seconds: rasterTimeoutSeconds(limitMs) })
    .png()
    .toBuffer()
}
