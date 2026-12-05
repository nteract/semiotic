import type { AnimationMark, AnimationFrame, AnimationSpec } from "./animation.js"
import { paintAnimationOverlay } from "./animation.js"
import type { ScatterScene } from "./types.js"
import { canvasLook, markClip, paintCanvas } from "./core/scatter-canvas.js"

const namespace = "http://www.w3.org/2000/svg"

/** Cache stationary chrome. Hit testing and painting consume the same sample. */
export function animatedCanvas(canvas: HTMLCanvasElement, scene: ScatterScene, marks: AnimationMark[], spec: AnimationSpec) {
  const doc = canvas.ownerDocument
  const { viewport, plotRect, legend } = scene.presentation
  const { selection } = canvasLook(scene.presentation.theme)
  const background = doc.createElement("canvas")
  paintCanvas(background, { ...scene, marks: [] }, doc.defaultView!.devicePixelRatio || 1)
  const ctx = canvas.getContext("2d")!
  const overlay = doc.createElementNS(namespace, "svg")
  overlay.setAttribute("aria-hidden", "true")
  overlay.setAttribute("viewBox", `0 0 ${viewport.width} ${viewport.height}`)
  overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none"
  const clipped = doc.createElementNS(namespace, "svg")
  const clip = markClip(scene.presentation)
  // The overlay keeps plot coordinates and shares the marks' clip.
  clipped.setAttribute("x", String(plotRect.x + clip.x))
  clipped.setAttribute("y", String(plotRect.y + clip.y))
  clipped.setAttribute("width", String(clip.width))
  clipped.setAttribute("height", String(clip.height))
  clipped.setAttribute("viewBox", `${clip.x} ${clip.y} ${clip.width} ${clip.height}`)
  clipped.setAttribute("overflow", "hidden")
  overlay.append(clipped)
  canvas.after(overlay)
  const fills = new Map(scene.rows.filter(row => row.fill).map(row => [row.id, row.fill!]))
  const groupColors = new Map(scene.rows.flatMap(row =>
    row.category !== undefined && row.fill ? [[row.category, row.fill] as const] : []))
  const byId = new Map(scene.marks.map(([id], i) => [id, marks[i]]))
  let samples = new Map<string, AnimationFrame["marks"][number]>()
  function position(id: number) {
    const target = byId.get(id)
    return target && (samples.get(target.id) ?? target)
  }
  function circle(mark: Pick<AnimationMark, "x" | "y" | "width">, alpha: number, selected: boolean, reveal = 1) {
    if (alpha <= 0 || reveal <= 0 || !mark.width) return
    if (reveal < 1) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(mark.x - mark.width / 2, mark.y - mark.width / 2, mark.width * reveal, mark.width)
      ctx.clip()
    }
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(mark.x, mark.y, mark.width / 2, 0, 2 * Math.PI)
    ctx.fill()
    if (selected) ctx.stroke()
    if (reveal < 1) ctx.restore()
  }
  return {
    position,
    paint(frame: AnimationFrame) {
      samples = new Map(frame.marks.map(mark => [mark.id, mark]))
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(background, 0, 0)
      ctx.save()
      ctx.scale(canvas.width / viewport.width, canvas.height / viewport.height)
      ctx.translate(plotRect.x, plotRect.y)
      ctx.beginPath()
      ctx.rect(clip.x, clip.y, clip.width, clip.height)
      ctx.clip()
      ctx.fillStyle = legend.fill
      ctx.lineWidth = selection.width
      ctx.strokeStyle = selection.color
      for (const [id, target] of byId) {
        ctx.fillStyle = fills.get(id) ?? legend.fill
        const sample = samples.get(target.id)
        circle(sample ?? target, (sample?.opacity ?? 1) * frame.opacity * (legend.opacity ?? 1), id === scene.selected, sample?.reveal)
      }
      for (const mark of frame.marks) if (mark.exiting) {
        ctx.fillStyle = (mark.group === undefined ? undefined : groupColors.get(mark.group)) ?? legend.fill
        circle(mark, mark.opacity * frame.opacity * (legend.opacity ?? 1), false, mark.reveal)
      }
      ctx.restore()
      clipped.style.opacity = String(frame.opacity)
      paintAnimationOverlay(clipped, frame, spec)
    },
    dispose() {
      overlay.remove()
      paintCanvas(canvas, scene, doc.defaultView!.devicePixelRatio || 1)
    }
  }
}
