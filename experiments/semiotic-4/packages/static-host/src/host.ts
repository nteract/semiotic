import { selectAnimation, attachAnimation, type AnimationController, type AnimationFrame, type AnimationMark, type AnimationSource, type AnimationSpec } from "./animation.js"
import { barCanvas } from "./bar-canvas.js"
import { lineCanvas } from "./line-canvas.js"
import { observePlotResize } from "./resize-paint.js"
import { valueKey } from "./core/request-key.js"
import { clippedMark } from "./core/clip-hit.js"
import { animatedSvg, animationStatus } from "./svg-marks.js"
import { staticTable } from "./presentation.js"
import { loadRowFeed } from "./runtime.js"
import { HostError } from "./core/errors.js"
import { cursorIndex, navigationIntent, readingInput, rovingMarks } from "./core/keyboard.js"
import { keyedTable } from "./core/keyed-table.js"
import { statusRegion } from "./core/status.js"
import { admitSvg } from "./core/svg-admission.js"
import { createTooltip } from "./core/tooltip.js"
import type { staticAnnotations } from "./static-annotations.js"
import type { AnswerCallout, ChartRequest, MountedChart, StaticFrame, StaticRequest, StaticRow, StaticWasmSource } from "./types.js"

import { keyboardTarget, type PlacedAnnotationScene, type SemanticScene } from "./core/semantic.js"
import type { StyleRule, Theme } from "./core/theme.js"

/** The chart was disposed before or during an operation. Adapters ignore it. */
const disposed = () => new DOMException("Chart disposed", "AbortError")
function runCleanup(...steps: (() => void)[]) {
  const errors: unknown[] = []
  for (const step of steps) {
    try { step() } catch (error) { errors.push(error) }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, "Chart cleanup failed")
}

function svgFor(doc: Document, frame: StaticFrame, canvas = false) {
  // The engine's markup reaches the page through the same fixed vocabulary as every other chart.
  const svg = admitSvg(doc, frame.svg)
  svg.style.cssText = "display:block;max-width:100%;height:auto"
  // Label individual marks for keyboard users as well as the enclosing plot.
  for (const decoration of svg.querySelectorAll<SVGElement>('[data-layer="axes"], [data-layer="labels"], [data-layer="legend"], [data-layer="grid"], [data-layer="background"], [data-layer="texture"]')) {
    decoration.style.pointerEvents = "none"
  }
  svg.setAttribute("role", "group")
  svg.setAttribute("aria-label", frame.scene.labels.title)
  // A one-pixel baseline or small point can shrink below a CSS pixel when the
  // SVG is scaled. Keep its ink and coordinates, and enlarge its pointer target.
  // A mark the theme or a rule outlines keeps that outline as its target.
  if (canvas) return svg
  for (const mark of svg.querySelectorAll<SVGElement>("[data-source-id]")) {
    if (mark.hasAttribute("stroke")) continue
    mark.style.stroke = "transparent"
    mark.style.strokeWidth = "6px"
    mark.style.vectorEffect = "non-scaling-stroke"
  }
  return svg
}

// Older engines put provisional state on the SVG marks only.
function withSourceStates(frame: StaticFrame, svg: SVGSVGElement): StaticFrame {
  if (frame.scene.dataStates || !frame.svg.includes(' data-state="')) return frame
  const states: NonNullable<StaticFrame["scene"]["dataStates"]> = Object.create(null)
  for (const mark of svg.querySelectorAll("[data-source-id][data-state]")) {
    const state = mark.getAttribute("data-state")
    if (state === "pending" || state === "projected") states[mark.getAttribute("data-source-id")!] = state
  }
  return { ...frame, scene: { ...frame.scene, dataStates: states } }
}

function display(element: HTMLElement, frame: StaticFrame, animation?: AnimationController, spec?: AnimationSpec,
  annotations?: ReturnType<typeof staticAnnotations>,
  semantics?: (offset: number, limit: number) => SemanticScene<string> | undefined, useCanvas = false) {
  const doc = element.ownerDocument
  const view = doc.defaultView!
  const line = useCanvas && frame.scene.chart === "line" ? lineCanvas(doc) : undefined
  const surface = useCanvas && frame.scene.chart === "bar" ? barCanvas(doc) : line
  let cursor: string | null = null
  let svg = svgFor(doc, frame, !!surface)
  frame = withSourceStates(frame, svg)
  surface?.load(svg, frame.scene)
  if (semantics) svg.setAttribute("aria-description", "Arrow keys move between marks. Shift and an arrow follow a plot axis.")
  let foreground: SVGSVGElement | undefined
  let annotationError: HTMLElement | undefined
  function paintAnnotations(initial = false) {
    if (!annotations) return
    try {
      const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
      if (surface) {
        if (!foreground) {
          foreground = doc.createElementNS("http://www.w3.org/2000/svg", "svg")
          foreground.setAttribute("data-static-annotations", "")
          surface.canvas.after(foreground)
        }
        foreground.setAttribute("viewBox", layer.getAttribute("viewBox")!)
        foreground.style.cssText = surface.canvas.style.cssText + ";pointer-events:none;overflow:hidden"
      }
      annotations.paint(layer, frame.scene, foreground)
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
  let rowIndices: Map<string, number> | undefined
  function findRow(id: string) {
    rowIndices ??= new Map(frame.scene.rows.map((row, index) => [row.id, index]))
    return rowIndices.get(id)
  }
  // Tooltip text for the rows on the table's page; any other mark is read from the scene.
  const texts = new Map<string, string>()
  function tooltipText(id: string) {
    const known = texts.get(id)
    if (known !== undefined) return known
    const index = findRow(id)
    return (index === undefined ? undefined : staticTable(frame.scene, index, 1).rows[0]?.tooltip)
  }
  const plot = doc.createElement("div")
  plot.style.cssText = "position:relative;width:fit-content;max-width:100%"
  const input = readingInput()
  let mark: Element | null = null
  let anchor = { x: 0.5, y: 0.5 }
  let pointer: { x: number, y: number } | null = null
  const tooltip = createTooltip(plot, {
    idPrefix: "semiotic-static-tooltip-", layout: "z-index:1;",
    plain: "background:#17212b;color:white;padding:4px 8px;border-radius:3px", plainUnderTheme: true,
    // Escape with focus elsewhere closes the tooltip. A stationary pointer must not reopen it.
    onDismiss() { input.useKeyboard(); mark = null; pointer = null; cursor = null; surface?.select(null) }
  })
  tooltip.setTheme(frame.scene.theme)
  if (surface) {
    plot.tabIndex = 0
    plot.setAttribute("role", "group")
    plot.setAttribute("aria-label", frame.scene.labels.title)
    plot.setAttribute("aria-description", "Arrow keys move between marks. Shift and an arrow follow a plot axis.")
  }
  plot.append(svg)
  if (surface) plot.append(surface.canvas)
  plot.append(tooltip.element)
  // The engine writes every mark focusable. One of them is the chart's tab stop.
  const roving = rovingMarks(plot, "[data-source-id]", "data-source-id")
  roving.refresh()
  let observed: SemanticScene<string>["table"] | undefined
  const table = keyedTable<string>(doc, {
    controls: "after",
    summary(offset, shown, total) {
      const ranges = observed?.statistics.flatMap((stats, index) => stats.count ? [observed!.columns[index] + " " + stats.min + " to " + stats.max] : [])
      return ["Rows " + (shown ? offset + 1 : 0) + "–" + (offset + shown) + " of " + total, ...(ranges ?? [])].join(". ")
    },
    onPage(offset) { showRows(offset, true) }
  })
  /** Show the table page at `offset`. `inspect` reads that page from the engine's semantic scene. */
  function showRows(offset = table.offset, inspect = false) {
    const { scene } = frame
    const head = staticTable(scene, 0, 0)
    table.prepare({
      caption: head.caption, columns: head.columns, total: scene.rows.length,
      rows(start, limit) {
        observed = inspect ? semantics?.(start, limit)?.table : undefined
        const records = staticTable(scene, start, limit, observed?.rows).rows
        texts.clear()
        for (const row of records) texts.set(row.id, row.tooltip)
        return records
      }
    }, offset)()
  }
  const pages = table.controls!
  const summarize = doc.createElement("button")
  summarize.type = "button"
  summarize.textContent = "Summarize these rows"
  summarize.hidden = !semantics
  summarize.onclick = () => showRows(table.offset, true)
  pages.append(summarize)
  showRows()
  element.append(plot, table.element, pages)
  surface?.resize()
  let ingestionStatus: HTMLElement | undefined
  function describeIngestion(scene: StaticFrame["scene"]) {
    if (!scene.ingestion) {
      // A replaced request can stop ingesting by event time.
      if (ingestionStatus) ingestionStatus.hidden = true
      return
    }
    if (!ingestionStatus) {
      ingestionStatus = doc.createElement("p")
      ingestionStatus.dataset.lineIngestion = ""
      plot.after(ingestionStatus)
    }
    const { held, lateCount } = scene.ingestion
    const text = (held ? held + " awaiting the event-time boundary. " : "") + (lateCount ? lateCount + " late arrivals." : "")
    if (ingestionStatus.textContent !== text) ingestionStatus.textContent = text
    ingestionStatus.hidden = !text
  }
  describeIngestion(frame.scene)
  if (animation) element.append(motionStatus)

  function hide() {
    tooltip.hide()
    cursor = null
    surface?.select(null)
    mark = null
    pointer = null
  }
  function position() {
    const box = cursor !== null ? surface?.box(cursor) : mark?.getBoundingClientRect()
    if (box) tooltip.reposition(box, anchor)
    else if (surface) tooltip.hide()
  }
  function hit(target: EventTarget | null, x: number, y: number) {
    return clippedMark(svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!, "[data-source-id]", target, x, y)
  }
  function showTarget(target: Element | null, point: typeof pointer) {
    const text = target && tooltipText(target.getAttribute("data-source-id")!)
    if (!target || !text) { hide(); return }
    if (mark !== target) hide()
    mark = target
    pointer = point
    const box = mark.getBoundingClientRect()
    anchor = point
      ? { x: (point.x - box.left) / (box.width || 1), y: (point.y - box.top) / (box.height || 1) }
      : { x: 0.5, y: 0.5 }
    tooltip.show(text, box, anchor, mark)
  }
  function showPoint(id: string | null) {
    cursor = id
    surface!.select(id)
    const box = id === null ? undefined : surface!.box(id)
    const text = id === null ? undefined : tooltipText(id)
    if (text && box) {
      anchor = { x: 0.5, y: 0.5 }
      tooltip.show(text, box, anchor)
    } else tooltip.hide()
  }
  function show(event: Event) {
    if (surface) {
      if (event instanceof view.MouseEvent) {
        pointer = event.target === surface.canvas ? { x: event.clientX, y: event.clientY } : null
        showPoint(pointer ? surface.hit(pointer.x, pointer.y) : null)
      } else if (event.target === plot) {
        pointer = null
        showPoint(cursor ?? frame.scene.navigation[0] ?? null)
      }
      return
    }
    if (event instanceof view.MouseEvent) {
      const x = event.clientX, y = event.clientY
      showTarget(hit(event.target, x, y), { x, y })
    } else showTarget(event.target instanceof view.Element ? event.target.closest("[data-source-id]") : null, null)
  }
  function pointUnderPointer() {
    if (!pointer || !surface) return null
    const { x, y } = pointer
    return doc.elementFromPoint(x, y) === surface.canvas ? surface.hit(x, y) : null
  }
  function reposition() {
    if (surface && pointer) {
      const id = pointUnderPointer()
      if (id !== cursor || (id !== null && !tooltip.visible)) showPoint(id)
      else if (id !== null) position()
    } else if (surface && cursor !== null && !tooltip.visible) showPoint(cursor)
    else if (pointer) showTarget(hit(doc.elementFromPoint(pointer.x, pointer.y), pointer.x, pointer.y), pointer)
    else position()
  }
  function showPointer(event: PointerEvent) {
    if (input.acceptsPointer(event)) show(event)
  }
  plot.addEventListener("pointerover", showPointer)
  plot.addEventListener("pointermove", showPointer)
  plot.addEventListener("pointerdown", showPointer)
  plot.addEventListener("focusin", event => { input.useKeyboard(); show(event) })
  plot.addEventListener("pointerout", () => { if (!input.fromKeyboard) hide() })
  plot.addEventListener("focusout", hide)
  plot.addEventListener("keydown", event => {
    const intent = navigationIntent(event)
    if (!intent) return
    input.useKeyboard()
    if (intent.kind === "dismiss") { hide(); return }
    if (surface) {
      if (event.target !== plot) return
      event.preventDefault()
      pointer = null
      const order = frame.scene.navigation
      if (intent.kind === "axis") {
        const index = cursor === null ? undefined : findRow(cursor)
        const page = semantics?.(index ?? 0, 1)
        if (page) {
          const next = keyboardTarget(intent.key, true, page, index === undefined ? undefined : page.table.rows[0])
          if (next != null) showPoint(frame.scene.rows[next].id)
        } else {
          const kind = intent.key === "ArrowRight" || intent.key === "ArrowDown" ? "next" : "previous"
          const next = cursorIndex({ kind }, cursor === null ? -1 : order.indexOf(cursor), order.length)
          if (next !== null) showPoint(order[next])
        }
      } else {
        const next = cursorIndex(intent, cursor === null ? -1 : order.indexOf(cursor), order.length)
        if (next !== null) showPoint(order[next])
      }
      return
    }
    const from = event.target instanceof view.Element ? event.target.closest("[data-source-id]") : null
    if (!from) return
    event.preventDefault()
    if (intent.kind !== "axis") { roving.move(intent, from); return }
    // Shift and an arrow follow a plot axis, which only the engine's semantic scene knows.
    const index = findRow(from.getAttribute("data-source-id")!)
    const page = index === undefined ? undefined : semantics?.(index, 1)
    if (!page) {
      roving.move({ kind: intent.key === "ArrowRight" || intent.key === "ArrowDown" ? "next" : "previous" }, from)
      return
    }
    const dest = keyboardTarget(intent.key, true, page, page.table.rows[0])
    const targetId = dest == null ? undefined : frame.scene.rows[dest]?.id
    roving.marks().find(el => el.getAttribute("data-source-id") === targetId)?.focus({ preventScroll: true })
  })
  const stopResize = observePlotResize(plot, () => {
    paintAnnotations()
    surface?.resize()
    if (surface) reposition()
    else position()
  })
  function animate(next: StaticFrame, initial: boolean, sourceChanged: boolean, reset: boolean) {
    if (!animation || !spec) return
    const { scene } = next
    const rows = new Map(scene.rows.map(row => [row.id, row]))
    const targets: AnimationMark[] = scene.chart === "line"
      ? scene.segments.flatMap(segment => segment.map(({ id, x, y }) => {
        const row = rows.get(id)!
        const diameter = 2 * (line?.radius(id) ?? 3)
        return { id, x, y, kind: "point" as const, width: diameter, height: diameter,
          value: "y" in row ? row.y! : undefined, fingerprint: JSON.stringify(row) }
      }))
      : scene.bars.map(bar => {
        // The native SVG gives a zero-valued bar one pixel of baseline ink.
        const height = bar.value === 0 ? Math.min(scene.plotRect.height, 1) : bar.height
        const y = bar.value === 0 ? Math.max(0, Math.min(bar.y - height / 2, scene.plotRect.height - height)) : bar.y
        return { id: bar.id, kind: "rect", x: bar.x, y, width: bar.width, height,
          baseline: scene.baseline ?? undefined, value: bar.value, fingerprint: JSON.stringify(rows.get(bar.id)) }
      })
    if (!surface) {
      const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
      const paths = layer.querySelectorAll<SVGPathElement>('[data-layer="line"]')
      // Style rules can split one segment into several stroked runs.
      const runs = scene.lineRuns ?? scene.segments.flatMap((segment, index) =>
        segment.length > 1 ? [[index, 0, segment.length - 1] as [number, number, number]] : [])
      const segments = runs.map(([segment, first, last], i) =>
        ({ ids: scene.segments[segment].slice(first, last + 1).map(p => p.id), path: paths[i] }))
      painter = animatedSvg(layer, targets, spec, segments)
    }
    animation.commit(targets, { initial, sourceChanged, reset })
  }
  return {
    focusMark(id: string) {
      if (surface) {
        if (!surface.box(id)) return false
        input.useKeyboard()
        pointer = null
        plot.focus({ preventScroll: true })
        showPoint(id)
        return true
      }
      const target = roving.marks().find(node => node.getAttribute("data-source-id") === id)
      if (!target) return false
      input.useKeyboard()
      target.focus({ preventScroll: true })
      showTarget(target, null)
      return true
    },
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
    setAnswerLayer(next: NonNullable<typeof annotations>) {
      annotations = next
      paintAnnotations(true)
    },
    /** Replace the authored annotations. The previous layer's marks are removed. */
    setAnnotations(next?: NonNullable<typeof annotations>) {
      if (annotations !== next) annotations?.dispose()
      if (!next) { foreground?.remove(); foreground = undefined }
      annotations = next
    },
    readPlaced() { return annotationError ? undefined : annotations?.readPlaced() ?? [] },
    clearAnswers(repaint: boolean) {
      if (annotations?.setAnswers([]) && repaint) paintAnnotations()
    },
    paint(sample: AnimationFrame) {
      if (surface) surface.sample(sample, spec)
      else painter?.paint(sample)
      if (spec) {
        const message = animationStatus(sample, spec)
        if (motionStatus.textContent !== message) motionStatus.textContent = message
      }
      reposition()
    },
    motionError(error: unknown) {
      painter?.dispose()
      painter = undefined
      surface?.resetMotion()
      reposition()
      motionStatus.textContent = error instanceof Error ? error.message : String(error)
    },
    update(next: StaticFrame, offered: number, reset = false) {
      const replacement = svgFor(doc, next, !!surface)
      next = withSourceStates(next, replacement)
      surface?.load(replacement, next.scene)
      if (semantics) replacement.setAttribute("aria-description", "Arrow keys move between marks. Shift and an arrow follow a plot axis.")
      const focusedWidget = plot.contains(doc.activeElement) && doc.activeElement?.closest("[data-annotation-id]") ? doc.activeElement : null
      const activeId = svg.contains(doc.activeElement) ? doc.activeElement?.getAttribute("data-source-id") : null
      const shownId = mark?.getAttribute("data-source-id")
      const savedPointer = pointer
      frame = next
      rowIndices = undefined
      showRows()
      painter?.dispose()
      svg.replaceWith(replacement)
      svg = replacement
      if (surface) {
        plot.setAttribute("aria-label", next.scene.labels.title)
        surface.resize()
        if (cursor !== null && findRow(cursor) === undefined) showPoint(null)
        else if (pointer) showPoint(pointUnderPointer())
        else if (cursor !== null) showPoint(cursor)
      }
      roving.refresh(activeId ?? undefined)
      tooltip.setTheme(next.scene.theme)
      describeIngestion(next.scene)
      animate(next, false, !reset, reset)
      paintAnnotations()
      if (focusedWidget && plot.contains(focusedWidget) && "focus" in focusedWidget) {
        (focusedWidget as HTMLElement).focus({ preventScroll: true })
      }
      if (activeId || shownId) {
        const marks = new Map(Array.from(svg.querySelectorAll<SVGElement>("[data-source-id]"), el => [el.getAttribute("data-source-id"), el]))
        if (activeId) marks.get(activeId)?.focus({ preventScroll: true })
        if (shownId) {
          mark = marks.get(shownId) ?? null
          if (mark) tooltip.show(tooltipText(shownId) ?? "", mark.getBoundingClientRect(), anchor, mark)
          else hide()
        }
        if (savedPointer) showTarget(hit(doc.elementFromPoint(savedPointer.x, savedPointer.y), savedPointer.x, savedPointer.y), savedPointer)
      }
    },
    dispose() {
      runCleanup(() => painter?.dispose(), () => annotations?.dispose(), stopResize,
        () => annotationError?.remove(), () => ingestionStatus?.remove(),
        () => motionStatus.remove(), () => roving.dispose(), () => tooltip.dispose(), () => plot.remove(),
        () => table.element.remove(), () => table.dispose())
    }
  }
}

/** Both data and subsequent pushes use the same chart owner and Rust renderer. */
type MountOptions = {
  renderer?: "canvas" | "svg"
  source?: StaticWasmSource
  fallbackElement?: HTMLElement
  animation?: AnimationSpec
  animationSource?: AnimationSource
  onChartChange?: (chart: MountedChart | null) => void
  /** The chart could not be mounted. A failed method rejects its own promise instead. */
  onChartError?: (error: unknown) => void
}
export function attachStaticChart(element: HTMLElement, request: Extract<ChartRequest, { chart: "line" }>, options?: MountOptions): MountedChart & { flush(): Promise<StaticFrame>; clear(): Promise<StaticFrame> }
export function attachStaticChart(element: HTMLElement, request: ChartRequest, options?: MountOptions): MountedChart
export function attachStaticChart(element: HTMLElement, request: ChartRequest, options: MountOptions = {}): MountedChart {
  return createStaticMount(element, request, options).handle
}

export function createStaticMount(element: HTMLElement, request: ChartRequest, options: MountOptions) {
  let active = true
  let published = false
  let presentation: ReturnType<typeof display> | undefined
  let owner: Awaited<ReturnType<typeof loadRowFeed>> | undefined
  let annotationLayer: ReturnType<typeof staticAnnotations> | undefined
  let pendingOffered = 0
  let presentedRevision = 0
  let unpresentedCommits = 0
  // What the host was asked for, apart from what the current request asks for.
  let explicitAnimation = options.animation
  let spec = selectAnimation(explicitAnimation, request.animation)
  let source = options.animationSource
  let configKey = JSON.stringify(spec ?? false)
  function attach() { return spec ? attachAnimation(element, spec, {
    source,
    paint: sample => presentation?.paint(sample),
    onResume() {
      if (owner && presentation) {
        unpresentedCommits = 0
        presentation.update(owner.push([]), pendingOffered, true)
        presentedRevision = owner.revision
        pendingOffered = 0
      }
    },
    onError: error => presentation?.motionError(error)
  }) : undefined }
  let animation = attach()
  function setAnimation(next?: AnimationSpec, wasm?: AnimationSource) {
    explicitAnimation = next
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
      unpresentedCommits = 0
      presentation.update(owner.push([]), pendingOffered, true)
      presentedRevision = owner.revision
      pendingOffered = 0
    }
  }
  const fallback = options.fallbackElement
  const status = statusRegion(element.ownerDocument)
  status.say("Loading interactive chart…")
  element.append(status.element)

  /** Validate a request and split it into what the engine draws and what the host overlays. */
  function prepare(input: ChartRequest) {
    if ("rows" in input && "data" in input) throw new Error("Supply one dataset per chart")
    const { animation: _presentation, annotations, ...native } = input
    const { data, ...config } = native as Extract<ChartRequest, { data?: unknown }>
    const initial = structuredClone("rows" in native ? native : { ...config, rows: data === undefined ? [] : data }) as StaticRequest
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
    return { initial, annotations }
  }

  const ready = (async () => {
    const first = prepare(request)
    const { annotations } = first
    const [loaded, annotationModule] = await Promise.all([loadRowFeed(options.source),
      annotations?.length ? import("./static-annotations.js") : undefined])
    if (!active) throw disposed()
    const initial = first.initial
    const layer = annotationLayer = annotations && annotationModule?.staticAnnotations(element.ownerDocument, loaded.placeAnnotations, annotations)
    const inspect = loaded.semanticScene
    const mounted = display(element, loaded.open(initial), animation, spec, layer,
      inspect && ((offset, limit) => unpresentedCommits ? undefined : inspect(offset, limit)), options.renderer !== "svg")
    if (!active) { mounted.dispose(); throw disposed() }
    presentation = mounted
    try { mounted.initial() } catch (error) {
      if (presentation === mounted) {
        presentation = undefined
        mounted.dispose()
      }
      throw error
    }
    if (!active) throw disposed()
    owner = loaded
    status.element.remove()
    if (fallback) fallback.hidden = true
    // Whatever went wrong after disposal, the caller disposed the chart.
  })().catch(error => { throw active ? error : disposed() })
  // Legacy callers may only use the cleanup function and its visible status.
  void ready.catch(error => {
    if (!active) return
    status.fail("Interactive chart unavailable.", error)
    options.onChartError?.(error)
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
    runCleanup(() => motion?.dispose(), () => mounted?.dispose(), () => status.element.remove(),
      () => { if (fallback) fallback.hidden = false },
      () => { if (notify) options.onChartChange?.(null) })
  }
  async function change(batch: StaticRow[] | "flush" | "clear") {
    await ready
    if (!active || !owner || !presentation) throw disposed()
    const command = !Array.isArray(batch)
    const frame = command ? owner.lineCommand(batch) : owner.push(batch)
    const offered = command ? 0 : batch.length
    if (offered || command) {
      presentation.clearAnswers(Boolean(animation?.paused))
      if (animation?.paused) {
        unpresentedCommits++
        pendingOffered += offered
        animation.noteActivity()
      } else {
        presentation.update(frame, offered)
        presentedRevision = owner.revision
      }
    }
    return frame
  }
  async function push(input: StaticRow | StaticRow[]) { return change(structuredClone(Array.isArray(input) ? input : [input])) }
  async function setTheme(theme?: Theme, styleRules?: StyleRule[]) {
    await ready
    if (!active || !owner || !presentation) throw disposed()
    const frame = owner.restyle({ theme, styleRules })
    // A paused animation presents the restyled frame when it resumes.
    if (animation?.paused) unpresentedCommits++
    else {
      presentation.update(frame, 0, true)
      presentedRevision = owner.revision
    }
    return frame
  }
  // Only a successfully opened request can stand in for the current configuration.
  let acceptedKey = valueKey(request)
  let pendingRequests = 0
  let requestSettled: Promise<void> = ready
  async function applyRequest(next: ChartRequest) {
    await ready
    if (!active || !owner || !presentation) throw disposed()
    if (next?.chart !== request.chart) throw new TypeError("A mounted chart keeps its type. Mount a new chart to change it")
    const { initial, annotations } = prepare(next)
    const annotationsChanged = valueKey(annotations) !== valueKey(request.annotations)
    const module = annotationsChanged && annotations?.length ? await import("./static-annotations.js") : undefined
    if (!active || !owner || !presentation) throw disposed()
    // The engine keeps the open chart when it refuses the new one.
    const frame = owner.open(initial)
    request = next
    pendingOffered = 0
    if (annotationsChanged) {
      annotationLayer = module && annotations?.length
        ? module.staticAnnotations(element.ownerDocument, owner.placeAnnotations, annotations) : undefined
      presentation.setAnnotations(annotationLayer)
    } else presentation.clearAnswers(false)
    // The request can carry its own animation, which the host's option overrides.
    setAnimation(explicitAnimation, source)
    // A paused animation presents the new request when it resumes.
    if (animation?.paused) unpresentedCommits++
    else {
      presentation.update(frame, 0, true)
      presentedRevision = owner.revision
    }
  }
  /**
   * Show another request in the mounted chart. The plot, table, focus and
   * tooltip stay in place, as they do across a push. A request equal to the
   * last one asked for does nothing, so a framework can pass a new object on
   * every render. A refused request rejects and leaves the chart as it was.
   */
  async function updateRequest(next: ChartRequest, replaceData = false, key = valueKey(next)): Promise<boolean> {
    if (!active) throw disposed()
    if (!replaceData && !pendingRequests && key === acceptedKey) {
      await ready
      return false
    }
    const captured = structuredClone(next)
    pendingRequests++
    const result = requestSettled.catch(() => {}).then(async () => {
      try {
        await ready
        if (!active) throw disposed()
        if (!replaceData && key === acceptedKey) return false
        await applyRequest(captured)
        acceptedKey = key
        return true
      } finally { pendingRequests-- }
    })
    requestSettled = result.then(() => {}, () => {})
    return result
  }
  // Adapters observe the promise itself to report a rejection once per request.
  // Keep that answer separately from the key of the data still on screen.
  let requestedKey = acceptedKey
  let answer = ready
  function setRequest(next: ChartRequest): Promise<void> {
    if (!active) return Promise.reject(disposed())
    const key = valueKey(next)
    if (key !== requestedKey) {
      requestedKey = key
      answer = updateRequest(next, false, key).then(() => {})
      void answer.catch(() => {})
    }
    return answer
  }
  async function semanticFrames() {
    await ready
    if (!active || !owner) throw disposed()
    return owner.semanticFrames()
  }
  async function semanticScene(offset?: number, limit?: number) {
    await ready
    if (!active || !owner) throw disposed()
    if (!owner.semanticScene) throw new HostError({ error: "unsupportedEngine", feature: "semantic scenes" }, "This chart engine does not support semantic scenes")
    return owner.semanticScene(offset, limit)
  }
  async function setAnswerAnnotations(notes: readonly AnswerCallout[], expectedRevision: number) {
    if (!Array.isArray(notes) || notes.length > 2 || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
      throw new TypeError("Expected a chart revision and up to two answer callouts")
    const captured = Array.from(notes, note => {
      if (!note || note.type !== "callout" || typeof note.label !== "string" || typeof note.pointId !== "string")
        throw new TypeError("Expected a line or bar answer callout with a string point ID")
      return { type: "callout" as const, pointId: note.pointId, label: note.label }
    })
    await ready
    const module = captured.length && !annotationLayer ? await import("./static-annotations.js") : undefined
    if (!active || !owner || !presentation) throw disposed()
    if (unpresentedCommits || owner.semanticScene?.(0, 1).sourceRevision !== expectedRevision) return false
    if (!annotationLayer && module) {
      annotationLayer = module.staticAnnotations(element.ownerDocument, owner.placeAnnotations, request.annotations ?? [])
    }
    if (annotationLayer?.setAnswers(captured)) presentation.setAnswerLayer(annotationLayer)
    return true
  }
  async function annotationScene(): Promise<PlacedAnnotationScene> {
    await ready
    if (!active || !owner || !presentation) throw disposed()
    const revision = owner.semanticScene?.(0, 1).sourceRevision ?? null
    const items = presentation.readPlaced()
    return { status: items ? "available" : "unavailable", scope: "placed-overlay", sourceRevision: revision,
      presentedRevision: revision === null ? null : presentedRevision, paused: Boolean(animation?.paused),
      annotations: items ?? [] }
  }
  const focusMark = (id: string) => presentation?.focusMark(id) ?? false
  const flush = () => change("flush")
  const clear = () => change("clear")
  const handle: MountedChart = Object.assign(dispose, { dispose, push, focusMark, setTheme, setRequest, ready, setAnimation, semanticScene, semanticFrames, setAnswerAnnotations, annotationScene },
    request.chart === "line" ? { flush, clear } : {})
  Object.defineProperty(handle, "animation", { get: () => animation })
  void ready.then(() => {
    if (active) {
      published = true
      options.onChartChange?.(handle)
    }
  }, () => {})
  return { handle, updateRequest, flush, clear }
}
