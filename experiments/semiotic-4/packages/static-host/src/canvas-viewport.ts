import type { StaticScene } from "./types.js"

/** Keep the native paint order on either side of the HTML bitmap. */
export function splitForeground(svg: SVGSVGElement) {
  const marks = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
  const frame = svg.cloneNode(false) as SVGSVGElement
  frame.removeAttribute("aria-label")
  frame.removeAttribute("aria-description")
  frame.setAttribute("role", "presentation")
  frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none"
  const group = marks.parentNode!.cloneNode(false)
  const notes = marks.cloneNode(false) as SVGSVGElement
  notes.removeAttribute("data-layer")
  notes.setAttribute("data-static-annotations", "")
  group.appendChild(notes)
  while (marks.nextElementSibling) group.appendChild(marks.nextElementSibling)
  frame.appendChild(group)
  return { frame, notes }
}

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
