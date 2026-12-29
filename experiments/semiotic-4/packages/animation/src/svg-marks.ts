import { paintAnimationOverlay, type AnimationFrame, type AnimationMark, type AnimationSpec } from "./animation.js"

const namespace = "http://www.w3.org/2000/svg"
type Geometry = Pick<AnimationMark, "id" | "x" | "y" | "width" | "height" | "fillRgb">
type MarkPaint = AnimationFrame["marks"][number]
export type LineCurve = "linear" | "step" | "stepBefore" | "stepAfter" | "basis" | "monotoneX" | "monotoneY" | "cardinal" | "catmullRom"
export type LinePoint = {
  id: string; x: number; y: number
  /** Incoming control, knot, outgoing control in plot coordinates. */
  spline?: [number, number, number, number, number, number]
}
type Segment = { points: LinePoint[], first: boolean, last: boolean, curve?: LineCurve, baseline?: number }
type AnimatedSegment = Segment & { path: SVGPathElement }

/** A filled segment sits behind all strokes. Paint changes split strokes only. */
export function linePaths(layer: Element, scene: {
  segments: LinePoint[][], lineRuns?: [number, number, number][], areaSegments?: number[],
  baseline: number | null, curve?: LineCurve
}): AnimatedSegment[] {
  const areas = layer.querySelectorAll<SVGPathElement>('[data-layer="area"]')
  const paths = layer.querySelectorAll<SVGPathElement>('[data-layer="line"]')
  const output: AnimatedSegment[] = (scene.areaSegments ?? []).map((index, i) => ({
    points: scene.segments[index], first: true, last: true, path: areas[i], baseline: scene.baseline!, curve: scene.curve
  }))
  const runs = scene.lineRuns ?? scene.segments.flatMap((s, i) => s.length > 1 ? [[i, 0, s.length - 1]] : [])
  for (const [i, [index, from, to]] of runs.entries()) {
    const points = scene.segments[index]
    output.push({ points: points.slice(from, to + 1), first: !from, last: to + 1 === points.length, path: paths[i], curve: scene.curve })
  }
  return output
}

export function stepX(curve: LineCurve | undefined, from: number, to: number) {
  return curve === "stepBefore" ? from : curve === "stepAfter" ? to : curve === "step" ? (from + to) / 2 : undefined
}

// Chord and control-polygon lengths bound a cubic's arc. Subdivide only
// for Canvas dashes in flight, with a hard limit even at a cusp.
function cubicLength(ax: number, ay: number, bx: number, by: number,
    cx: number, cy: number, dx: number, dy: number, depth = 0): number {
  const chord = Math.hypot(dx - ax, dy - ay)
  const polygon = Math.hypot(bx - ax, by - ay) + Math.hypot(cx - bx, cy - by) + Math.hypot(dx - cx, dy - cy)
  if (depth >= 8 || polygon - chord <= 0.001) return (polygon + chord) / 2
  const abX = (ax + bx) / 2, abY = (ay + by) / 2
  const bcX = (bx + cx) / 2, bcY = (by + cy) / 2
  const cdX = (cx + dx) / 2, cdY = (cy + dy) / 2
  const leftX = (abX + bcX) / 2, leftY = (abY + bcY) / 2
  const rightX = (bcX + cdX) / 2, rightY = (bcY + cdY) / 2
  const mx = (leftX + rightX) / 2, my = (leftY + rightY) / 2
  return cubicLength(ax, ay, abX, abY, leftX, leftY, mx, my, depth + 1)
    + cubicLength(mx, my, rightX, rightY, cdX, cdY, dx, dy, depth + 1)
}

type Pen = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "bezierCurveTo" | "closePath">
/** Both painters follow the controls of the sampled pose, including on a
 * retarget. A change in paint never changes the tangent. */
export function traceLine(ctx: Pen, run: Segment, samples: Map<string, MarkPaint>, measure = true) {
  const { curve, baseline, points } = run
  let reveal = 0, length = 0, alpha = 0
  let previous: LinePoint | MarkPaint | undefined
  let from = 0, outX = 0, outY = 0, prevX = 0, prevY = 0
  function finish() {
    if (previous && baseline !== undefined) {
      ctx.lineTo(previous.x, baseline)
      ctx.lineTo(from, baseline)
      ctx.closePath()
    }
    previous = undefined
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i], sample = samples.get(p.id)
    reveal += sample?.reveal ?? 1
    alpha = Math.max(alpha, sample?.opacity ?? 1)
    if (sample?.opacity === 0) { finish(); continue }
    const point = sample ?? p, { x, y } = point
    if (p.spline) {
      const s = sample?.spline ?? p.spline
      const dx = sample?.spline ? 0 : x - p.x, dy = sample?.spline ? 0 : y - p.y
      const kx = s[2] + dx, ky = s[3] + dy
      if (previous) {
        ctx.bezierCurveTo(outX, outY, s[0]+dx, s[1]+dy, kx, ky)
        if (measure) length += cubicLength(prevX, prevY, outX, outY, s[0] + dx, s[1] + dy, kx, ky)
      } else if (curve === "basis" && run.first && i === 0) {
        ctx.moveTo(x, y)
        ctx.lineTo(kx, ky)
        length += Math.hypot(kx-x, ky-y)
      } else ctx.moveTo(kx, ky)
      if (curve === "basis" && run.last && i === points.length - 1) {
        ctx.lineTo(x, y)
        length += Math.hypot(kx-x, ky-y)
      }
      prevX = kx; prevY = ky
      outX = s[4] + dx; outY = s[5] + dy
    } else if (!previous) ctx.moveTo(x, y)
    else {
      const turn = stepX(curve, previous.x, x)
      if (turn === undefined) {
        ctx.lineTo(x, y)
        length += Math.hypot(x - previous.x, y - previous.y)
      } else {
        if (turn !== previous.x) ctx.lineTo(turn, previous.y)
        ctx.lineTo(turn, y)
        if (turn !== x) ctx.lineTo(x, y)
        length += Math.abs(x - previous.x) + Math.abs(y - previous.y)
      }
    }
    if (!previous) from = x
    previous = point
  }
  finish()
  return { reveal: reveal / points.length, alpha, length }
}

function svgPath(d: string[], curve?: LineCurve): Pen {
  let x = 0, y = 0
  return {
    moveTo(a, b) { d.push("M" + a + " " + b); x = a; y = b },
    lineTo(a, b) {
      if (curve?.startsWith("step") && b === y) d.push("H" + a)
      else if (curve?.startsWith("step") && a === x) d.push("V" + b)
      else d.push("L" + a + " " + b)
      x = a; y = b
    },
    bezierCurveTo(a,b,c,e,u,v) { d.push("C" + [a,b,c,e,u,v].join(" ")) },
    closePath() { d.push("Z") }
  }
}

/** Paint sampled geometry onto the native SVG. Keep one interactive element per committed ID. */
export function animatedSvg(layer: SVGElement, targets: AnimationMark[], spec: AnimationSpec, segments: AnimatedSegment[] = [], outlines?: Map<string, [number, number][]>) {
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
    const vertices = outlines?.get(position.id)
    if (vertices) {
      const r = (position.width ?? 0) / 2
      node.setAttribute("transform", "translate(" + position.x + " " + position.y + ")")
      node.setAttribute("d", vertices.map(([x, y], i) => (i ? "L" : "M") + (x * r) + " " + (y * r)).join("") + "Z")
    } else if (node.localName === "circle") {
      node.setAttribute("cx", String(position.x))
      node.setAttribute("cy", String(position.y))
      node.setAttribute("r", String((position.width ?? 0) / 2))
    } else {
      node.setAttribute("x", String(position.x))
      node.setAttribute("y", String(position.y))
      node.setAttribute("width", String(position.width ?? 0))
      node.setAttribute("height", String(position.height ?? 0))
    }
    // Keep the authored fill attribute (including pattern references) intact.
    const rgb = position.fillRgb
    if (rgb) node.style.fill = "rgb(" + rgb.join(" ") + ")"
    else if (previous.get(position.id)?.fillRgb) node.style.removeProperty("fill")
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
            ghost = layer.ownerDocument.createElementNS(namespace, mark.kind === "rect" ? "rect" : outlines?.has(mark.id) ? "path" : "circle")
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
        if (!segment.points.some(p => current.has(p.id))) {
          if (segment.points.some(p => previous.has(p.id))) restorePath(segment, i)
          continue
        }
        const d: string[] = []
        const { reveal, alpha } = traceLine(svgPath(d, segment.curve), segment, current, false)
        segment.path.setAttribute("d", d.join(""))
        const maxOpacity = segment.baseline === undefined ? alpha : alpha * reveal
        if (reveal < 1 && segment.baseline === undefined) {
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
