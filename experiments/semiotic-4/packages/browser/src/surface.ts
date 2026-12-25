import type { ScatterHit } from "./types.js"
import type { ScatterDelta, ScatterFrame, ScatterScene } from "./types.js"
import type { AnimationMark, AnimationFrame, AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { animatedSvg } from "@semiotic-experiment/host-core/svg-marks.js"
import { animatedCanvas } from "./canvas-animation.js"
import { clippedMark } from "@semiotic-experiment/host-core/core/clip-hit.js"
import { containsPoint, markClip, paintCanvas, paintMarks } from "@semiotic-experiment/host-core/core/scatter-canvas.js"
import { themeValue } from "@semiotic-experiment/host-core/core/theme.js"
import { admitSvg } from "@semiotic-experiment/host-core/core/svg-admission.js"

export type ScatterRenderer = "svg" | "canvas"
interface Bounds { left: number, width: number, top: number, bottom: number }
export interface ScatterSurface {
  element: SVGSVGElement | HTMLCanvasElement
  motion(marks: AnimationMark[], spec: AnimationSpec, outlines: Map<string, [number, number][]>): { paint(frame: AnimationFrame): void, dispose(): void }
  hit(target: EventTarget | null, clientX: number, clientY: number): number | null
  bounds(id: number): Bounds | null
  patch(scene: ScatterScene, delta: ScatterDelta, chrome?: string): ScatterSurface
}

function parseSvg(doc: Document, svg: string, revision: number) {
  // The engine's markup reaches the page through the same fixed vocabulary as every other chart.
  const element = admitSvg(doc, svg)
  if (element.getAttribute("data-source-revision") !== String(revision)) {
    throw new Error("The SVG and semantic scene must describe the committed revision")
  }
  for (const decoration of element.querySelectorAll<SVGElement>('[data-layer="background"], [data-layer="axes"], [data-layer="labels"], [data-layer="legend"]')) {
    decoration.style.pointerEvents = "none"
  }
  return element
}

// Use the native writer's fixed/exponential cutoffs for coordinate attributes.
function svgNumber(n: number) {
  if (n !== 0 && (Math.abs(n) < 1e-5 || Math.abs(n) >= 1e16)) return n.toExponential()
  return Number.isInteger(n) ? n.toFixed(1) : String(n)
}

/** The stroke the engine's own SVG gives a selected mark. */
function selectionStroke(scene: ScatterScene): [color: string, width: string] {
  const { theme, sizes } = scene.presentation
  if (!theme) return ["#121d28", String(sizes?.selectionWidth ?? 2)]
  return [themeValue(theme, "--semiotic-selection-color")!, String(sizes?.selectionWidth ?? theme.selection.strokeWidth)]
}

function markSelected(mark: Element | undefined, selected: boolean, scene: ScatterScene) {
  if (!mark) return
  if (selected) {
    const [color, width] = selectionStroke(scene)
    mark.setAttribute("data-selected", "true")
    mark.setAttribute("stroke", color)
    mark.setAttribute("stroke-width", width)
  } else {
    mark.removeAttribute("data-selected")
    mark.removeAttribute("stroke")
    mark.removeAttribute("stroke-width")
  }
}

function svgSurface(doc: Document, frame: ScatterFrame): ScatterSurface {
  let scene = frame.scene
  const element = parseSvg(doc, frame.svg, scene.sceneRevision)
  element.style.cssText = "display:block;max-width:100%;height:auto"
  const layer = element.querySelector<SVGSVGElement>('[data-layer="marks"]')!
  const marks = new Map(Array.from(layer.querySelectorAll<SVGGraphicsElement>("[data-record-id]"), node => [Number(node.dataset.recordId), node]))
  const result: ScatterSurface = {
    element,
    motion(targets, spec, outlines) { return animatedSvg(layer, targets, spec, [], outlines) },
    hit(target, clientX, clientY) {
      const mark = clippedMark(layer, "[data-record-id]", target, clientX, clientY)
      return mark ? Number(mark.getAttribute("data-record-id")) : null
    },
    bounds(id) { return marks.get(id)?.getBoundingClientRect() ?? null },
    patch(next, delta, chrome) {
      const layout = delta.geometry ? parseSvg(doc, chrome ?? "", next.sceneRevision) : null
      const tail = doc.createDocumentFragment()
      const sources = new Map(delta.sourceMap)
      const fills = new Map(delta.rows.filter(row => row.fill).map(row => [row.id, row.paint ?? row.fill!]))
      const newNodes: [number, SVGCircleElement][] = []
      for (const [id, x, y] of delta.marks) {
        const circle = doc.createElementNS("http://www.w3.org/2000/svg", "circle")
        circle.setAttribute("data-record-id", String(id))
        circle.setAttribute("data-source-id", String(sources.get(id)))
        circle.setAttribute("cx", svgNumber(x))
        circle.setAttribute("cy", svgNumber(y))
        circle.setAttribute("r", String(next.presentation.legend.radius))
        if (fills.has(id)) circle.setAttribute("fill", fills.get(id)!)
        if (next.presentation.legend.opacity !== undefined) circle.setAttribute("fill-opacity", String(next.presentation.legend.opacity))
        markSelected(circle, next.selected === id, next)
        tail.append(circle)
        newNodes.push([id, circle])
      }
      if (layout) {
        for (const attr of ["viewBox", "width", "height"]) element.setAttribute(attr, layout.getAttribute(attr)!)
        const layoutGroup = layout.querySelector('[data-layer="axes"]')!.parentElement!
        layer.parentElement!.setAttribute("transform", layoutGroup.getAttribute("transform")!)
        element.querySelector('[data-layer="axes"]')!.replaceWith(layout.querySelector('[data-layer="axes"]')!)
        for (let i = 0; i < next.marks.length - delta.marks.length; i++) {
          const [id, x, y] = next.marks[i]
          const circle = marks.get(id)!
          circle.setAttribute("cx", svgNumber(x))
          circle.setAttribute("cy", svgNumber(y))
        }
      }
      for (let i = 0; i < delta.dropMarks; i++) {
        const id = scene.marks[i][0]
        marks.get(id)!.remove()
        marks.delete(id)
      }
      for (const [id, circle] of newNodes) marks.set(id, circle)
      if (newNodes.length) layer.append(tail)
      if (scene.selected !== next.selected) {
        if (scene.selected !== null) markSelected(marks.get(scene.selected), false, next)
        if (next.selected !== null) markSelected(marks.get(next.selected), true, next)
      }
      const { drawn, retained, omitted } = next.presentation.evidence
      element.querySelector("desc")!.textContent = drawn + " of " + retained + " records plotted. " + omitted + " omitted."
      element.setAttribute("data-source-revision", String(next.sceneRevision))
      scene = next
      return result
    }
  }
  return result
}

function canvasSurface(doc: Document, initial: ScatterScene, hit?: ScatterHit): ScatterSurface {
  let scene = initial
  const win = doc.defaultView!
  const element = doc.createElement("canvas")
  const { viewport, plotRect, legend } = scene.presentation
  // A selected mark's stroke widens its hit area by half its width.
  const halo = (scene.presentation.sizes?.selectionWidth ?? scene.presentation.theme?.selection.strokeWidth ?? 2) / 2
  function describe(next: ScatterScene) {
    const { title, evidence, size } = next.presentation
    const measure = size ? " Point " + size.scale + " encodes " + size.label + "." : ""
    element.setAttribute("aria-label", title + ". " + evidence.drawn + " of " + evidence.retained + " records plotted. " + evidence.omitted + " omitted." + measure)
    element.dataset.sourceRevision = String(next.sceneRevision)
  }
  element.style.cssText = "display:block;max-width:100%;height:auto"
  element.style.width = viewport.width + "px"
  element.setAttribute("role", "img")
  describe(scene)
  paintCanvas(element, scene, win.devicePixelRatio || 1)
  const byId = new Map(scene.marks.map(mark => [mark[0], mark]))
  const outlines = new Map(scene.rows.filter(row => row.vertices).map(row => [row.id, row.vertices!]))
  const radii = scene.presentation.size && new Map(scene.rows.map(row => [row.id, row.radius]))
  let motion: ReturnType<typeof animatedCanvas> | undefined
  const result: ScatterSurface = {
    element,
    motion(targets, spec, contours) {
      motion = animatedCanvas(element, scene, targets, spec, contours)
      return { paint: motion.paint, dispose() { motion?.dispose(); motion = undefined } }
    },
    hit(target, clientX, clientY) {
      if (target !== element) return null
      const box = element.getBoundingClientRect()
      if (!box.width || !box.height) return null
      const x = (clientX - box.left) / box.width * viewport.width - plotRect.x
      const y = (clientY - box.top) / box.height * viewport.height - plotRect.y
      // Marks are hit wherever they are painted: inside the plot and its bleed.
      const clip = markClip(scene.presentation)
      if (x < clip.x || x > clip.x + clip.width || y < clip.y || y > clip.y + clip.height) return null
      // Animated positions and worker-owned frames use the geometry actually on screen.
      const indexed = !motion && hit ? hit(scene.sceneRevision, x, y) : undefined
      if (indexed !== undefined) return indexed
      // Later marks paint over earlier marks, including coincident records.
      for (let i = scene.marks.length - 1; i >= 0; --i) {
        const [id, targetX, targetY] = scene.marks[i]
        const sample = motion?.position(id)
        if (sample && "opacity" in sample && sample.opacity === 0) continue
        const cx = sample?.x ?? targetX
        const cy = sample?.y ?? targetY
        const radius = sample?.width === undefined ? radii?.get(id) ?? legend.radius : sample.width / 2
        if (sample && "reveal" in sample && typeof sample.reveal === "number" && x > cx - radius + 2 * radius * sample.reveal) continue
        if (radius > 0 && containsPoint(x - cx, y - cy, radius, id === scene.selected ? halo : 0, outlines.get(id))) return id
      }
      return null
    },
    bounds(id) {
      const mark = byId.get(id)
      if (!mark) return null
      const box = element.getBoundingClientRect()
      const sx = box.width / viewport.width
      const sy = box.height / viewport.height
      const sample = motion?.position(id)
      const r = sample?.width === undefined ? radii?.get(id) ?? legend.radius : sample.width / 2
      const cx = plotRect.x + (sample?.x ?? mark[1])
      const cy = plotRect.y + (sample?.y ?? mark[2])
      return {
        left: box.left + (cx - r) * sx,
        width: r * 2 * sx,
        top: box.top + (cy - r) * sy,
        bottom: box.top + (cy + r) * sy
      }
    },
    patch(next, delta) {
      // Erasing an evicted point can uncover an older coincident point. Prepare
      // a detached replacement when pixels need restoring or the axes moved.
      if (delta.geometry || delta.dropMarks || next.selected !== scene.selected) return canvasSurface(doc, next, hit)
      if (delta.marks.length) {
        paintMarks(element.getContext("2d")!, next, delta.marks, delta.rows)
        for (const mark of delta.marks) byId.set(mark[0], mark)
      }
      scene = next
      describe(scene)
      return result
    }
  }
  return result
}

export function scatterSurface(doc: Document, frame: ScatterFrame, renderer: ScatterRenderer, hit?: ScatterHit): ScatterSurface {
  if (renderer === "svg") return svgSurface(doc, frame)
  if (renderer === "canvas") return canvasSurface(doc, frame.scene, hit)
  throw new TypeError("Unsupported scatter renderer")
}
