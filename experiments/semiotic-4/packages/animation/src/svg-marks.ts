import { paintAnimationOverlay, type AnimationFrame, type AnimationMark, type AnimationSpec } from "./animation.js"

const namespace = "http://www.w3.org/2000/svg"
type Geometry = Pick<AnimationMark, "x" | "y" | "width" | "height">
type MarkPaint = AnimationFrame["marks"][number]
export type LineCurve = "linear" | "step" | "stepBefore" | "stepAfter"
export type AnimatedSegment = { ids: string[], path: SVGPathElement, curve?: LineCurve }

/** The change in y happens at this x between two consecutive projected readings. */
export function stepX(curve: Exclude<LineCurve, "linear">, from: number, to: number) {
  return curve === "stepBefore" ? from : curve === "stepAfter" ? to : (from + to) / 2
}

/** Paint sampled geometry onto the native SVG. Keep one interactive element per committed ID. */
export function animatedSvg(layer: SVGElement, targets: AnimationMark[], spec: AnimationSpec, segments: AnimatedSegment[] = []) {
  const entries = new Map(targets.map(target => [target.id, target]))
  const elements = new Map(Array.from(layer.querySelectorAll<SVGGraphicsElement>("[data-source-id]"), node => [node.getAttribute("data-source-id")!, node]))
  const ghosts = new Map<string, SVGGraphicsElement>()
  const overlay = layer.ownerDocument.createElementNS(namespace, "g")
  overlay.setAttribute("aria-hidden", "true")
  overlay.style.pointerEvents = "none"
  layer.append(overlay)
  let previous = new Map<string, MarkPaint>()
  const originalPaths = segments.map(segment => segment.path.getAttribute("d")!)

  function geometry(node: SVGGraphicsElement, position: Geometry, opacity: number, reveal = 1) {
    if (node.localName === "circle") {
      node.setAttribute("cx", String(position.x))
      node.setAttribute("cy", String(position.y))
      node.setAttribute("r", String((position.width ?? 0) / 2))
    } else {
      node.setAttribute("x", String(position.x))
      node.setAttribute("y", String(position.y))
      node.setAttribute("width", String(position.width ?? 0))
      node.setAttribute("height", String(position.height ?? 0))
    }
    if (opacity === 1) node.removeAttribute("opacity")
    else node.setAttribute("opacity", String(opacity))
    node.style.clipPath = reveal < 1 ? `inset(0 ${(1 - reveal) * 100}% 0 0) fill-box` : ""
    node.style.pointerEvents = opacity <= 0 || reveal <= 0 ? "none" : ""
  }
  function restore(id: string) {
    const target = entries.get(id)
    const node = elements.get(id)
    if (target && node) geometry(node, target, 1)
    ghosts.get(id)?.remove()
    ghosts.delete(id)
  }
  function restorePath(segment: AnimatedSegment, index: number) {
    segment.path.setAttribute("d", originalPaths[index])
    segment.path.removeAttribute("pathLength")
    segment.path.style.strokeDasharray = ""
    segment.path.style.strokeDashoffset = ""
    segment.path.style.opacity = ""
  }
  return {
    setTarget(mark: AnimationMark, element: SVGGraphicsElement) {
      entries.set(mark.id, mark)
      elements.set(mark.id, element)
      ghosts.get(mark.id)?.remove()
      ghosts.delete(mark.id)
    },
    removeTarget(id: string) {
      entries.delete(id)
      elements.delete(id)
    },
    paint(frame: AnimationFrame) {
      const current = new Map(frame.marks.map(mark => [mark.id, mark]))
      for (const id of previous.keys()) if (!current.has(id)) restore(id)
      for (const mark of frame.marks) {
        const node = elements.get(mark.id)
        if (node) geometry(node, mark, mark.opacity, mark.reveal)
        else if (mark.exiting) {
          let ghost = ghosts.get(mark.id)
          if (!ghost) {
            ghost = layer.ownerDocument.createElementNS(namespace, mark.kind === "rect" ? "rect" : "circle")
            ghost.setAttribute("aria-hidden", "true")
            ghost.setAttribute("data-animation-exit", "")
            layer.insertBefore(ghost, overlay)
            ghosts.set(mark.id, ghost)
          }
          geometry(ghost, mark, mark.opacity, mark.reveal)
          ghost.style.pointerEvents = "none"
        }
      }
      // Paths inherit the native segment topology, including breaks for missing data.
      for (const [i, segment] of segments.entries()) {
        if (!segment.ids.some(id => current.has(id))) {
          if (segment.ids.some(id => previous.has(id))) restorePath(segment, i)
          continue
        }
        let previousX: number | undefined
        let totalReveal = 0
        let maxOpacity = 0
        const d: string[] = []
        for (const id of segment.ids) {
          const sample = current.get(id)
          const point = sample ?? entries.get(id)!
          totalReveal += sample?.reveal ?? 1
          maxOpacity = Math.max(maxOpacity, sample?.opacity ?? 1)
          if (sample?.opacity === 0) { previousX = undefined; continue }
          if (previousX === undefined) d.push("M" + point.x + " " + point.y)
          else if (segment.curve && segment.curve !== "linear") {
            const x = stepX(segment.curve, previousX, point.x)
            if (x !== previousX) d.push("H" + x)
            d.push("V" + point.y)
            if (x !== point.x) d.push("H" + point.x)
          } else d.push("L" + point.x + " " + point.y)
          previousX = point.x
        }
        segment.path.setAttribute("d", d.join(""))
        const reveal = totalReveal / segment.ids.length
        if (reveal < 1) {
          segment.path.setAttribute("pathLength", "1")
          segment.path.style.strokeDasharray = "1"
          segment.path.style.strokeDashoffset = String(1 - reveal)
        } else {
          segment.path.removeAttribute("pathLength")
          segment.path.style.strokeDasharray = ""
          segment.path.style.strokeDashoffset = ""
        }
        segment.path.style.opacity = maxOpacity < 1 ? String(maxOpacity) : ""
      }
      layer.style.opacity = frame.opacity === 1 ? "" : String(frame.opacity)
      paintAnimationOverlay(overlay, frame, spec)
      previous = current
    },
    dispose() {
      for (const id of previous.keys()) restore(id)
      segments.forEach(restorePath)
      layer.style.opacity = ""
      overlay.remove()
    }
  }
}

/** Accessible updates are keyed to status changes, not animation frames. */
export function animationStatus(frame: AnimationFrame, spec: AnimationSpec) {
  const changes = frame.changes
  const messages = []
  if (frame.status !== "fresh") messages.push("Source " + frame.status)
  if (typeof spec === "object" && spec.changes && changes && (changes.added || changes.updated || changes.removed)) {
    messages.push(changes.added + " added, " + changes.updated + " updated, " + changes.removed + " removed")
  }
  if (typeof spec === "object" && (spec.dataState || (typeof spec.highlight === "object" && spec.highlight.when === "attention"))) {
    let warning = 0, critical = 0, pending = 0, projected = 0
    for (const mark of frame.marks) {
      if (mark.exiting) continue
      if (mark.dataState === "pending") pending++
      if (mark.dataState === "projected") projected++
      if (mark.attention === "warning") warning++
      if (mark.attention === "critical") critical++
    }
    if (pending || projected) messages.push(pending + " pending, " + projected + " projected")
    if (warning || critical) messages.push(warning + " warning, " + critical + " critical")
  }
  return messages.join(". ")
}
