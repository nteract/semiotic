import { paintAnimationOverlay, type AnimationFrame, type AnimationSpec } from "./animation.js"
import { bitmapLimits, canvasLook } from "./core/scatter-canvas.js"
import { canvasInk as ink } from "./core/theme.js"
import { positionCanvas } from "./canvas-viewport.js"
import type { StaticScene } from "./types.js"
import { stepX } from "./svg-marks.js"

type Point = StaticScene["segments"][number][number]
type Sample = AnimationFrame["marks"][number]

function style(node: Element, series: string) {
  const number = (key: string, otherwise: number) => Number(node.getAttribute(key) ?? otherwise)
  return {
    fill: ink(node.getAttribute("fill"), series), stroke: ink(node.getAttribute("stroke"), "none"),
    radius: number("r", 3), width: number("stroke-width", 1), opacity: number("opacity", 1),
    fillOpacity: number("fill-opacity", 1), strokeOpacity: number("stroke-opacity", 1),
    dash: (node.getAttribute("stroke-dasharray") ?? "").split(/[ ,]+/).filter(Boolean).map(Number)
  }
}

export function lineCanvas(doc: Document) {
  const canvas = doc.createElement("canvas")
  const context = canvas.getContext("2d")
  if (!context) return undefined
  const ctx = context
  canvas.style.cssText = "display:block;width:100%;height:100%"
  canvas.setAttribute("aria-hidden", "true")
  let clip = { x: 0, y: 0, width: 1, height: 1 }
  let points = new Map<string, Point & { paint: ReturnType<typeof style> }>()
  let order: Point[] = []
  let curve: StaticScene["curve"]
  let runs: { points: Point[], paint: ReturnType<typeof style> }[] = []
  let samples = new Map<string, Sample>()
  let frame: AnimationFrame | undefined
  let spec: AnimationSpec | undefined
  let selected: string | null = null
  let look = canvasLook()
  let series = "#267582"

  function position(id: string) {
    const point = points.get(id)
    if (!point) return
    const sample = samples.get(id)
    const radius = sample ? sample.width / 2 : point.paint.radius
    if ((sample?.reveal ?? 1) <= 0 || (sample?.opacity ?? 1) * (frame?.opacity ?? 1) <= 0 || radius <= 0) return
    const { paint } = point
    const outline = paint.stroke !== "none" && paint.strokeOpacity * paint.opacity > 0 ? paint.width / 2 : 0
    return { x: sample?.x ?? point.x, y: sample?.y ?? point.y, radius, outerRadius: radius + outline, reveal: sample?.reveal ?? 1 }
  }

  function paint() {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const sx = canvas.width / clip.width, sy = canvas.height / clip.height
    ctx.setTransform(sx, 0, 0, sy, -clip.x * sx, -clip.y * sy)
    const opacity = frame?.opacity ?? 1
    for (const run of runs) {
      const { paint } = run
      if (paint.stroke === "none" || !paint.width) continue
      ctx.beginPath()
      let reveal = 0, length = 0, alpha = 0
      let previous: Point | Sample | undefined
      for (const p of run.points) {
        const sample = samples.get(p.id)
        reveal += sample?.reveal ?? 1
        alpha = Math.max(alpha, sample?.opacity ?? 1)
        if (sample?.opacity === 0) { previous = undefined; continue }
        const point = sample ?? p
        if (!previous) ctx.moveTo(point.x, point.y)
        else if (curve && curve !== "linear") {
          const x = stepX(curve, previous.x, point.x)
          if (x !== previous.x) ctx.lineTo(x, previous.y)
          ctx.lineTo(x, point.y)
          if (x !== point.x) ctx.lineTo(point.x, point.y)
          length += Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y)
        } else {
          ctx.lineTo(point.x, point.y)
          length += Math.hypot(point.x - previous.x, point.y - previous.y)
        }
        previous = point
      }
      const fraction = reveal / run.points.length
      ctx.setLineDash(fraction < 1 ? [length * fraction, length] : paint.dash)
      ctx.lineWidth = paint.width
      ctx.strokeStyle = paint.stroke
      ctx.globalAlpha = paint.opacity * paint.strokeOpacity * alpha * opacity
      ctx.stroke()
    }
    for (const point of points.values()) {
      const p = position(point.id)
      if (!p) continue
      const { paint } = point
      const alpha = (samples.get(point.id)?.opacity ?? 1) * paint.opacity * opacity
      if (p.reveal < 1) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(p.x - p.outerRadius, p.y - p.outerRadius, p.outerRadius * 2 * p.reveal, p.outerRadius * 2)
        ctx.clip()
      }
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2)
      if (paint.fill !== "none") {
        ctx.globalAlpha = alpha * paint.fillOpacity
        ctx.fillStyle = paint.fill
        ctx.fill()
      }
      if (paint.stroke !== "none" && paint.width > 0) {
        ctx.globalAlpha = alpha * paint.strokeOpacity
        ctx.strokeStyle = paint.stroke
        ctx.lineWidth = paint.width
        ctx.setLineDash(paint.dash)
        ctx.stroke()
      }
      if (p.reveal < 1) ctx.restore()
    }
    ctx.setLineDash([])
    if (frame) {
      ctx.fillStyle = series
      for (const p of frame.marks) if (p.exiting && p.width > 0 && p.reveal > 0) {
        ctx.globalAlpha = p.opacity * opacity
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.width / 2, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = opacity
      paintAnimationOverlay(ctx, frame, spec, look.text)
    }
    const active = selected === null ? undefined : position(selected)
    if (active) {
      ctx.globalAlpha = 1
      ctx.strokeStyle = look.selection.color
      ctx.lineWidth = Math.max(1, look.selection.width)
      ctx.beginPath()
      ctx.arc(active.x, active.y, active.outerRadius + 1, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  function resize() {
    const rect = canvas.getBoundingClientRect()
    const dpr = doc.defaultView!.devicePixelRatio || 1
    const wantedWidth = Math.max(1, Math.round(rect.width * dpr))
    const wantedHeight = Math.max(1, Math.round(rect.height * dpr))
    // A zoomed or high-density chart keeps its logical coordinates at a bounded resolution.
    const scale = Math.min(1, bitmapLimits.dimension / Math.max(wantedWidth, wantedHeight),
      Math.sqrt(bitmapLimits.pixels / (wantedWidth * wantedHeight)))
    const width = Math.max(1, Math.floor(wantedWidth * scale))
    const height = Math.max(1, Math.floor(wantedHeight * scale))
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    paint()
  }

  return {
    canvas,
    load(svg: SVGSVGElement, scene: StaticScene) {
      const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
      const [x, y, width, height] = layer.getAttribute("viewBox")!.split(/\s+/).map(Number)
      clip = { x, y, width, height }
      positionCanvas(canvas, clip, scene)
      look = canvasLook(scene.theme)
      curve = scene.curve
      series = ink(layer.getAttribute("fill"), "#267582")
      const segments = scene.lineRuns ?? scene.segments.flatMap((s, i) => s.length > 1 ? [[i, 0, s.length - 1]] : [])
      const paths = layer.querySelectorAll('[data-layer="line"]')
      runs = segments.map(([i, a, b], k) => ({ points: scene.segments[i].slice(a, b + 1), paint: style(paths[k], series) }))
      order = scene.segments.flat()
      const circles = layer.querySelectorAll("circle[data-source-id]")
      points = new Map(order.map((p,i) => [p.id, { ...p, paint: style(circles[i], series) }]))
      layer.replaceChildren()
      samples.clear()
      frame = undefined
    },
    radius(id: string) { return points.get(id)?.paint.radius ?? 0 },
    hit(clientX: number, clientY: number) {
      const rect = canvas.getBoundingClientRect()
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom || !rect.width || !rect.height) return null
      const x = clip.x + (clientX - rect.left) / rect.width * clip.width
      const y = clip.y + (clientY - rect.top) / rect.height * clip.height
      for (let i = order.length - 1; i >= 0; i--) {
        const id = order[i].id
        const p = position(id)
        if (p && (p.reveal === 1 || x <= p.x - p.outerRadius + 2 * p.outerRadius * p.reveal) &&
            Math.hypot(p.x - x, p.y - y) <= p.outerRadius + 3 * clip.width / rect.width) return id
      }
      return null
    },
    box(id: string) {
      const p = position(id)
      if (!p || p.x + p.outerRadius < clip.x || p.x - p.outerRadius > clip.x + clip.width ||
          p.y + p.outerRadius < clip.y || p.y - p.outerRadius > clip.y + clip.height) return
      const rect = canvas.getBoundingClientRect()
      const sx = rect.width / clip.width, sy = rect.height / clip.height
      return { left: rect.left + (p.x - p.outerRadius - clip.x) * sx, top: rect.top + (p.y - p.outerRadius - clip.y) * sy,
        width: 2 * p.outerRadius * sx, bottom: rect.top + (p.y + p.outerRadius - clip.y) * sy }
    },
    select(id: string | null) { if (id !== selected) { selected = id; paint() } },
    sample(next: AnimationFrame, config?: AnimationSpec) {
      frame = next
      spec = config
      samples = new Map(next.marks.map(p => [p.id, p]))
      paint()
    },
    resetMotion() {
      samples.clear()
      frame = undefined
      paint()
    },
    resize
  }
}
