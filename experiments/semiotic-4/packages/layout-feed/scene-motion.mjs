import { attachAnimation } from "@semiotic-experiment/host-core/animation.js"
import { surfaceMotion, validateMotion } from "./keyed-motion.mjs"

function copy(canvas) {
  const layer = canvas.ownerDocument.createElement("canvas")
  layer.width = canvas.width
  layer.height = canvas.height
  layer.getContext("2d").drawImage(canvas, 0, 0)
  return layer
}

// Keep a topology-changing drawing intact. Blend two premultiplied images
// at their native pixel ratio, so matching opaque areas stay opaque and a
// directed edge never leads to an invented intermediate destination.
function blend(canvas, before, t) {
  const ctx = canvas.getContext("2d")
  ctx.save()
  ctx.resetTransform()
  ctx.globalCompositeOperation = "destination-in"
  ctx.globalAlpha = t
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (before && canvas.width === before.width && canvas.height === before.height) {
    ctx.globalAlpha = 1 - t
    ctx.globalCompositeOperation = "lighter"
    ctx.drawImage(before, 0, 0)
  }
  ctx.restore()
}

// Use one Rust clock for a whole connected scene or linked lattice. Only
// the accepted drawing participates in interaction and accessibility.
export async function sceneMotion(container, spec, source, surfaces, repaint, number) {
  validateMotion(spec)
  const surface = surfaceMotion(spec)
  let previous, layers, serial = 0, from = 0, position = 0
  let start, end, value
  function captureLayers(before) {
    return surfaces().map((canvas, index) => ({
      canvas, before: before?.[index], after: repaint ? undefined : copy(canvas)
    }))
  }
  function paint(t) {
    value = start === undefined || end === undefined || t === 1 ? end : start * (1 - t) + end * t
    if (repaint) repaint(value)
    else if (layers) for (const { canvas, after } of layers) {
      const ctx = canvas.getContext("2d")
      ctx.save()
      ctx.resetTransform()
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(after, 0, 0)
      ctx.restore()
    }
    if (layers && t < 1) for (const { canvas, before } of layers) blend(canvas, before, t)
    if (t === 1) layers = undefined
  }
  const controller = attachAnimation(container, spec, { source,
    paint(frame) {
      if (!serial || controller.error) return
      surface.sample(frame, surfaces())
      const point = frame.marks[0]
      // A replay reopens the clock without another data commit.
      if (!layers && point?.opacity < 1) layers = captureLayers()
      position = point?.x ?? serial
      const t = serial === from ? 1 : (position - from) / (serial - from)
      paint(Math.max(0, Math.min(1, Math.min(t, point?.opacity ?? 1))))
    },
    onError() { if (serial) paint(1) }
  })
  try { await controller.ready } catch (error) { controller.dispose(); throw error }
  function capture() {
    if (controller.paused || (!number && spec.transition?.exit !== "none")) previous = surfaces().map(copy)
  }
  function commit(reset = false, look) {
    from = position
    start = reset ? undefined : value
    end = number?.()
    layers = previous || !number || start === undefined || end === undefined ? captureLayers(previous) : undefined
    previous = undefined
    const marks = [{ id: "scene", x: ++serial, y: 0 }]
    surface.bind(marks, look)
    controller.commit(marks, { reset })
    if (controller.paused) paint(reset || serial === 1 ? 1 : 0)
  }
  return {
    controller, capture, commit,
    dispose() { controller.dispose(); previous = layers = undefined }
  }
}
