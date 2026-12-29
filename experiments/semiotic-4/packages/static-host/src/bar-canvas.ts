import { rectCanvas } from "@semiotic-experiment/host-core/core/rect-canvas.js"
import { paintAnimationOverlay, type AnimationFrame, type AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { canvasLook } from "@semiotic-experiment/host-core/core/scatter-canvas.js"
import { positionCanvas } from "./canvas-viewport.js"
import type { StaticScene } from "./types.js"
import { canvasInk as ink } from "@semiotic-experiment/host-core/core/theme.js"

function texture(layer: Element) {
  const background = layer.querySelector("rect")
  const paths = Array.from(layer.querySelectorAll("path"), path => ({
    path, shape: new layer.ownerDocument.defaultView!.Path2D(path.getAttribute("d") ?? "")
  }))
  const w = Number(layer.getAttribute("width")),
    h = Number(layer.getAttribute("height"))
  return (
    ctx: CanvasRenderingContext2D,
    box: { x: number; y: number; width: number; height: number }
  ) => {
    if (!w || !h) return
    ctx.translate(box.x, box.y)
    ctx.scale(box.width / w, box.height / h)
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.clip()
    const alpha = ctx.globalAlpha
    if (background) {
      ctx.fillStyle = ink(background.getAttribute("fill"), "#267582")
      ctx.globalAlpha = alpha * Number(background.getAttribute("fill-opacity") ?? 1)
      ctx.fillRect(0, 0, w, h)
    }
    for (const { path, shape } of paths) {
      if (path.getAttribute("stroke") === "none") {
        ctx.fillStyle = ink(path.getAttribute("fill"), "#267582")
        ctx.globalAlpha = alpha * Number(path.getAttribute("fill-opacity") ?? 1)
        ctx.fill(shape)
      } else {
        ctx.strokeStyle = ink(path.getAttribute("stroke"), "#267582")
        ctx.lineWidth = Number(path.getAttribute("stroke-width") ?? 1)
        ctx.lineCap = path.getAttribute("stroke-linecap") === "round" ? "round" : "butt"
        ctx.setLineDash(
          (path.getAttribute("stroke-dasharray") ?? "").split(/[ ,]+/).filter(Boolean).map(Number)
        )
        ctx.globalAlpha = alpha * Number(path.getAttribute("stroke-opacity") ?? 1)
        ctx.stroke(shape)
      }
    }
  }
}

export function barCanvas(doc: Document) {
  const painter = rectCanvas(doc)
  if (!painter) return
  let text = canvasLook().text
  return {
    canvas: painter.canvas,
    select: painter.select,
    hit: painter.hit,
    box: painter.box,
    hasTexture: painter.hasTexture,
    resize: painter.resize,
    load(svg: SVGSVGElement, scene: StaticScene) {
      const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
      const [x, y, width, height] = layer.getAttribute("viewBox")!.split(/\s+/).map(Number)
      const clip = { x, y, width, height }
      painter.setBounds(clip)
      positionCanvas(painter.canvas, clip, scene)
      text = canvasLook(scene.theme).text
      painter.setTheme(scene.theme)
      const series = ink(layer.getAttribute("fill"), "#267582")
      painter.setMarks(
        Array.from(layer.querySelectorAll("rect[data-source-id]"), (node) => {
          const number = (key: string, fallback = 0) => Number(node.getAttribute(key) ?? fallback)
          const next = node.nextElementSibling
          const opacity = number("opacity", 1)
          return {
            id: node.getAttribute("data-source-id")!,
            x: number("x"),
            y: number("y"),
            width: number("width"),
            height: number("height"),
            radius: number("rx"),
            fill: ink(node.getAttribute("fill"), series),
            paint: {
              state: node.getAttribute("data-state") ?? undefined,
              stroke: ink(node.getAttribute("stroke"), "none"),
              strokeWidth: number("stroke-width", 1),
              strokeOpacity: opacity * number("stroke-opacity", 1),
              fillOpacity: opacity * number("fill-opacity", 1),
              dash: node.getAttribute("stroke-dasharray") ?? undefined
            },
            texture: next?.getAttribute("data-layer") === "texture" ? texture(next) : undefined
          }
        })
      )
      layer.replaceChildren()
    },
    sample(frame: AnimationFrame, spec?: AnimationSpec) {
      const texture = typeof spec === "object" && spec.texture
      const amount = typeof texture === "object" ? texture.amount ?? .25 : .25
      const pulse = frame.texture == null ? 1 : 1 - amount + frame.texture
      painter.sample(frame, (ctx) => paintAnimationOverlay(ctx, frame, spec, text), pulse)
    },
    resetMotion() {
      painter.sample()
    }
  }
}
