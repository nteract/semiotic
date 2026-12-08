import type { StaticScene } from "./types.js"

/** Place the bitmap over the native plot clip in the responsive chart frame. */
export function positionCanvas(canvas: HTMLCanvasElement,
  clip: { x: number, y: number, width: number, height: number }, scene: StaticScene) {
  const { plotRect, viewport: { width, height } } = scene
  Object.assign(canvas.style, {
    position: "absolute",
    left: (plotRect.x + clip.x) / width * 100 + "%", top: (plotRect.y + clip.y) / height * 100 + "%",
    width: clip.width / width * 100 + "%", height: clip.height / height * 100 + "%"
  })
}
