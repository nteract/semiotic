import { parseHexColor } from "../charts/shared/parseHexColor"

/** CSS colors shared by hierarchy contrast and projected face shading. */
export function parseRgbColor(value: string) {
  const s = value.trim()
  if (s.startsWith("#")) return parseHexColor(s)
  const parts = /^rgba?\(([^()]+)\)$/i.exec(s)?.[1].trim().split(/[\s,/]+/)
  if (!parts || parts.length < 3 || parts.length > 4) return null
  const [r, g, b, a = 1] = parts.map((part, i) =>
    part.endsWith("%") ? (Number(part.slice(0, -1)) * (i === 3 ? 1 : 255)) / 100 : Number(part)
  )
  return Number.isFinite(r + g + b + a) ? { r, g, b, a } : null
}

/**
 * Mix a CSS color toward black (amount < 0) or white (amount > 0). Hex and
 * rgb()/rgba() are computed exactly; other colors (named, `var(...)`) fall
 * back to CSS `color-mix`. Canvas callers normalize colors first.
 */
export function shadeColor(color: string, amount: number): string {
  if (!amount) return color
  const t = Math.min(1, Math.abs(amount))
  const rgb = parseRgbColor(color)
  if (!rgb) return `color-mix(in srgb, ${color.trim()} ${Math.round((1 - t) * 100)}%, ${amount < 0 ? "black" : "white"})`
  const to = amount < 0 ? 0 : 255
  const channel = (v: number) => Math.round(v + (to - v) * t)
  const channels = `${channel(rgb.r)},${channel(rgb.g)},${channel(rgb.b)}`
  return rgb.a < 1 ? `rgba(${channels},${rgb.a})` : `rgb(${channels})`
}
