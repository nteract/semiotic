import type { ResolvedTheme } from "./theme.js"

type Mark = readonly [id: number, x: number, y: number]
interface CanvasAxis { label: string, ticks: readonly { pixel: number, label: string }[] }
/** The part of a scatter scene a canvas paints. A live scene and a sealed snapshot variant both have it. */
export interface CanvasScene {
  marks: readonly Mark[]
  rows?: readonly { id: number, fill?: string, radius?: number | null, vertices?: Outline }[]
  presentation: {
    viewport: { width: number, height: number }
    plotRect: { x: number, y: number, width: number, height: number }
    /** How far the mark clip extends beyond `plotRect`. Absent in older sealed snapshots. */
    markBleed?: number
    size?: { label: string }
    axes: { x: CanvasAxis, y: CanvasAxis }
    title: string
    legend: { label: string, measure?: string, fill: string, radius: number, opacity?: number }
    selected: number | null
    theme?: ResolvedTheme
    /** What is drawn around the plot, present when the request left part of it out. */
    chrome?: { x: boolean, y: boolean, legend: boolean, title: boolean }
    /** The point radius and selection ring the plot was fitted to, present when they differ from the theme's or `chrome` is. */
    sizes?: { pointRadius: number, selectionWidth: number, crowded: string[] }
  }
}

/** The rectangle marks are clipped to, in plot coordinates: the plot grown
 * by the scene's bleed. A scene without one clips at the plot. */
export function markClip(presentation: { plotRect: { width: number, height: number }, markBleed?: number }) {
  const bleed = presentation.markBleed ?? 0
  const { width, height } = presentation.plotRect
  return { x: -bleed, y: -bleed, width: width + 2 * bleed, height: height + 2 * bleed }
}

interface Line { color: string, width: number }
export interface CanvasLook {
  background?: string
  axis?: Line
  tick?: Line
  tickFont: string
  tickText: string
  text: string
  titleFont: string
  labelFont: string
  legendFont: string
  legendText: string
  selection: Line
}

const plain: CanvasLook = {
  axis: { color: "#79909e", width: 1 },
  tick: { color: "#79909e", width: 1 },
  tickFont: "11px monospace",
  tickText: "#394957",
  text: "#162936",
  titleFont: "600 18px sans-serif",
  labelFont: "12px sans-serif",
  legendFont: "12px sans-serif",
  legendText: "#394957",
  selection: { color: "#121d28", width: 2 }
}

/**
 * What a canvas draws its chrome with: the scene's resolved theme, or the
 * look every scatterplot has without one. A canvas has no cascade, so it
 * paints the resolved colors whatever the theme's paint mode. The layout and
 * type sizes are the scatterplot's own, as they are in its SVG.
 */
export function canvasLook(theme?: ResolvedTheme): CanvasLook {
  if (!theme) return plain
  const { colors, typography: type, axis, selection } = theme
  const line = (stroke: { color: string, width: number, visible: boolean }) =>
    stroke.visible ? { color: stroke.color, width: stroke.width } : undefined
  return {
    background: colors.background === "transparent" ? undefined : colors.background,
    axis: line(axis.line),
    tick: line(axis.tick),
    tickFont: "11px " + type.tickFontFamily,
    tickText: colors.textSecondary,
    text: colors.text,
    titleFont: type.titleWeight + " 18px " + type.titleFontFamily,
    labelFont: "12px " + type.fontFamily,
    legendFont: "12px " + type.legendFontFamily,
    legendText: colors.textSecondary,
    selection: { color: selection.color, width: selection.strokeWidth }
  }
}

/** Bitmap limits shared by the browser painters. */
export const bitmapLimits = { dimension: 32767, pixels: 16 * 1024 * 1024 } as const

/** Paint canonical pixel geometry in CSS units. The backing bitmap uses device pixels. */
export function paintCanvas(canvas: HTMLCanvasElement, scene: CanvasScene, dpr: number) {
  const { viewport, plotRect: plot, axes, title, legend } = scene.presentation
  const inset = scene.presentation.size ? scene.presentation.markBleed ?? 0 : 0
  const look = canvasLook(scene.presentation.theme)
  const width = Math.ceil(viewport.width * dpr)
  const height = Math.ceil(viewport.height * dpr)
  if (width > bitmapLimits.dimension || height > bitmapLimits.dimension || width * height > bitmapLimits.pixels) {
    throw new RangeError("Canvas backing size exceeds the supported bitmap dimensions")
  }
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D rendering is unavailable")
  ctx.scale(width / viewport.width, height / viewport.height)
  if (look.background) {
    ctx.fillStyle = look.background
    ctx.fillRect(0, 0, viewport.width, viewport.height)
  }
  ctx.translate(plot.x, plot.y)
  const drawn = scene.presentation.chrome ?? { x: true, y: true, legend: true, title: true }
  if (look.axis && (drawn.x || drawn.y)) {
    ctx.strokeStyle = look.axis.color
    ctx.lineWidth = look.axis.width
    ctx.beginPath()
    if (drawn.y) {
      ctx.moveTo(0, 0)
      ctx.lineTo(0, plot.height)
    } else ctx.moveTo(0, plot.height)
    if (drawn.x) ctx.lineTo(plot.width, plot.height)
    ctx.stroke()
  }

  ctx.font = look.tickFont
  ctx.fillStyle = look.tickText
  ctx.beginPath()
  for (const tick of axes.x.ticks) {
    ctx.moveTo(tick.pixel, plot.height)
    ctx.lineTo(tick.pixel, plot.height + 5)
    ctx.textAlign = tick.pixel === 0 ? "left" : tick.pixel === plot.width ? "right" : "center"
    ctx.fillText(tick.label, tick.pixel, plot.height + 19 + inset)
  }
  ctx.textAlign = "right"
  for (const tick of axes.y.ticks) {
    ctx.moveTo(0, tick.pixel)
    ctx.lineTo(-5, tick.pixel)
    ctx.fillText(tick.label, -8 - inset, tick.pixel + 11 * 0.35)
  }
  if (look.tick) {
    ctx.strokeStyle = look.tick.color
    ctx.lineWidth = look.tick.width
    ctx.stroke()
  }

  paintMarks(ctx, scene, scene.marks)

  ctx.fillStyle = look.text
  ctx.textAlign = "left"
  ctx.font = look.titleFont
  if (drawn.title) ctx.fillText(title, 0, -42 - inset)
  ctx.font = look.labelFont
  if (drawn.y) ctx.fillText(axes.y.label, 0, -14 - inset)
  if (drawn.x) ctx.fillText(axes.x.label, 0, plot.height + 41 + inset)

  if (!drawn.legend) return
  ctx.fillStyle = legend.fill
  ctx.beginPath()
  ctx.arc(3, plot.height + 64 + inset, legend.radius, 0, 2 * Math.PI)
  ctx.fill()
  ctx.fillStyle = look.legendText
  ctx.font = look.legendFont
  const baseline = plot.height + 64 + inset + 12 * 0.35
  ctx.fillText(legend.label, 15, baseline)
  if (legend.measure) ctx.fillText(legend.measure, 15, baseline + 18)
}

type Outline = readonly [number, number][]

export function tracePoint(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, vertices?: Outline) {
  ctx.beginPath()
  if (!vertices) return ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.lineJoin = "round"
  for (const [a, b] of vertices) ctx.lineTo(x + radius * a, y + radius * b)
  ctx.closePath()
}

/** Narrow phase for workers and in-flight animation samples. */
export function containsPoint(x: number, y: number, radius: number, halo: number, vertices?: Outline) {
  if (!vertices) return x * x + y * y <= (radius + halo) ** 2
  if (Math.max(Math.abs(x), Math.abs(y)) > radius + halo) return false
  let [ax, ay] = vertices[vertices.length - 1].map(v => v * radius)
  let inside = false
  for (const [a, b] of vertices) {
    const bx = a * radius, by = b * radius, dx = bx - ax, dy = by - ay
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= halo + 1e-9) return true
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * dx / dy) inside = !inside
    ax = bx
    ay = by
  }
  return inside
}

/** Paint a new suffix over unchanged plot pixels at the existing transform. */
export function paintMarks(ctx: CanvasRenderingContext2D, scene: CanvasScene, marks: readonly Mark[], rows = scene.rows) {
  const { legend, selected } = scene.presentation
  const clip = markClip(scene.presentation)
  ctx.save()
  ctx.beginPath()
  ctx.rect(clip.x, clip.y, clip.width, clip.height)
  ctx.clip()
  const { selection } = canvasLook(scene.presentation.theme)
  ctx.fillStyle = legend.fill
  // A small plot draws a thinner ring than the theme's.
  ctx.lineWidth = scene.presentation.sizes?.selectionWidth ?? selection.width
  ctx.strokeStyle = selection.color
  const styles = rows && new Map(rows.filter(row => row.fill || row.vertices || row.radius != null).map(row => [row.id, row]))
  for (const [id, x, y] of marks) {
    const style = styles?.get(id)
    ctx.fillStyle = style?.fill ?? legend.fill
    ctx.globalAlpha = legend.opacity ?? 1
    tracePoint(ctx, x, y, style?.radius ?? legend.radius, style?.vertices)
    ctx.fill()
    if (selected === id) { ctx.globalAlpha = 1; ctx.stroke() }
  }
  ctx.restore()
}
