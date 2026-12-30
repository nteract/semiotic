import { selectAnimation, attachAnimation, type AnimationController, type AnimationFrame, type AnimationMark, type AnimationSource, type AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { splitForeground } from "./canvas-viewport.js"
import { barCanvas } from "./bar-canvas.js"
import { lineCanvas } from "./line-canvas.js"
import { observePlotResize } from "./resize-paint.js"
import { valueKey } from "@semiotic-experiment/host-core/core/request-key.js"
import { clippedMark } from "@semiotic-experiment/host-core/core/clip-hit.js"
import { animatedSvg, animationStatus, linePaths } from "@semiotic-experiment/host-core/svg-marks.js"
import { staticTable } from "./presentation.js"
import { loadRowFeed } from "./runtime.js"
import { HostError } from "@semiotic-experiment/host-core/core/errors.js"
import { cursorIndex, focusControl, navigationIntent, previewOnFocus, readingInput, rovingMarks } from "@semiotic-experiment/host-core/core/keyboard.js"
import { keyedTable, type LinkRow, type LinkSnapshot } from "@semiotic-experiment/host-core/core/keyed-table.js"
import { chartObservations, type ChartState, type ObservedMark } from "@semiotic-experiment/host-core/core/observations.js"
import { watchDisplay } from "@semiotic-experiment/host-core/core/display.js"
import { brushOverlay } from "@semiotic-experiment/host-core/core/brush-surface.js"
import { loadBrushes, requestBrushes } from "@semiotic-experiment/host-core/core/furniture-request.js"
import { captureRequest, changeRequest, readFurniture, type Furniture } from "./request-shape.js"
import { statusRegion } from "@semiotic-experiment/host-core/core/status.js"
import { admitSvg } from "@semiotic-experiment/host-core/core/svg-admission.js"
import { createTooltip } from "@semiotic-experiment/host-core/core/tooltip.js"
import type { staticAnnotations } from "./static-annotations.js"
import type { AnswerCallout, ChartFit, ChartRequest, MountedChart, StaticFrame, StaticRequest, StaticRow, StaticWasmSource } from "./types.js"

import { keyboardTarget, type PlacedAnnotationScene, type SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { StyleRule, Theme, ThemeDiagnostic } from "@semiotic-experiment/host-core/core/theme.js"

/** What a host is told about a reading before it words the tooltip itself. */
export interface StaticReading { id: string; cells: string[]; columns: string[]; text: string }
/** What a chart does besides drawing: how it words a tooltip, and whom it tells what the reader is doing. */
interface Behaviour {
  tooltip?: false | ((reading: StaticReading) => string)
  onInspect?: () => void
  observations?: ReturnType<typeof chartObservations>
  /** The chart sits in a line of text: one image, with no data table. */
  inline?: boolean
  /** A reader can point at the chart or move through it with a keyboard. */
  reading?: boolean
}
/** What a host does with a request's `mode` and `inline`. */
interface Setting { sparkline: boolean; inline: boolean; reading: boolean; leftOut: ChartFit["leftOut"] }
/** The plot a sparkline is drawn in unless its request says another. */
const sparklinePlot = { width: 120, height: 24 }
/** What a line or a bar chart draws its marks at when no theme says another. */
const usual = { pointRadius: 3, width: 2 }
const unseen = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0"
const activates = (event: KeyboardEvent) => (event.key === "Enter" || event.key === " ") && !event.altKey && !event.ctrlKey && !event.metaKey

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

/** Measure the same words and fonts that the renderer drew. Only requests
 * and theme changes can change them, so a push never reparses the SVG here. */
function measureWords(doc: Document, frame: StaticFrame) {
  const svg = admitSvg(doc, frame.svg)
  const ctx = doc.createElement("canvas").getContext("2d")
  if (!ctx) return frame.scene.viewport.width
  let width = 0
  for (const text of svg.querySelectorAll('[data-layer="labels"] text, [data-layer="legend"] text')) {
    const family = text.getAttribute("font-family") ?? svg.getAttribute("font-family")
    ctx.font = (text.getAttribute("font-weight") ?? "400") + " " + text.getAttribute("font-size") + "px " + family
    const metrics = ctx.measureText(text.textContent ?? "")
    width = Math.max(width, Number(text.getAttribute("x")) + Math.max(metrics.width, metrics.actualBoundingBoxRight))
  }
  return Math.ceil(width) + 4
}

function svgFor(doc: Document, frame: StaticFrame, canvas = false, readable = true) {
  // The engine's markup reaches the page through the same fixed vocabulary as every other chart.
  const svg = admitSvg(doc, frame.svg)
  // The standalone SVG has an intrinsic-size cue. A mount repaints it
  // exactly once, after measuring CSS pixels and authored labels.
  if (frame.scene.direction) svg.querySelector('[data-layer="path-direction"]')?.remove()
  svg.style.cssText = "display:block;max-width:100%;height:auto"
  // Label individual marks for keyboard users as well as the enclosing plot.
  for (const decoration of svg.querySelectorAll<SVGElement>('[data-layer="axes"], [data-layer="labels"], [data-layer="legend"], [data-layer="grid"], [data-layer="background"], [data-layer="texture"]')) {
    decoration.style.pointerEvents = "none"
  }
  // A chart nobody reads mark by mark is one image, which its plot names.
  if (!readable) {
    svg.setAttribute("aria-hidden", "true")
    for (const mark of svg.querySelectorAll("[data-source-id]")) mark.removeAttribute("tabindex")
    return svg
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

function barShape(scene: StaticFrame["scene"], bar: StaticFrame["scene"]["bars"][number]) {
  const horizontal = scene.orientation === "horizontal"
  let { x, y, width, height } = bar
  // The native SVG gives a zero-valued bar one pixel of baseline ink.
  if (bar.value === 0) {
    const limit = horizontal ? scene.plotRect.width : scene.plotRect.height
    const size = Math.min(limit, 1)
    const start = Math.max(0, Math.min((horizontal ? x : y) - size / 2, limit - size))
    if (horizontal) { x = start; width = size }
    else { y = start; height = size }
  }
  return { kind: "rect" as const, x, y, width, height }
}

function display(element: HTMLElement, frame: StaticFrame, animation?: AnimationController, spec?: AnimationSpec,
  annotations?: ReturnType<typeof staticAnnotations>,
  semantics?: (offset: number, limit: number) => SemanticScene<string> | undefined, useCanvas = false,
  behaviour: Behaviour = {}) {
  const { tooltip: wording } = behaviour
  const inline = behaviour.inline === true, readable = behaviour.reading !== false
  const doc = element.ownerDocument
  const view = doc.defaultView!
  const line = useCanvas && frame.scene.chart === "line" ? lineCanvas(doc) : undefined
  const bars = useCanvas && frame.scene.chart === "bar" ? barCanvas(doc) : undefined
  const surface = bars ?? line
  let cursor: string | null = null
  // The Canvas plot stays focused when Escape dismisses the reading.
  let keyboardOrigin: string | null = null
  let svg = svgFor(doc, frame, !!surface, readable)
  frame = withSourceStates(frame, svg)
  annotations?.measure(svg, frame.scene)
  surface?.load(svg, frame.scene)
  const keys = "Arrow keys move between marks. Shift and an arrow follow a plot axis."
  if (semantics && readable) svg.setAttribute("aria-description", keys)
  let foreground = surface && splitForeground(svg)
  let annotationError: HTMLElement | undefined
  function paintAnnotations(initial = false) {
    if (!annotations) return
    try {
      const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
      annotations.paint(layer, frame.scene, foreground?.notes)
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
  // A phrasing element, so that an inline chart may sit inside a paragraph.
  const plot = doc.createElement(inline ? "span" : "div")
  plot.style.cssText = (inline ? "display:inline-block;vertical-align:middle;" : "") + "position:relative;width:fit-content;max-width:100%"
  const input = readingInput()
  let mark: Element | null = null
  let anchor = { x: 0.5, y: 0.5 }
  let pointer: { x: number, y: number } | null = null
  // A chart nobody can point at has no tooltip to build.
  const tooltip: Omit<ReturnType<typeof createTooltip>, "element"> & { element?: HTMLElement } = readable ? createTooltip(plot, {
    observations: behaviour.observations,
    idPrefix: "semiotic-static-tooltip-", layout: "z-index:1;",
    plain: "background:#17212b;color:white;padding:4px 8px;border-radius:3px", plainUnderTheme: true,
    // Escape with focus elsewhere closes the tooltip. A stationary pointer must not reopen it.
    onDismiss() { input.useKeyboard(); mark = null; pointer = null; cursor = null; surface?.select(null); say(""); announce() }
  }) : { visible: false, show() {}, hide() {}, reposition() {}, setTheme() {}, dispose() {} }
  tooltip.setTheme(frame.scene.theme)
  // The mark a click, Enter or Space chose wears a ring until it is chosen again.
  let selected: string | null = null
  const ring = doc.createElement("div")
  ring.dataset.selection = ""
  ring.setAttribute("aria-hidden", "true")
  ring.hidden = true
  // The reading a keyboard reaches on a bitmap, and every selection, is spoken as well as shown.
  const spoken = doc.createElement(inline ? "span" : "div")
  spoken.setAttribute("role", "status")
  spoken.setAttribute("aria-live", "polite")
  spoken.dataset.reading = ""
  spoken.style.cssText = unseen
  let spokenId: string | undefined
  function say(text: string, id?: string) {
    spokenId = id
    if (spoken.textContent !== text) spoken.textContent = text
  }
  if (surface && readable) {
    plot.tabIndex = 0
    plot.setAttribute("role", "group")
    plot.setAttribute("aria-label", frame.scene.labels.title)
    plot.setAttribute("aria-description", keys)
  } else if (!readable) plot.setAttribute("role", "img")
  else if (inline) plot.setAttribute("role", "group")
  plot.append(svg)
  if (surface && foreground) plot.append(surface.canvas, foreground.frame)
  plot.append(ring)
  if (tooltip.element) plot.append(tooltip.element)
  // A brush lies over the plot, under the selection ring and the tooltip. A bar chart's categories give it no axis.
  const brush = brushOverlay(plot, node => plot.insertBefore(node, ring), () => {
    const { chart, orientation, viewport, plotRect, xDomain, yDomain, theme } = frame.scene
    const line = chart === "line", horizontal = orientation === "horizontal"
    return { viewport, plot: plotRect, x: line || horizontal ? xDomain : null, y: line || !horizontal ? yDomain : null,
      accent: theme?.selection.color ?? "#121d28" }
  }, () => behaviour.observations?.geometryChanged())
  // The engine writes every mark focusable. One of them is the chart's tab stop; a chart nobody reads has none.
  const roving: ReturnType<typeof rovingMarks> = readable ? rovingMarks(plot, "[data-source-id]", "data-source-id")
    : { refresh() {}, marks: () => [], move: () => null, dispose() {} }
  roving.refresh()
  let observed: SemanticScene<string>["table"] | undefined
  // A chart in a line of text has no table under it.
  const table = inline ? undefined : keyedTable<string>(doc, {
    controls: "after",
    onActivate(id) { if (markBox(id)) choose(id) },
    summary(offset, shown, total) {
      const { rows, displayCells } = frame.scene
      const describe = (column: number, n: number | null) => {
        if (!displayCells || n == null) return String(n)
        const i = rows.findIndex(row => "category" in row ? column === 1 && row.value === n : (column ? row.y : row.x) === n)
        return displayCells[i]?.[column] ?? String(n)
      }
      const ranges = observed?.statistics.flatMap((stats, i) => stats.count ?
        [observed!.columns[i] + " " + describe(i, stats.min) + " to " + describe(i, stats.max)] : [])
      return ["Rows " + (shown ? offset + 1 : 0) + "–" + (offset + shown) + " of " + total, ...(ranges ?? [])].join(". ")
    },
    onPage(offset) { showRows(offset, true) }
  })
  /** Show the table page at `offset`. `inspect` reads that page from the engine's semantic scene. */
  function showRows(offset = table?.offset ?? 0, inspect = false) {
    const { scene } = frame
    texts.clear()
    if (!table) return
    const head = staticTable(scene, 0, 0)
    table.prepare({
      caption: head.caption, columns: head.columns, total: scene.rows.length,
      // A multi-series page may interleave observations from different lines.
      summaries: scene.chart === "line" && !scene.series ? [false, "histogram", "line", false] : undefined,
      rows(start, limit) {
        observed = inspect ? semantics?.(start, limit)?.table : undefined
        const records = staticTable(scene, start, limit, observed?.rows, true).rows
        texts.clear()
        return records.map((row, i) => {
          texts.set(row.id, row.tooltip)
          const source = scene.rows[start + i]
          const cells = "category" in source ? [source.category, source.value] : [source.x, source.y]
          const values = [...row.cells.slice(0, -3), ...cells, row.cells.at(-1)!]
          return { ...row, values }
        })
      }
    }, offset)()
  }
  if (table) {
    const summarize = doc.createElement("button")
    summarize.type = "button"
    summarize.textContent = "Summarize these rows"
    summarize.hidden = !semantics
    summarize.onclick = () => showRows(table.offset, true)
    table.controls!.append(summarize)
  }
  showRows()
  // After the pager, so the table's own status stays the first one a reader meets.
  element.append(plot)
  if (table) element.append(table.element, table.controls!)
  if (readable) element.append(spoken)
  surface?.resize()
  let ingestionStatus: HTMLElement | undefined
  let ingestionText = ""
  /** An inline chart's name: its title and its one-line summary, which the engine writes as the chart's description. */
  function name() {
    if (!inline) return
    const summary = svg.querySelector("desc")?.textContent?.trim()
    const named = [frame.scene.labels.title, summary, ingestionText].map(part => part?.trim().replace(/\.$/, ""))
      .filter(Boolean).join(". ")
    if (plot.getAttribute("aria-label") !== named) plot.setAttribute("aria-label", named)
  }
  function describeIngestion(scene: StaticFrame["scene"]) {
    const { held, lateCount } = scene.ingestion ?? { held: 0, lateCount: 0 }
    ingestionText = (held ? held + " awaiting the event-time boundary. " : "") + (lateCount ? lateCount + " late arrivals." : "")
    name()
    // An inline chart says it in its name.
    if (inline) return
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
    if (ingestionStatus.textContent !== ingestionText) ingestionStatus.textContent = ingestionText
    ingestionStatus.hidden = !ingestionText
  }
  describeIngestion(frame.scene)
  if (animation) element.append(motionStatus)

  function clear() {
    tooltip.hide()
    cursor = null
    surface?.select(null)
    mark = null
    pointer = null
  }
  function hide() {
    clear()
    say("")
    announce()
  }
  /** The text a reader gets for a mark: the chart's own, or the host's wording of it. */
  function reading(id: string, text: string) {
    if (typeof wording !== "function") return text
    const index = findRow(id)
    const cells = index === undefined ? [] : staticTable(frame.scene, index, 1).rows[0].cells
    return String(wording({ id, cells: cells.map(String), columns: staticTable(frame.scene, 0, 0).columns.map(String), text }))
  }
  function observedMark(id: string | null): ObservedMark | null {
    const index = id === null ? undefined : findRow(id)
    return index === undefined ? null : { id: id!, cells: staticTable(frame.scene, index, 1).rows[0].cells.map(String) }
  }
  function announce() { behaviour.onInspect?.() }
  function inspection() {
    const current = observedMark(surface ? cursor : mark?.getAttribute("data-source-id") ?? null)
    table?.track(selected, current?.id ?? null)
    return { hovered: pointer ? current : null, focused: pointer ? null : current, selected: observedMark(selected) }
  }
  function markBox(id: string) {
    if (surface) return surface.box(id)
    for (const node of svg.querySelectorAll("[data-source-id]")) {
      if (node.getAttribute("data-source-id") === id) return node.getBoundingClientRect()
    }
  }
  /** Put the ring around the selected mark, where the mark is drawn now. */
  function placeSelection() {
    const box = selected === null ? undefined : markBox(selected)
    ring.hidden = !box
    if (!box) return
    const origin = plot.getBoundingClientRect()
    ring.style.cssText = "position:absolute;pointer-events:none;box-sizing:border-box;outline:2px solid " +
      (frame.scene.theme?.selection.color ?? "#121d28") + ";outline-offset:1px;left:" + (box.left - origin.left) + "px;top:" +
      (box.top - origin.top) + "px;width:" + box.width + "px;height:" + (box.bottom - box.top) + "px"
  }
  /** Select a mark, or clear the selection by choosing the selected mark again. */
  function choose(id: string) {
    selected = id === selected ? null : id
    placeSelection()
    const text = selected === null ? undefined : tooltipText(selected)
    if (selected !== null && text) say(reading(selected, text) + ", selected", selected)
    else say("Selection cleared")
    announce()
  }
  function position() {
    const box = cursor !== null ? surface?.box(cursor) : mark?.getBoundingClientRect()
    if (box) tooltip.reposition(box, anchor)
    else if (surface) tooltip.hide()
  }
  function hit(target: EventTarget | null, x: number, y: number) {
    const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
    const direct = clippedMark(layer, "[data-source-id]", target, x, y)
    // The extra transparent stroke on tiny marks is a fallback. In dense
    // charts it can overlap the visible fill of an earlier bar or point.
    if (!direct || direct.hasAttribute("stroke") || !doc.elementsFromPoint) return direct
    function filled(el: Element) {
      if (!(el instanceof view.SVGGeometryElement)) return false
      const matrix = el.getScreenCTM()
      return matrix && el.isPointInFill(new view.DOMPoint(x, y).matrixTransform(matrix.inverse()))
    }
    if (filled(direct)) return direct
    return doc.elementsFromPoint(x, y).find(el =>
      el !== direct && el.hasAttribute("data-source-id") && layer.contains(el) && filled(el)) ?? direct
  }
  function showTarget(target: Element | null, point: typeof pointer) {
    const id = target?.getAttribute("data-source-id")
    const text = id == null ? undefined : tooltipText(id)
    if (!target || id == null || !text) { hide(); return }
    if (mark !== target) clear()
    mark = target
    pointer = point
    const box = mark.getBoundingClientRect()
    anchor = point
      ? { x: (point.x - box.left) / (box.width || 1), y: (point.y - box.top) / (box.height || 1) }
      : { x: 0.5, y: 0.5 }
    if (wording === false) tooltip.hide()
    else tooltip.show(reading(id, text), box, anchor, mark, id)
    announce()
  }
  function showPoint(id: string | null, restoring = false) {
    const previous = cursor
    cursor = id
    if (!pointer && id !== null) keyboardOrigin = id
    surface!.select(id)
    const box = id === null ? undefined : surface!.box(id)
    const text = id === null ? undefined : tooltipText(id)
    if (id !== null && text && box && wording !== false) {
      anchor = { x: 0.5, y: 0.5 }
      tooltip.show(reading(id, text), box, anchor, plot, id)
    } else tooltip.hide()
    // A pointer reads the tooltip it is over; a keyboard is told.
    if (!pointer && id !== null && text) {
      if (!restoring && (previous !== id || spokenId !== id)) say(reading(id, text), id)
    } else if (previous !== id) say("")
    announce()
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
    } else if (surface && cursor !== null && !tooltip.visible) showPoint(cursor, true)
    else if (pointer) showTarget(hit(doc.elementFromPoint(pointer.x, pointer.y), pointer.x, pointer.y), pointer)
    else position()
  }
  function showPointer(event: PointerEvent) {
    if (input.acceptsPointer(event)) show(event)
  }
  // A chart nobody reads answers no pointer or keyboard.
  function on<K extends keyof HTMLElementEventMap>(type: K, handler: (event: HTMLElementEventMap[K]) => void) {
    if (readable) plot.addEventListener(type, handler as EventListener)
  }
  on("pointerover", showPointer)
  on("pointermove", showPointer)
  on("pointerdown", showPointer)
  on("focusin", event => {
    input.useKeyboard()
    if (previewOnFocus(event.target)) show(event)
  })
  on("pointerout", () => { if (!input.fromKeyboard) hide() })
  on("focusout", () => { keyboardOrigin = null; hide() })
  on("click", event => {
    const { target, clientX: x, clientY: y } = event
    let id: string | null
    if (surface) {
      if (target !== surface.canvas) return
      id = surface.hit(x, y)
    } else {
      if (!(target instanceof view.Node) || !svg.contains(target)) return
      id = hit(target, x, y)?.getAttribute("data-source-id") ?? null
    }
    // A click on a mark chooses it; a click on no mark clears the choice.
    if (id !== null) choose(id)
    else if (selected !== null) choose(selected)
  })
  on("keydown", event => {
    if (activates(event)) {
      const id = surface ? (event.target === plot ? cursor : null)
        : event.target instanceof view.Element ? event.target.closest("[data-source-id]")?.getAttribute("data-source-id") ?? null : null
      if (id === null) return
      event.preventDefault()
      choose(id)
      return
    }
    const intent = navigationIntent(event)
    if (!intent) return
    input.useKeyboard()
    if (intent.kind === "dismiss") { hide(); return }
    if (surface) {
      if (event.target !== plot) return
      event.preventDefault()
      pointer = null
      const order = frame.scene.navigation
      const origin = cursor ?? keyboardOrigin
      if (intent.kind === "axis") {
        const index = origin === null ? undefined : findRow(origin)
        const page = semantics?.(index ?? 0, 1)
        if (page) {
          const next = keyboardTarget(intent.key, true, page, index === undefined ? undefined : page.table.rows[0])
          if (next != null) showPoint(frame.scene.rows[next].id)
        } else {
          const kind = intent.key === "ArrowRight" || intent.key === "ArrowDown" ? "next" : "previous"
          const next = cursorIndex({ kind }, origin === null ? -1 : order.indexOf(origin), order.length)
          if (next !== null) showPoint(order[next])
        }
      } else {
        const next = cursorIndex(intent, origin === null ? -1 : order.indexOf(origin), order.length)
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
    placeSelection()
  })
  // A bitmap does not follow the pixel ratio by itself.
  const stopDisplay = watchDisplay(view, () => {
    surface?.resize()
    if (surface) reposition()
    placeSelection()
  })
  /** Read the visible frame even while a paused feed owns a newer request or theme. */
  function readMarks(): LinkSnapshot {
    const { scene } = frame
    function* rows(): Iterable<LinkRow> {
      if (scene.chart === "bar") {
        for (const bar of scene.bars) {
          const rowIndex = findRow(bar.id)!
          const row = scene.rows[rowIndex]
          yield {
            id: bar.id, rowIndex, cells: [bar.category, bar.value], shape: barShape(scene, bar),
            // Only a caller that reads the details needs a copy of the input values.
            get details() { return "barTrace" in row && row.barTrace ? { barTrace: structuredClone(row.barTrace) } : undefined },
          }
        }
        return
      }
      const radii = new Map<string, number>()
      if (!line) for (const point of svg.querySelectorAll("circle[data-source-id]")) {
        radii.set(point.getAttribute("data-source-id")!, Number(point.getAttribute("r")))
      }
      for (const segment of scene.segments) for (const { id, x, y } of segment) {
        const rowIndex = findRow(id)!
        const row = scene.rows[rowIndex]
        if (!("x" in row)) continue
        const radius = line?.radius(id) ?? radii.get(id) ?? scene.sizes?.pointRadius ?? scene.theme?.marks.line.pointRadius ?? usual.pointRadius
        yield { id, rowIndex, cells: [row.x, row.y], shape: { kind: "point", x, y, radius },
          ...(row.window ? { details: { window: structuredClone(row.window),
            ...(row.series !== undefined && { category: row.series }) } } :
            row.series === undefined ? {} : { details: { category: row.series } }) }
      }
    }
    return { evidence: { ...scene.viewport, plot: scene.plotRect }, rows: rows() }
  }
  // The label text stays in its packed slot. Its leader follows the same
  // sampled point in SVG and in the foreground over the Canvas.
  const leaders = new Map<string, { group: SVGGElement, line: SVGLineElement, x: string, y: string }>()
  function paintLeaders(sample?: AnimationFrame) {
    if (!leaders.size) return
    const points = new Map<string, AnimationFrame["marks"][number]>()
    if (sample) for (const mark of sample.marks) if (leaders.has(mark.id)) points.set(mark.id, mark)
    for (const [id, { group, line, x, y }] of leaders) {
      // A settled point drops out of sparse motion frames.
      const point = points.get(id)
      line.setAttribute("x1", point ? String(point.x) : x)
      line.setAttribute("y1", point ? String(point.y) : y)
      const opacity = (sample?.opacity ?? 1) * (point?.opacity ?? 1) * (point?.reveal ?? 1)
      group.style.opacity = opacity === 1 ? "" : String(opacity)
    }
  }
  function animate(next: StaticFrame, initial: boolean, sourceChanged: boolean, reset: boolean) {
    leaders.clear()
    if (!animation || !spec) return
    const { scene } = next
    if (scene.directLabels?.length) {
      const layer = foreground?.frame ?? svg
      for (const group of layer.querySelectorAll<SVGGElement>('[data-layer="direct-label"]')) {
        const line = group.querySelector("line")!
        leaders.set(group.getAttribute("data-record-id")!, { group, line, x: line.getAttribute("x1")!, y: line.getAttribute("y1")! })
      }
    }
    const rows = new Map(scene.rows.map(row => [row.id, row]))
    const targets: AnimationMark[] = scene.chart === "line"
      ? scene.segments.flatMap(segment => segment.map(({ id, x, y, spline }) => {
        const row = rows.get(id)!
        const diameter = 2 * (line?.radius(id) ?? 3)
        return { id, x, y, ...(spline && { spline }), kind: "point" as const, width: diameter, height: diameter,
          value: "y" in row ? row.y! : undefined, fingerprint: JSON.stringify(row) }
      }))
      : scene.bars.map(bar => {
        const horizontal = scene.orientation === "horizontal"
        return { id: bar.id, ...barShape(scene, bar),
          ...(scene.dataStates && Object.hasOwn(scene.dataStates, bar.id) && { dataState: scene.dataStates[bar.id] }),
          ...(bars && scene.dataStates?.[bar.id] === "pending" && { textureActive: bars.hasTexture(bar.id) }),
          ...(horizontal ? { baselineX: scene.baseline! } : { baseline: scene.baseline! }),
          value: bar.value, fingerprint: JSON.stringify(rows.get(bar.id)) }
      })
    if (!surface) {
      const layer = svg.querySelector<SVGSVGElement>('[data-layer="marks"]')!
      painter = animatedSvg(layer, targets, spec, linePaths(layer, scene))
    }
    animation.commit(targets, { initial, sourceChanged, reset })
  }
  return {
    /** The scene on screen. */
    scene() { return frame.scene },
    highlightSurface() {
      return { element: plot, tableFocus: table?.focus, highlightRows: table?.highlightRows, readMarks,
        markId(active: Element) {
          if (surface && active === plot) return keyboardOrigin ?? undefined
          return svg.contains(active) ? active.getAttribute("data-source-id") ?? undefined : undefined
        } }
    },
    inspection,
    /** Select the mark with this id, or clear the selection with null. Returns whether that mark is drawn. */
    select(id: string | null) {
      if (id === null) {
        if (selected !== null) choose(selected)
        return true
      }
      if (findRow(id) === undefined || !markBox(id)) return false
      if (id !== selected) choose(id)
      return true
    },
    /** What a brush is drawn on and reads: the plot's box and the chart's numeric axes. */
    brushSurface() {
      const { chart, orientation } = frame.scene
      return brush.surface(chart === "line" ? ["x", "y"] : orientation === "horizontal" ? ["x"] : ["y"])
    },
    /** Brushed parts of the plot in the units the marks are measured in, however large the page draws the chart. */
    brushRegions: brush.inUnits,
    focusMark(id: string, preview = true) {
      if (!readable) return false
      if (surface) {
        if (!surface.box(id)) return false
        input.useKeyboard()
        pointer = null
        // Prevent the native focus event from previewing the first point.
        focusControl(plot, false)
        keyboardOrigin = id
        if (preview) showPoint(id)
        else if (cursor !== null) hide()
        return true
      }
      const target = roving.marks().find(node => node.getAttribute("data-source-id") === id)
      if (!target) return false
      input.useKeyboard()
      focusControl(target, preview)
      if (preview) showTarget(target, null)
      return true
    },
    setMotion(controller?: AnimationController, next?: AnimationSpec) {
      painter?.dispose()
      painter = undefined
      paintLeaders()
      leaders.clear()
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
      annotations = next
    },
    readPlaced() { return annotationError ? undefined : annotations?.readPlaced() ?? [] },
    clearAnswers(repaint: boolean) {
      if (annotations?.setAnswers([]) && repaint) paintAnnotations()
    },
    paint(sample: AnimationFrame) {
      if (surface) surface.sample(sample, spec)
      else painter?.paint(sample)
      paintLeaders(sample)
      if (spec) {
        const message = animationStatus(sample, spec)
        if (motionStatus.textContent !== message) motionStatus.textContent = message
      }
      reposition()
      placeSelection()
    },
    motionError(error: unknown) {
      painter?.dispose()
      painter = undefined
      surface?.resetMotion()
      paintLeaders()
      reposition()
      motionStatus.textContent = error instanceof Error ? error.message : String(error)
    },
    update(next: StaticFrame, offered: number, reset = false, newStream = false) {
      const replacement = svgFor(doc, next, !!surface, readable)
      next = withSourceStates(next, replacement)
      annotations?.measure(replacement, next.scene)
      surface?.load(replacement, next.scene)
      if (semantics && readable) replacement.setAttribute("aria-description", keys)
      // Only after the engine accepted the replacement. No observer may
      // see a selection, cursor or tooltip inherited by an unrelated record.
      if (newStream) {
        if (svg.contains(doc.activeElement) || table?.element.contains(doc.activeElement)) {
          if (!surface) plot.tabIndex = -1
          plot.focus({ preventScroll: true })
        }
        clear()
        keyboardOrigin = null
        selected = null
        say("")
      }
      const focusedWidget = plot.contains(doc.activeElement) && doc.activeElement?.closest("[data-annotation-id]") ? doc.activeElement : null
      const activeId = svg.contains(doc.activeElement) ? doc.activeElement?.getAttribute("data-source-id") : null
      const shownId = mark?.getAttribute("data-source-id")
      const savedPointer = pointer
      const focusedId = surface ? cursor : activeId
      const announced = (reset && !pointer ? focusedId : null) ?? spokenId
      const previousReading = announced === undefined ? undefined : tooltipText(announced)
      frame = next
      rowIndices = undefined
      // A retained row can lose its mark when its value becomes missing.
      if (selected !== null && (findRow(selected) === undefined || next.scene.omissions.some(row => row.id === selected))) selected = null
      showRows()
      painter?.dispose()
      svg.replaceWith(replacement)
      svg = replacement
      if (foreground) {
        const nextForeground = splitForeground(svg)
        foreground.frame.replaceWith(nextForeground.frame)
        foreground = nextForeground
      }
      if (surface) {
        if (readable) plot.setAttribute("aria-label", next.scene.labels.title)
        surface.resize()
        if (keyboardOrigin !== null && !surface.box(keyboardOrigin)) keyboardOrigin = null
        if (cursor !== null && !surface.box(cursor)) showPoint(null)
        else if (pointer) showPoint(pointUnderPointer())
        else if (cursor !== null) showPoint(cursor, true)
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
          if (!mark) hide()
          else if (wording !== false) tooltip.show(reading(shownId, tooltipText(shownId) ?? ""), mark.getBoundingClientRect(), anchor, mark, shownId)
        }
        if (savedPointer) showTarget(hit(doc.elementFromPoint(savedPointer.x, savedPointer.y), savedPointer.x, savedPointer.y), savedPointer)
      }
      placeSelection()
      brush.placed()
      if (newStream) say("New stream loaded from a snapshot. Previous selections cleared.")
      // Retire an obsolete announcement silently during continuous ingestion.
      // On resume, tell the keyboard reader the changed value once.
      if (announced !== undefined) {
        const text = tooltipText(announced)
        if (text !== previousReading) {
          if (reset && text && !pointer && focusedId === announced) {
            say(reading(announced, text) + (selected === announced ? ", selected" : ""), announced)
          } else say("")
        }
      }
    },
    dispose() {
      runCleanup(() => painter?.dispose(), () => annotations?.dispose(), stopResize, () => stopDisplay.dispose(),
        () => brush.dispose(), () => spoken.remove(),
        () => annotationError?.remove(), () => ingestionStatus?.remove(),
        () => motionStatus.remove(), () => roving.dispose(), () => tooltip.dispose(), () => plot.remove(),
        () => table?.element.remove(), () => table?.controls?.remove(), () => table?.dispose())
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
  /** `false` shows no tooltip. A function words it; what it returns is shown as text. */
  tooltip?: false | ((reading: StaticReading) => string)
  /** Called with `state()` after the hovered, focused or selected mark, what is brushed, or the data, changed. */
  onChange?: (state: ChartState) => void
  /** Words for the ends of a brush on each axis, as its sliders read them out. A time axis reads as ISO times without one. */
  format?: { x?(value: number): string; y?(value: number): string }
}
export function mountChart(element: HTMLElement, request: Extract<ChartRequest, { chart: "line" }>, options?: MountOptions): MountedChart & { flush(): Promise<StaticFrame>; clear(): Promise<StaticFrame> }
export function mountChart(element: HTMLElement, request: ChartRequest, options?: MountOptions): MountedChart
export function mountChart(element: HTMLElement, request: ChartRequest, options: MountOptions = {}): MountedChart {
  return createStaticMount(element, request, options).handle
}

/** A request without the members a change set to undefined. */
function withoutAbsent(request: ChartRequest): ChartRequest {
  return Object.fromEntries(Object.entries(request).filter(([, value]) => value !== undefined)) as ChartRequest
}

/**
 * What a request's `mode` and `inline` ask of the host. A sparkline is a
 * shorthand: each member it sets gives way to the one the request states.
 * Returns the members it sets for the engine as well.
 */
function readSetting(request: Partial<Record<"mode" | "inline" | "plot" | "axes" | "legend" | "title" | "seriesLabel", unknown>>, wording: Behaviour["tooltip"]) {
  const { mode, inline: stated } = request
  if (mode !== undefined && mode !== "sparkline") throw new TypeError("Unknown mode " + String(mode))
  if (stated !== undefined && typeof stated !== "boolean") throw new TypeError("Expected inline to be a boolean")
  const sparkline = mode === "sparkline"
  const inline = stated ?? sparkline
  // A chart in a line of text is read, not explored, unless its host words a tooltip for it.
  const reading = !inline || typeof wording === "function"
  // What the request says of itself once the mode has had its say.
  const given = {
    ...(sparkline && request.plot === undefined && { plot: { ...sparklinePlot } }),
    ...(sparkline && request.axes === undefined && { axes: false }),
    ...(sparkline && request.legend === undefined && { legend: false })
  }
  const furniture = readFurniture({ ...request, ...given })
  // An inline chart's title is its name, not words above it.
  if (inline) furniture.title.draw = false
  const leftOut = ([!furniture.axes.x && !furniture.axes.y && "axes", furniture.legend === false && "legend", !furniture.title.draw && "title",
    inline && "table", !reading && "reading"]
    .filter(Boolean)) as ChartFit["leftOut"]
  const engine = { ...given, ...(inline && { title: { ...(furniture.title.text !== undefined && { text: furniture.title.text }), draw: false } }) }
  return { setting: { sparkline, inline, reading, leftOut } satisfies Setting, engine, furniture }
}

export function createStaticMount(element: HTMLElement, request: ChartRequest, options: MountOptions) {
  const { tooltip: wording, onChange } = options
  if (wording !== undefined && wording !== false && typeof wording !== "function") throw new TypeError("Expected tooltip to be false or a function")
  if (onChange !== undefined && typeof onChange !== "function") throw new TypeError("Expected onChange to be a function")
  const observations = chartObservations(onChange)
  // Counts the times the chart's data was replaced whole, for a reader paging through it.
  let generation = 0
  let geometryRevision = 0
  let pendingStyle = false
  let stopFit: (() => void) | undefined
  let available = 0
  let maxWidth = 0
  let measuredText: number | undefined
  function fit(feed: Awaited<ReturnType<typeof loadRowFeed>>, frame: StaticFrame) {
    if (!available || !maxWidth) return frame
    const space = Math.floor(available - feed.horizontalMargin!)
    // If the labels alone exceed the host, keep a readable plot and let CSS scale it.
    const width = space > 0 ? Math.min(maxWidth, space) : maxWidth
    const remeasure = measuredText === undefined
    measuredText ??= measureWords(element.ownerDocument, frame)
    return width === frame.scene.plot.width && !remeasure ? frame : feed.resizeWidth(width, measuredText)
  }
  function fitRequest(feed: Awaited<ReturnType<typeof loadRowFeed>>, input: ChartRequest, initial: StaticRequest) {
    if (input.fitWidth && !feed.canResize) throw new TypeError("fitWidth requires a responsive static host WASM build")
    const frame = feed.open(initial)
    stopFit?.()
    stopFit = undefined
    measuredText = undefined
    maxWidth = input.fitWidth ? frame.scene.plot.width : 0
    if (!maxWidth) return frame
    const measure = () => {
      const style = element.ownerDocument.defaultView!.getComputedStyle(element)
      return Math.max(0, element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
    }
    available = measure()
    stopFit = observePlotResize(element, () => {
      const width = measure()
      if (!active || !owner || !presentation || !width || width === available) return
      available = width
      if (animation?.paused) return
      const before = owner.push([])
      const after = fit(owner, before)
      if (after === before) return
      pendingStyle = true
      present(after, 0, true)
    })
    return fit(feed, frame)
  }
  let restoring = false
  function onInspect() {
    if (presentation && !restoring) observations.update(presentation.inspection())
  }
  function present(frame: StaticFrame, offered: number, reset = false, newStream = false) {
    const mounted = presentation!
    // Restoring focus can dispatch synchronous events. Publish the restored
    // marks, their current cells and the displayed revision together.
    restoring = true
    try { mounted.update(frame, offered, reset, newStream) }
    finally { restoring = false }
    presentedRevision = owner!.revision
    const restyled = pendingStyle
    pendingStyle = false
    if (restyled) geometryRevision++
    observations.update({ sourceRevision: presentedRevision, generation, ...mounted.inspection() })
    if (restyled) observations.geometryChanged()
  }
  let active = true
  let published = false
  let presentation: ReturnType<typeof display> | undefined
  let owner: Awaited<ReturnType<typeof loadRowFeed>> | undefined
  // The loaded feed, kept from before the chart is ready so a failed or early disposal releases it.
  let feed: Awaited<ReturnType<typeof loadRowFeed>> | undefined
  let annotationLayer: ReturnType<typeof staticAnnotations> | undefined
  let pendingOffered = 0
  let presentedRevision = 0
  let unpresentedCommits = 0
  // What the host was asked for, apart from what the current request asks for.
  let explicitAnimation = options.animation
  let spec = selectAnimation(explicitAnimation, request.animation, request.chart === "bar" && options.renderer !== "svg" ? request.styleRules : undefined)
  let source = options.animationSource
  let configKey = JSON.stringify(spec ?? false)
  // Resuming, replacing and disabling motion all publish the latest retained frame.
  function resumePresentation() {
    if (!owner || !presentation) return
    unpresentedCommits = 0
    const before = owner.push([])
    const frame = fit(owner, before)
    if (frame !== before) pendingStyle = true
    present(frame, pendingOffered, true)
    pendingOffered = 0
  }
  function attach() { return spec ? attachAnimation(element, spec, {
    source,
    paint: sample => presentation?.paint(sample),
    onResume: resumePresentation,
    onError: error => presentation?.motionError(error)
  }) : undefined }
  let animation = attach()
  function setAnimation(next?: AnimationSpec, wasm?: AnimationSource) {
    explicitAnimation = next
    next = selectAnimation(next, request.animation, request.chart === "bar" && options.renderer !== "svg" ? request.styleRules : undefined)
    const key = JSON.stringify(next ?? false)
    if (!active || (key === configKey && source === wasm)) return
    configKey = key
    animation?.dispose()
    spec = next
    source = wasm
    animation = attach()
    presentation?.setMotion(animation, spec)
    resumePresentation()
  }
  // Read now so that a refused mode or inline throws from the mount call, as a refused tooltip does.
  let setting = readSetting(request, wording).setting
  const fallback = options.fallbackElement
  const status = statusRegion(element.ownerDocument)
  status.say("Loading interactive chart…")
  element.append(status.element)

  /** Validate a request and split it into what the engine draws and what the host overlays. */
  function prepare(input: ChartRequest) {
    if ("rows" in input && "data" in input) throw new Error("Supply one dataset per chart")
    const { animation: _presentation, annotations, direction, mode: _mode, inline: _inline, fitWidth, ...stated } = input
    if (fitWidth !== undefined && typeof fitWidth !== "boolean") throw TypeError("fitWidth expects a boolean")
    if (direction !== undefined && (typeof direction !== "boolean" || input.chart !== "line"))
      throw new TypeError("Only line paths take a boolean direction cue")
    if (direction && input.chart === "line" && input.curve !== undefined && input.curve !== "linear")
      throw new TypeError("Direction cues require a linear path")
    const { setting, engine, furniture } = readSetting(input, wording)
    // A band axis has no span to brush, and a chart nobody points at has no brush at all.
    const asked = furniture.axes.brushes
    const numeric = input.chart === "line" ? ["x", "y"] : "orientation" in input && input.orientation === "horizontal" ? ["x"] : ["y"]
    for (const key of ["x", "y"] as const) if (asked[key] && !numeric.includes(key)) throw new TypeError("This chart has no numeric " + key + " axis to brush")
    if ((asked.x || asked.y) && (setting.inline || !setting.reading)) throw new TypeError("A chart in a line of text has no brush")
    const native = { ...stated, ...engine, ...(direction && { direction }) }
    const { data, ...config } = native as { data?: unknown; rows?: unknown }
    const initial = ("rows" in native ? native : { ...config, rows: data === undefined ? [] : data }) as StaticRequest
    if (initial.chart === "line" && annotations) {
      if (initial.forecastSteps !== undefined && (!Number.isInteger(initial.forecastSteps) || initial.forecastSteps < 1 || initial.forecastSteps > 256)) {
        throw new Error("Forecast steps must be an integer from 1 to 256")
      }
      for (const a of annotations) {
        if (initial.series && ["trend", "forecast", "anomaly-band", "envelope"].includes(a.type))
          throw new TypeError("Statistical annotations require a single series")
        if (a.type !== "forecast") continue
        const steps = a.steps ?? 5
        if (!Number.isInteger(steps) || steps < 1 || steps > 256) throw new Error("Forecast steps must be an integer from 1 to 256")
        initial.forecastSteps = Math.max(initial.forecastSteps ?? steps, steps)
      }
    }
    return { initial, annotations, direction, setting, furniture }
  }
  // The brushes the request's axes asked for, laid over the plot once it is drawn.
  let brushes: ReturnType<typeof requestBrushes> | undefined
  let brushKey: unknown
  function openBrushes({ axes }: Furniture) {
    const key = valueKey([axes.brushes, axes.labels])
    if (brushes && key === brushKey) return
    brushes?.dispose()
    brushes = undefined
    brushKey = key
    observations.update({ brushed: null, brushing: false })
    const time = request.chart === "line" && request.units?.x !== undefined
    const format = { x: options.format?.x ?? (time ? (value: number) => new Date(value).toISOString().replace(".000Z", "Z") : undefined), y: options.format?.y }
    brushes = requestBrushes(axes.brushes, axes.labels, format, () => presentation!.brushSurface(),
      (brushed, brushing) => { observations.update({ brushed, brushing }) })
  }

  const ready = (async () => {
    request = captureRequest(request)
    const first = prepare(request)
    const { annotations, direction } = first
    setting = first.setting
    // The code that draws a brush is fetched only for a request that asks for one.
    const [loaded, annotationModule] = await Promise.all([loadRowFeed(options.source),
      annotations?.length || direction ? import("./static-annotations.js") : undefined, loadBrushes(first.furniture.axes.brushes)])
    // The feed holds this chart's rows in the engine every chart shares, so it is let go of by name.
    if (!active) { loaded.dispose(); throw disposed() }
    feed = loaded
    const initial = first.initial
    const layer = annotationLayer = annotationModule?.staticAnnotations(element.ownerDocument, loaded.placeAnnotations, annotations ?? [], direction)
    const inspect = loaded.semanticScene
    const mounted = display(element, fitRequest(loaded, request, initial), animation, spec, layer,
      inspect && ((offset, limit) => unpresentedCommits ? undefined : inspect(offset, limit)), options.renderer !== "svg",
      { tooltip: wording, onInspect, observations, inline: setting.inline, reading: setting.reading })
    if (!active) { mounted.dispose(); throw disposed() }
    presentation = mounted
    try {
      mounted.initial()
      openBrushes(first.furniture)
    } catch (error) {
      if (presentation === mounted) {
        presentation = undefined
        mounted.dispose()
      }
      throw error
    }
    if (!active) throw disposed()
    owner = loaded
    observations.update({ sourceRevision: loaded.revision, generation })
    status.element.remove()
    if (fallback) fallback.hidden = true
    // Whatever went wrong after disposal, the caller disposed the chart.
  })().catch(error => { throw active ? error : disposed() })
  // Legacy callers may only use the cleanup function and its visible status.
  void ready.catch(error => {
    if (!active) return
    stopFit?.()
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
    const rows = feed
    owner = feed = undefined
    animation = undefined
    presentation = undefined
    runCleanup(() => stopFit?.(), () => brushes?.dispose(), () => motion?.dispose(), () => mounted?.dispose(), () => rows?.dispose(), () => observations.dispose(), () => status.element.remove(),
      () => { if (fallback) fallback.hidden = false },
      () => { if (notify) options.onChartChange?.(null) })
  }
  // Keep caller edits to a returned frame from changing the displayed contributor index.
  function publicFrame(frame: StaticFrame) {
    const first = frame.scene.rows[0]
    if (first && "barTrace" in first) return structuredClone(frame)
    if (frame.scene.chart !== "line") return frame
    const rows = frame.scene.rows.map(row => ({ ...row, ...("window" in row && row.window && { window: structuredClone(row.window) }) }))
    return { ...frame, scene: { ...frame.scene, rows } } as StaticFrame
  }
  async function change(batch: StaticRow[] | "flush" | "clear") {
    await ready
    if (!active || !owner || !presentation) throw disposed()
    const command = !Array.isArray(batch)
    const committed = command ? owner.lineCommand(batch) : owner.push(batch)
    // A read or push while paused must not consume a deferred resize.
    const frame = animation?.paused ? committed : fit(owner, committed)
    const offered = command ? 0 : batch.length
    if (batch === "clear") generation++
    if (offered || command) {
      presentation.clearAnswers(Boolean(animation?.paused))
      if (animation?.paused) {
        unpresentedCommits++
        pendingOffered += offered
        animation.noteActivity()
      } else {
        present(frame, offered)
      }
    }
    return publicFrame(frame)
  }
  // Each write sees the last accepted request, even if an earlier write
  // needed to load an overlay or was refused by the engine.
  let previous = Promise.resolve()
  function enqueue<T>(operation: () => Promise<T>) {
    const result = previous.then(operation)
    previous = result.then(() => {}, () => {})
    return result
  }
  async function push(input: StaticRow | StaticRow[]) {
    const rows = structuredClone(Array.isArray(input) ? input : [input])
    return enqueue(() => change(rows))
  }
  const diagnostics = () => [...(presentation?.scene().theme?.diagnostics ?? [])]
  /** Replace the theme and style rules, keeping the chart's rows. A member the change leaves out stays as it is. */
  async function restyle(change: { theme?: Theme; styleRules?: StyleRule[] }) {
    await ready
    if (!active || !owner || !presentation) throw disposed()
    const look = { theme: request.theme, styleRules: request.styleRules, ...change }
    const styled = owner.restyle(look)
    measuredText = undefined
    const frame = fit(owner, styled)
    pendingStyle = true
    // A paused animation presents the restyled frame when it resumes.
    if (animation?.paused) unpresentedCommits++
    else present(frame, 0, true)
    // The look is part of the request a later change is laid over.
    request = withoutAbsent({ ...request, ...look })
    acceptedKey = valueKey(request)
    return [...(frame.scene.theme?.diagnostics ?? [])]
  }
  // Only a successfully opened request can stand in for the current configuration.
  let acceptedKey = valueKey(request)
  async function applyRequest(next: ChartRequest, newStream: boolean) {
    if (!active || !owner || !presentation) throw disposed()
    if (next?.chart !== request.chart) throw new TypeError("A mounted chart keeps its type. Mount a new chart to change it")
    const { initial, annotations, direction, setting: nextSetting, furniture } = prepare(next)
    if (nextSetting.inline !== setting.inline) throw new TypeError("A mounted chart keeps its inline setting. Mount a new chart to change it")
    const annotationsChanged = direction !== request.direction || valueKey(annotations) !== valueKey(request.annotations)
    const module = annotationsChanged && (annotations?.length || direction) ? await import("./static-annotations.js") : undefined
    await loadBrushes(furniture.axes.brushes)
    if (!active || !owner || !presentation) throw disposed()
    if (newStream && animation?.paused) throw Error("Resume presentation before changing streams")
    // The engine keeps the open chart when it refuses the new one.
    const frame = fitRequest(owner, next, initial)
    request = next
    setting = nextSetting
    pendingOffered = 0
    generation++
    if (annotationsChanged) {
      annotationLayer = module?.staticAnnotations(element.ownerDocument, owner.placeAnnotations, annotations ?? [], direction)
      presentation.setAnnotations(annotationLayer)
    } else presentation.clearAnswers(false)
    // The request can carry its own animation, which the host's option overrides.
    setAnimation(explicitAnimation, source)
    // A paused animation presents the new request when it resumes.
    if (animation?.paused) unpresentedCommits++
    else {
      present(frame, 0, true, newStream)
    }
    openBrushes(furniture)
  }
  async function updateRequest(next: ChartRequest, replaceData: boolean | "new-stream" = false) {
    await ready
    if (!active) throw disposed()
    const key = valueKey(next)
    if (!replaceData && key === acceptedKey) return false
    await applyRequest(next, replaceData === "new-stream")
    acceptedKey = key
    return true
  }
  // Frameworks observe the promise to report a refusal once. Only identical
  // consecutive inputs share that result. A failed input never becomes data.
  let lastUpdate: { key: unknown; answer: Promise<ThemeDiagnostic[]> } | undefined
  function update(change: Partial<ChartRequest>): Promise<ThemeDiagnostic[]> {
    if (!active) return Promise.reject(disposed())
    if (!change || typeof change !== "object" || Array.isArray(change)) return Promise.reject(new TypeError("Expected the members to change as an object"))
    const key = valueKey(change)
    if (lastUpdate && key === lastUpdate.key) return lastUpdate.answer
    let captured: Partial<ChartRequest>
    try { captured = captureRequest(change) } catch (error) { return Promise.reject(error) }
    const answer = enqueue(async () => {
      const stated = Object.keys(captured)
      if (stated.length && stated.every(field => field === "theme" || field === "styleRules")) return restyle(captured)
      await updateRequest(changeRequest(request, captured))
      return diagnostics()
    })
    lastUpdate = { key, answer }
    return answer
  }
  function brush(next: Readonly<Record<string, readonly [number, number]>> | null) {
    if (!active) throw Error("Chart is disposed")
    if (!brushes) throw Error("Wait for the chart to be ready before brushing it")
    brushes.set(next as Parameters<typeof brushes.set>[0])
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
    const page = owner.semanticScene(offset, limit)
    if (page.sourceRevision !== null) {
      page.sourceGeneration = generation
      page.evidence.presentation = { geometry: "committed-target", presentedRevision, paused: Boolean(animation?.paused) }
    }
    return page
  }
  async function setAnswerAnnotations(notes: readonly AnswerCallout[], expectedRevision: number, expectedGeneration?: number) {
    if (!Array.isArray(notes) || notes.length > 2 || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        (expectedGeneration !== undefined && (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0)))
      throw new TypeError("Expected a chart revision, an optional generation and up to two answer callouts")
    const captured = Array.from(notes, note => {
      if (!note || note.type !== "callout" || typeof note.label !== "string" || typeof note.pointId !== "string")
        throw new TypeError("Expected a line or bar answer callout with a string point ID")
      return { type: "callout" as const, pointId: note.pointId, label: note.label }
    })
    await ready
    const module = captured.length && !annotationLayer ? await import("./static-annotations.js") : undefined
    if (!active || !owner || !presentation) throw disposed()
    // A new request restarts the revision count, so the number alone can
    // match an answer about the request it replaced.
    if (unpresentedCommits || owner.semanticScene?.(0, 1).sourceRevision !== expectedRevision ||
        (expectedGeneration !== undefined && expectedGeneration !== generation)) return false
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
  /** The sizes the marks are drawn at in the plot on screen. */
  function sizes(): ChartFit {
    const scene = presentation?.scene()
    const leftOut = [...setting.leftOut]
    if (!scene) return { box: [0, 0], used: { point: 0, stroke: 0 }, crowded: [], leftOut }
    const line = scene.theme?.marks.line
    return {
      box: [scene.plot.width, scene.plot.height],
      used: { point: scene.sizes?.pointRadius ?? line?.pointRadius ?? usual.pointRadius, stroke: scene.sizes?.lineWidth ?? line?.width ?? usual.width },
      crowded: [...(scene.sizes?.crowded ?? [])],
      leftOut
    }
  }
  function highlightSurface() {
    if (!presentation) throw Error("Wait for the chart to be ready before linking it")
    return { ...presentation.highlightSurface(), subscribeGeometry: observations.subscribeGeometry,
      brushRegions: () => presentation?.brushRegions(brushes?.regions() ?? []) ?? [],
      focusMark(id: string | number, preview?: boolean) { if (typeof id === "string") presentation?.focusMark(id, preview) } }
  }
  // Membership follows the displayed frame while a paused owner accepts later updates.
  function displayedContributors() {
    if (!presentation) return
    const { rows, chart } = presentation.scene()
    const sourceRevision = presentedRevision
    if (chart === "line") {
      // A window's own ID names no record, and neither does a generated arrival position.
      const marks = rows.map(row => ({ id: row.id, members: "window" in row && row.window ? row.window.sourceIds :
        "y" in row && row.y === null && request.chart === "line" && request.aggregate ? [] : [row.id] }))
      if (marks.some(({ members }) => !members || members.some(id => id.startsWith("@semiotic:line:")))) return
      return () => ({ sourceRevision, marks: marks.map(({ id, members }) => ({ id, members: [...members!] })) })
    }
    if (rows.length && !("barTrace" in rows[0])) return
    return () => ({
      sourceRevision,
      marks: rows.map(row => ({
        id: row.id, members: "barTrace" in row && row.barTrace ? row.barTrace.inputs.map(input => input.sourceId) : [],
      })),
    })
  }
  const focusMark = (id: string) => presentation?.focusMark(id) ?? false
  const select = (id: string | null) => presentation?.select(id) ?? false
  const state = () => observations.state()
  const subscribe = (listener: (state: ChartState) => void) => observations.subscribe(listener)
  const flush = () => enqueue(() => change("flush"))
  const clear = () => enqueue(() => change("clear"))
  const members = Object.assign(dispose, { dispose, push, focusMark, select, highlightSurface, brush, state, subscribe, update, ready, setAnimation, semanticScene, semanticFrames, setAnswerAnnotations, annotationScene },
    request.chart === "line" ? { flush, clear } : {})
  Object.defineProperty(members, "contributorFrame", { get: displayedContributors })
  Object.defineProperty(members, "animation", { get: () => animation })
  Object.defineProperty(members, "geometryRevision", { get: () => geometryRevision })
  Object.defineProperty(members, "sizes", { get: sizes, enumerable: true })
  const handle: MountedChart = members as typeof members & Pick<MountedChart, "sizes">
  void ready.then(() => {
    if (active) {
      published = true
      options.onChartChange?.(handle)
    }
  }, () => {})
  return { handle, enqueue, updateRequest, restyle, diagnostics, change }
}
