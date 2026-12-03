import type { ScatterScene } from "./types.js"

type CanvasScene = Pick<ScatterScene, "marks"> & Partial<Pick<ScatterScene, "rows">> & {
  presentation: Pick<ScatterScene["presentation"], "viewport" | "plotRect" | "axes" | "title" | "legend" | "selected">
}

/** Paint canonical pixel geometry in CSS units. The backing bitmap uses device pixels. */
export function paintCanvas(canvas: HTMLCanvasElement, scene: CanvasScene, dpr: number) {
  const { viewport, plotRect: plot, axes, title, legend } = scene.presentation
  const width = Math.ceil(viewport.width * dpr)
  const height = Math.ceil(viewport.height * dpr)
  if (width > 32767 || height > 32767 || width * height > 16 * 1024 * 1024) {
    throw new RangeError("Canvas backing size exceeds the supported bitmap dimensions")
  }
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D rendering is unavailable")
  ctx.scale(width / viewport.width, height / viewport.height)
  ctx.translate(plot.x, plot.y)
  ctx.strokeStyle = "#79909e"
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, plot.height)
  ctx.lineTo(plot.width, plot.height)
  ctx.stroke()

  ctx.font = "11px monospace"
  ctx.fillStyle = "#394957"
  ctx.beginPath()
  for (const tick of axes.x.ticks) {
    ctx.moveTo(tick.pixel, plot.height)
    ctx.lineTo(tick.pixel, plot.height + 5)
    ctx.textAlign = tick.pixel === 0 ? "left" : tick.pixel === plot.width ? "right" : "center"
    ctx.fillText(tick.label, tick.pixel, plot.height + 19)
  }
  ctx.textAlign = "right"
  for (const tick of axes.y.ticks) {
    ctx.moveTo(0, tick.pixel)
    ctx.lineTo(-5, tick.pixel)
    ctx.fillText(tick.label, -8, tick.pixel + 11 * 0.35)
  }
  ctx.stroke()

  paintMarks(ctx, scene, scene.marks)

  ctx.fillStyle = "#162936"
  ctx.textAlign = "left"
  ctx.font = "600 18px sans-serif"
  ctx.fillText(title, 0, -42)
  ctx.font = "12px sans-serif"
  ctx.fillText(axes.y.label, 0, -14)
  ctx.fillText(axes.x.label, 0, plot.height + 41)

  ctx.fillStyle = legend.fill
  ctx.beginPath()
  ctx.arc(3, plot.height + 64, legend.radius, 0, 2 * Math.PI)
  ctx.fill()
  ctx.fillStyle = "#394957"
  ctx.fillText(legend.label, 15, plot.height + 64 + 12 * 0.35)
}

/** Paint a new suffix over unchanged plot pixels at the existing transform. */
export function paintMarks(ctx: CanvasRenderingContext2D, scene: CanvasScene, marks: ScatterScene["marks"], rows = scene.rows) {
  const { plotRect: plot, legend, selected } = scene.presentation
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, plot.width, plot.height)
  ctx.clip()
  ctx.fillStyle = legend.fill
  ctx.lineWidth = 2
  ctx.strokeStyle = "#121d28"
  const fills = rows && new Map(rows.filter(row => row.fill).map(row => [row.id, row.fill!]))
  for (const [id, x, y] of marks) {
    ctx.fillStyle = fills?.get(id) ?? legend.fill
    ctx.globalAlpha = legend.opacity ?? 1
    ctx.beginPath()
    ctx.arc(x, y, legend.radius, 0, 2 * Math.PI)
    ctx.fill()
    if (selected === id) { ctx.globalAlpha = 1; ctx.stroke() }
  }
  ctx.restore()
}
