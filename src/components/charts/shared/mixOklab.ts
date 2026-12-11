/**
 * Mix two colors in OKLab, the perceptual space CSS `color-mix(in oklab, …)`
 * uses. A mix in OKLab keeps its lightness even and stays clear of the muddy
 * midpoints an RGB mix gives, which suits hover and pressed colors.
 */
import { parseColorEvidence } from "../../ai/colorEvidence"

type Triple = [number, number, number]

const toLinear = (channel: number): number => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

const fromLinear = (value: number): number => {
  const c = value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055
  return Math.min(255, Math.max(0, Math.round(c * 255)))
}

function rgbToOklab(r: number, g: number, b: number): Triple {
  const lr = toLinear(r)
  const lg = toLinear(g)
  const lb = toLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

function oklabToRgb(L: number, a: number, b: number): Triple {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3)
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3)
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3)
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  ]
}

const hex = (channel: number): string => channel.toString(16).padStart(2, "0")

/**
 * The color `amount` of the way from `from` to `to`, mixed in OKLab.
 * `amount` is clamped to 0–1. Alpha is mixed premultiplied, as CSS does.
 *
 * Hex, `rgb()` and `hsl()` colors, with or without alpha, are mixed here and
 * returned as `#rrggbb`, or `rgba()` when translucent. Anything else — a
 * named color, a CSS variable — is returned as a `color-mix(in oklab, …)`
 * expression for the browser to resolve, which works wherever CSS colors do
 * but not in a canvas fill.
 */
export function mixOklab(from: string, to: string, amount: number): string {
  const t = Number.isFinite(amount) ? Math.min(1, Math.max(0, amount)) : 0
  const start = parseColorEvidence(from)
  const end = parseColorEvidence(to)
  if (!start || !end) {
    const share = Math.round(t * 1000) / 10
    return `color-mix(in oklab, ${from} ${100 - share}%, ${to} ${share}%)`
  }
  const a = rgbToOklab(start.r, start.g, start.b)
  const b = rgbToOklab(end.r, end.g, end.b)
  const startWeight = start.a * (1 - t)
  const endWeight = end.a * t
  const alpha = startWeight + endWeight
  // Two fully transparent colors have no color to mix.
  if (alpha <= 0) return "rgba(0, 0, 0, 0)"
  const [red, green, blue] = oklabToRgb(
    (a[0] * startWeight + b[0] * endWeight) / alpha,
    (a[1] * startWeight + b[1] * endWeight) / alpha,
    (a[2] * startWeight + b[2] * endWeight) / alpha
  )
  return alpha >= 0.9995
    ? `#${hex(red)}${hex(green)}${hex(blue)}`
    : `rgba(${red}, ${green}, ${blue}, ${Math.round(alpha * 1000) / 1000})`
}
