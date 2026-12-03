import { selectAnimation, attachAnimation, type AnimationController, type AnimationFrame, type AnimationMark, type AnimationSource, type AnimationSpec } from "./animation.js"
import { observePlotResize } from "./resize-paint.js"
import { clippedMark } from "./clip-hit.js"
import { animatedSvg, animationStatus } from "./svg-marks.js"
import { staticTable } from "./presentation.js"
import { loadRowFeed } from "./runtime.js"
import type { staticAnnotations } from "./static-annotations.js"
import type { ChartRequest, MountedChart, StaticFrame, StaticRequest, StaticRow, StaticWasmSource } from "./types.js"

const namespace = "http://www.w3.org/2000/svg"
const elements = new Set(["svg", "g", "path", "rect", "line", "circle", "text", "title", "desc"])
const attributes = new Set([
  "viewBox", "width", "height", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "d", "dx", "dy",
  "transform", "overflow", "font-size", "font-weight", "font-family", "text-anchor", "dominant-baseline",
  "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "role", "aria-label", "tabindex",
  "data-layer", "data-axis", "data-source-id", "data-value"
])

// Copy the native engine's SVG vocabulary. This also keeps links, listeners,
// URL paint servers and executable elements out of the live document.
function copySvg(doc: Document, element: Element): SVGElement {
  if (element.namespaceURI !== namespace || !elements.has(element.localName)) throw new Error("Unexpected static chart SVG element")
  const copy = doc.createElementNS(namespace, element.localName)
  for (const attr of Array.from(element.attributes)) {
    if (attributes.has(attr.name) || (["stroke", "fill"].includes(attr.name) && /^(?:#[a-f\d]{3,8}|[a-z]+)$/i.test(attr.value))) {
      copy.setAttribute(attr.name, attr.value)
    }
  }
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === 1) copy.append(copySvg(doc, child as Element))
    else if (child.nodeType === 3) copy.append(child.textContent ?? "")
  }
  return copy
}

function dataTable(doc: Document, data: ReturnType<typeof staticTable>) {
  const table = doc.createElement("table")
  table.createCaption().textContent = data.caption
  const header = table.createTHead().insertRow()
  for (const label of data.columns) {
    const cell = doc.createElement("th")
    cell.scope = "col"
    cell.textContent = label
    header.append(cell)
  }
  const body = table.createTBody()
  for (const row of data.rows) {
    const tr = body.insertRow()
    for (const value of row.cells) tr.insertCell().textContent = value
  }
  return table
}

let tooltipId = 0

function runCleanup(...steps: (() => void)[]) {
  const errors: unknown[] = []
  for (const step of steps) {
    try { step() } catch (error) { errors.push(error) }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, "Chart cleanup failed")
}

function svgFor(doc: Document, frame: StaticFrame) {
  const view = doc.defaultView!
  const parsed = new view.DOMParser().parseFromString(frame.svg, "image/svg+xml").documentElement
  if (parsed.localName !== "svg") throw new Error("Invalid static chart SVG")
  const svg = copySvg(doc, parsed)
  svg.style.cssText = "display:block;max-width:100%;height:auto"
  // Label individual marks for keyboard users as well as the enclosing plot.
  for (const decoration of svg.querySelectorAll<SVGElement>('[data-layer="axes"], [data-layer="labels"], [data-layer="legend"]')) {
    decoration.style.pointerEvents = "none"
  }
  svg.setAttribute("role", "group")
  svg.setAttribute("aria-label", frame.scene.labels.title)
  // A one-pixel baseline or small point can shrink below a CSS pixel when the
  // SVG is scaled. Keep its ink and coordinates, and enlarge its pointer target.
  for (const mark of svg.querySelectorAll<SVGElement>("[data-source-id]")) {
    mark.style.stroke = "transparent"
    mark.style.strokeWidth = "6px"
    mark.style.vectorEffect = "non-scaling-stroke"
  }
  return svg
}

function display(element: HTMLElement, frame: StaticFrame, animation?: AnimationController, spec?: AnimationSpec,
  annotations?: ReturnType<typeof staticAnnotations>) {
  const doc = element.ownerDocument
  const view = doc.defaultView!
  let svg = svgFor(doc, frame)
  let annotationError: HTMLElement | undefined
  function paintAnnotations(initial = false) {
    if (!annotations) return
    try {
      annotations.paint(svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!, frame.scene)
      annotationError?.remove()
      annotationError = undefined
    } catch (error) {
      if (initial) throw error
      annotations.dispose()
      if (!annotationError) {
        annotationError = doc.createElement("p")
        annotationError.dataset.annotationError = ""
        annotationError.setAttribute("role", "alert")
        element.append(annotationError)
      }
      annotationError.textContent = "Annotations unavailable. " + (error instanceof Error ? error.message : String(error))
    }
  }
  let painter: ReturnType<typeof animatedSvg> | undefined
  const motionStatus = doc.createElement("div")
  motionStatus.dataset.animationStatus = ""
  motionStatus.setAttribute("role", "status")
  const data = staticTable(frame.scene)
  const texts = new Map(data.rows.map(row => [row.id, row.tooltip]))
  const plot = doc.createElement("div")
  plot.style.position = "relative"
  const tooltip = doc.createElement("div")
  tooltip.id = "semiotic-static-tooltip-" + ++tooltipId
  tooltip.setAttribute("role", "tooltip")
  tooltip.style.cssText = "position:absolute;z-index:1;pointer-events:none;background:#17212b;color:white;padding:4px 8px;border-radius:3px;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere"
  tooltip.hidden = true
  plot.append(svg, tooltip)
  const table = dataTable(doc, data)
  element.append(plot, table)
  const ingestionStatus = frame.scene.ingestion && doc.createElement("p")
  function describeIngestion(scene: StaticFrame["scene"]) {
    if (!ingestionStatus || !scene.ingestion) return
    const { held, lateCount } = scene.ingestion
    const text = (held ? held + " awaiting the event-time boundary. " : "") + (lateCount ? lateCount + " late arrivals." : "")
    if (ingestionStatus.textContent !== text) ingestionStatus.textContent = text
    ingestionStatus.hidden = !text
  }
  if (ingestionStatus) {
    ingestionStatus.dataset.lineIngestion = ""
    plot.after(ingestionStatus)
    describeIngestion(frame.scene)
  }
  if (animation) element.append(motionStatus)

  let mark: Element | null = null
  let anchor = { x: 0.5, y: 0.5 }
  let pointer: { x: number, y: number } | null = null
  function hide() {
    mark?.removeAttribute("aria-describedby")
    mark = null
    pointer = null
    tooltip.hidden = true
  }
  function position() {
    if (!mark) return
    const box = mark.getBoundingClientRect()
    const bounds = plot.getBoundingClientRect()
    const x = box.left + box.width * anchor.x - bounds.left
    const y = box.top + box.height * anchor.y - bounds.top
    const tip = tooltip.getBoundingClientRect()
    tooltip.style.left = Math.max(0, Math.min(x + 8, bounds.width - tip.width)) + "px"
    tooltip.style.top = Math.max(0, y >= tip.height + 8 ? y - tip.height - 8 : y + 8) + "px"
  }
  function hit(target: EventTarget | null, x: number, y: number) {
    return clippedMark(svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!, "[data-source-id]", target, x, y)
  }
  function showTarget(target: Element | null, point: typeof pointer) {
    const text = target && texts.get(target.getAttribute("data-source-id")!)
    if (!target || !text) { hide(); return }
    if (mark !== target) hide()
    mark = target
    pointer = point
    const box = mark.getBoundingClientRect()
    anchor = point
      ? { x: (point.x - box.left) / (box.width || 1), y: (point.y - box.top) / (box.height || 1) }
      : { x: 0.5, y: 0.5 }
    tooltip.textContent = text
    tooltip.hidden = false
    mark.setAttribute("aria-describedby", tooltip.id)
    position()
  }
  function show(event: Event) {
    if (event instanceof view.MouseEvent) {
      const x = event.clientX, y = event.clientY
      showTarget(hit(event.target, x, y), { x, y })
    } else showTarget(event.target instanceof view.Element ? event.target.closest("[data-source-id]") : null, null)
  }
  function reposition() {
    if (pointer) showTarget(hit(doc.elementFromPoint(pointer.x, pointer.y), pointer.x, pointer.y), pointer)
    else position()
  }
  plot.addEventListener("pointerover", show)
  plot.addEventListener("pointermove", show)
  plot.addEventListener("focusin", show)
  plot.addEventListener("pointerout", hide)
  plot.addEventListener("focusout", hide)
  plot.addEventListener("keydown", event => { if (event.key === "Escape") hide() })
  const stopResize = observePlotResize(plot, () => {
    paintAnnotations()
    position()
  })
  function animate(next: StaticFrame, initial: boolean, sourceChanged: boolean, reset: boolean) {
    if (!animation || !spec) return
    const { scene } = next
    const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
    const paths = layer.querySelectorAll<SVGPathElement>('[data-layer="line"]')
    const segments = scene.segments.filter(segment => segment.length > 1).map((segment, i) =>
      ({ ids: segment.map(p => p.id), path: paths[i] }))
    const rows = new Map(scene.rows.map(row => [row.id, row]))
    const targets: AnimationMark[] = scene.chart === "line"
      ? scene.segments.flatMap(segment => segment.map(({ id, x, y }) => {
        const row = rows.get(id)!
        return { id, x, y, kind: "point" as const, width: 6, height: 6,
          value: "y" in row ? row.y! : undefined, fingerprint: JSON.stringify(row) }
      }))
      : scene.bars.map(bar => {
        // The native SVG gives a zero-valued bar one pixel of baseline ink.
        const height = bar.value === 0 ? Math.min(scene.plotRect.height, 1) : bar.height
        const y = bar.value === 0 ? Math.max(0, Math.min(bar.y - height / 2, scene.plotRect.height - height)) : bar.y
        return { id: bar.id, kind: "rect", x: bar.x, y, width: bar.width, height,
          baseline: scene.baseline ?? undefined, value: bar.value, fingerprint: JSON.stringify(rows.get(bar.id)) }
      })
    painter = animatedSvg(layer, targets, spec, segments)
    animation.commit(targets, { initial, sourceChanged, reset })
  }
  return {
    setMotion(controller?: AnimationController, next?: AnimationSpec) {
      painter?.dispose()
      painter = undefined
      animation = controller
      spec = next
      motionStatus.textContent = ""
      if (controller) element.append(motionStatus)
      else motionStatus.remove()
    },
    initial() { animate(frame, true, false, false); paintAnnotations(true) },
    paint(sample: AnimationFrame) {
      painter?.paint(sample)
      if (spec) {
        const message = animationStatus(sample, spec)
        if (motionStatus.textContent !== message) motionStatus.textContent = message
      }
      reposition()
    },
    motionError(error: unknown) {
      painter?.dispose()
      painter = undefined
      motionStatus.textContent = error instanceof Error ? error.message : String(error)
    },
    update(next: StaticFrame, offered: number, reset = false) {
      const replacement = svgFor(doc, next)
      const focusedWidget = svg.contains(doc.activeElement) && doc.activeElement?.closest("[data-annotation-id]") ? doc.activeElement : null
      const activeId = svg.contains(doc.activeElement) ? doc.activeElement?.getAttribute("data-source-id") : null
      const shownId = mark?.getAttribute("data-source-id")
      const savedPointer = pointer
      const body = table.tBodies[0]
      if (next.scene.ingestion) {
        // A released event can update a window anywhere in the ordered display.
        const old = new Map(Array.from(body.rows, row => [row.cells[0].textContent!, row]))
        for (const [index, row] of staticTable(next.scene).rows.entries()) {
          const tr = old.get(row.id) ?? doc.createElement("tr")
          if (tr !== body.rows[index]) body.insertBefore(tr, body.rows[index] ?? null)
          row.cells.forEach((text,i) => {
            const cell = tr.cells[i] ?? tr.insertCell()
            if (cell.textContent !== text) cell.textContent = text
          })
          old.delete(row.id)
          texts.set(row.id,row.tooltip)
        }
        for (const [id,tr] of old) { tr.remove(); texts.delete(id) }
      } else {
        const drop = Math.min(body.rows.length, body.rows.length + offered - next.scene.rows.length)
        for (let i = 0; i < drop; i++) {
          texts.delete(body.rows[0].cells[0].textContent ?? "")
          body.deleteRow(0)
        }
        for (const row of staticTable(next.scene, body.rows.length).rows) {
          const tr = body.insertRow()
          for (const cell of row.cells) tr.insertCell().textContent = cell
          texts.set(row.id, row.tooltip)
        }
      }
      painter?.dispose()
      svg.replaceWith(replacement)
      svg = replacement
      frame = next
      describeIngestion(next.scene)
      animate(next, false, !reset, reset)
      paintAnnotations()
      if (focusedWidget && svg.contains(focusedWidget) && "focus" in focusedWidget) {
        (focusedWidget as HTMLElement).focus({ preventScroll: true })
      }
      if (activeId || shownId) {
        const marks = new Map(Array.from(svg.querySelectorAll<SVGElement>("[data-source-id]"), el => [el.getAttribute("data-source-id"), el]))
        if (activeId) marks.get(activeId)?.focus({ preventScroll: true })
        if (shownId) {
          mark = marks.get(shownId) ?? null
          if (mark) { tooltip.textContent = texts.get(shownId) ?? ""; tooltip.hidden = false; mark.setAttribute("aria-describedby", tooltip.id); position() }
          else hide()
        }
        if (savedPointer) showTarget(hit(doc.elementFromPoint(savedPointer.x, savedPointer.y), savedPointer.x, savedPointer.y), savedPointer)
      }
    },
    dispose() {
      runCleanup(() => painter?.dispose(), () => annotations?.dispose(), stopResize,
        () => annotationError?.remove(), () => ingestionStatus?.remove(),
        () => motionStatus.remove(), () => plot.remove(), () => table.remove())
    }
  }
}

/** Both data and subsequent pushes use the same chart owner and Rust renderer. */
type MountOptions = {
  source?: StaticWasmSource
  fallbackElement?: HTMLElement
  animation?: AnimationSpec
  animationSource?: AnimationSource
  onChartChange?: (chart: MountedChart | null) => void
}
export function attachStaticChart(element: HTMLElement, request: Extract<ChartRequest, { chart: "line" }>, options?: MountOptions): MountedChart & { flush(): Promise<StaticFrame>; clear(): Promise<StaticFrame> }
export function attachStaticChart(element: HTMLElement, request: ChartRequest, options?: MountOptions): MountedChart
export function attachStaticChart(element: HTMLElement, request: ChartRequest, options: MountOptions = {}): MountedChart {
  let active = true
  let published = false
  let presentation: ReturnType<typeof display> | undefined
  let owner: Awaited<ReturnType<typeof loadRowFeed>> | undefined
  let pendingOffered = 0
  let spec = selectAnimation(options.animation, request.animation)
  let source = options.animationSource
  let configKey = JSON.stringify(spec ?? false)
  function attach() { return spec ? attachAnimation(element, spec, {
    source,
    paint: sample => presentation?.paint(sample),
    onResume() {
      if (owner && presentation) {
        presentation.update(owner.push([]), pendingOffered, true)
        pendingOffered = 0
      }
    },
    onError: error => presentation?.motionError(error)
  }) : undefined }
  let animation = attach()
  function setAnimation(next?: AnimationSpec, wasm?: AnimationSource) {
    next = selectAnimation(next, request.animation)
    const key = JSON.stringify(next ?? false)
    if (!active || (key === configKey && source === wasm)) return
    configKey = key
    animation?.dispose()
    spec = next
    source = wasm
    animation = attach()
    presentation?.setMotion(animation, spec)
    if (owner && presentation) {
      presentation.update(owner.push([]), pendingOffered, true)
      pendingOffered = 0
    }
  }
  const fallback = options.fallbackElement
  const status = element.ownerDocument.createElement("p")
  status.setAttribute("role", "status")
  status.textContent = "Loading interactive chart…"
  element.append(status)

  const ready = (async () => {
    if ("rows" in request && "data" in request) throw new Error("Supply one dataset per chart")
    const { animation: _presentation, annotations, ...native } = request
    const { data, ...config } = native as Extract<ChartRequest, { data?: unknown }>
    const initial = structuredClone("rows" in native ? native : { ...config, rows: data === undefined ? [] : data }) as StaticRequest
    const [loaded, annotationModule] = await Promise.all([loadRowFeed(options.source),
      annotations?.length ? import("./static-annotations.js") : undefined])
    if (!active) throw new Error("Chart disposed")
    if (initial.chart === "line" && annotations) {
      if (initial.forecastSteps !== undefined && (!Number.isInteger(initial.forecastSteps) || initial.forecastSteps < 1 || initial.forecastSteps > 256)) {
        throw new Error("Forecast steps must be an integer from 1 to 256")
      }
      for (const a of annotations) {
        if (a.type !== "forecast") continue
        const steps = a.steps ?? 5
        if (!Number.isInteger(steps) || steps < 1 || steps > 256) throw new Error("Forecast steps must be an integer from 1 to 256")
        initial.forecastSteps = Math.max(initial.forecastSteps ?? steps, steps)
      }
    }
    const layer = annotations && annotationModule?.staticAnnotations(element.ownerDocument, loaded.placeAnnotations, annotations)
    const mounted = display(element, loaded.open(initial), animation, spec, layer)
    if (!active) { mounted.dispose(); throw new Error("Chart disposed") }
    presentation = mounted
    try { mounted.initial() } catch (error) {
      if (presentation === mounted) {
        presentation = undefined
        mounted.dispose()
      }
      throw error
    }
    if (!active) throw new Error("Chart disposed")
    owner = loaded
    status.remove()
    if (fallback) fallback.hidden = true
  })()
  // Legacy callers may only use the cleanup function and its visible status.
  void ready.catch(error => {
    if (!active) return
    status.setAttribute("role", "alert")
    status.textContent = "Interactive chart unavailable. " + (error instanceof Error ? error.message : String(error))
  })
  function dispose() {
    if (!active) return
    active = false
    const notify = published
    const motion = animation
    const mounted = presentation
    published = false
    owner = undefined
    animation = undefined
    presentation = undefined
    runCleanup(() => motion?.dispose(), () => mounted?.dispose(), () => status.remove(),
      () => { if (fallback) fallback.hidden = false },
      () => { if (notify) options.onChartChange?.(null) })
  }
  async function change(batch: StaticRow[] | "flush" | "clear") {
    await ready
    if (!active || !owner || !presentation) throw new Error("Chart disposed")
    const command = !Array.isArray(batch)
    const frame = command ? owner.lineCommand(batch) : owner.push(batch)
    const offered = command ? 0 : batch.length
    if (offered || command) {
      if (animation?.paused) {
        pendingOffered += offered
        animation.noteActivity()
      } else presentation.update(frame, offered)
    }
    return frame
  }
  async function push(input: StaticRow | StaticRow[]) { return change(structuredClone(Array.isArray(input) ? input : [input])) }
  async function semanticFrames() {
    await ready
    if (!active || !owner) throw new Error("Chart disposed")
    return owner.semanticFrames()
  }
  const handle: MountedChart = Object.assign(dispose, { dispose, push, ready, setAnimation, semanticFrames },
    request.chart === "line" ? { flush: () => change("flush"), clear: () => change("clear") } : {})
  Object.defineProperty(handle, "animation", { get: () => animation })
  void ready.then(() => {
    if (active) {
      published = true
      options.onChartChange?.(handle)
    }
  }, () => {})
  return handle
}
