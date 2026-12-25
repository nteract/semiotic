import type { AnimationMark, AnimationFrame, AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { paintAnimationOverlay } from "@semiotic-experiment/host-core/animation.js"
import type { ScatterScene } from "./types.js"
import { canvasLook, markClip, paintCanvas, tracePoint } from "@semiotic-experiment/host-core/core/scatter-canvas.js"

/** Cache stationary chrome. Hit testing and painting consume the same sample. */
export function animatedCanvas(canvas: HTMLCanvasElement, scene: ScatterScene, marks: AnimationMark[], spec: AnimationSpec, outlines: Map<string, [number, number][]>) {
  const doc = canvas.ownerDocument
  const { viewport, plotRect, legend } = scene.presentation
  const { selection, text } = canvasLook(scene.presentation.theme)
  const background = doc.createElement("canvas")
  paintCanvas(background, { ...scene, marks: [] }, doc.defaultView!.devicePixelRatio || 1)
  const ctx = canvas.getContext("2d")!
  const clip = markClip(scene.presentation)
  const fills = new Map(scene.rows.filter(row => row.fill).map(row => [row.id, row.fill!]))
  const groupColors = new Map(scene.rows.flatMap(row =>
    row.category !== undefined && row.fill ? [[row.category, row.fill] as const] : []))
  const byId = new Map(scene.marks.map(([id], i) => [id, marks[i]]))
  let samples = new Map<string, AnimationFrame["marks"][number]>()
  function position(id: number) {
    const target = byId.get(id)
    return target && (samples.get(target.id) ?? target)
  }
  function point(mark: Pick<AnimationMark, "id" | "x" | "y" | "width">, alpha: number, selected: boolean, reveal = 1) {
    if (alpha <= 0 || reveal <= 0 || !mark.width) return
    if (reveal < 1) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(mark.x - mark.width / 2, mark.y - mark.width / 2, mark.width * reveal, mark.width)
      ctx.clip()
    }
    ctx.globalAlpha = alpha
    tracePoint(ctx, mark.x, mark.y, mark.width / 2, outlines.get(mark.id))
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
      ctx.lineWidth = scene.presentation.sizes?.selectionWidth ?? selection.width
      ctx.strokeStyle = selection.color
      for (const [id, target] of byId) {
        ctx.fillStyle = fills.get(id) ?? legend.fill
        const sample = samples.get(target.id)
        point(sample ?? target, (sample?.opacity ?? 1) * frame.opacity * (legend.opacity ?? 1), id === scene.selected, sample?.reveal)
      }
      for (const mark of frame.marks) if (mark.exiting) {
        ctx.fillStyle = (mark.group === undefined ? undefined : groupColors.get(mark.group)) ?? legend.fill
        point(mark, mark.opacity * frame.opacity * (legend.opacity ?? 1), false, mark.reveal)
      }
      ctx.globalAlpha = frame.opacity
      paintAnimationOverlay(ctx, frame, spec, text)
      ctx.restore()
    },
    dispose() {
      paintCanvas(canvas, scene, doc.defaultView!.devicePixelRatio || 1)
    }
  }
}
