import { createTooltip } from "@semiotic-experiment/host-core/core/tooltip.js"
import type { MarkStamp } from "./input.js"
import type { HighlightSurface, LinkRow } from "@semiotic-experiment/host-core/core/keyed-table.js"
import { cursorIndex, navigationIntent, pointerMoved } from "@semiotic-experiment/host-core/core/keyboard.js"
import { statusRegion } from "@semiotic-experiment/host-core/core/status.js"
import { brushOverlay } from "@semiotic-experiment/host-core/core/brush-surface.js"
import * as brushEngine from "@semiotic-experiment/host-core/core/brush.js"
import { requestBrushes, withBrushes, type ReadAxes } from "@semiotic-experiment/host-core/core/furniture-request.js"
import { chartObservations, type ChartState, type ObservedMark } from "@semiotic-experiment/host-core/core/observations.js"
import { attachAnimation, type AnimationFrame, type AnimationSource, type AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { animationStatus } from "@semiotic-experiment/host-core/svg-marks.js"
import type { Plot, ScatterCommand, ScatterDelta, ScatterFit, ScatterFrame, ScatterHit, ScatterProject, ScatterScene, SourceId } from "./types.js"
import { scatterTable, indexScene } from "@semiotic-experiment/host-core/core/scatter-table.js"
import { sceneFromDelta } from "./delta.js"
import { validFullFrame, validRevision } from "./frame-policy.js"
import { scatterSurface } from "./surface.js"
import type { ScatterRenderer, ScatterSurface } from "./surface.js"
import { keyboardTarget, type AnswerCallout, type PlacedAnnotation, type PlacedAnnotationScene, type SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"

/** What a host is told about a point before it words the tooltip itself. */
export interface ScatterReading { id: string; cells: string[]; columns: string[]; text: string }
export type { ChartState, ObservedMark } from "@semiotic-experiment/host-core/core/observations.js"

const unseen = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0"

export interface ScatterMountOptions {
  /** `false` shows no tooltip. A function words it; what it returns is shown as text. */
  tooltip?: false | ((reading: ScatterReading) => string)
  /** Called with `state()` after the hovered, focused or selected point, what is brushed, or the data, changed. */
  onChange?: (state: ChartState) => void
  /** Words for the ends of a brush on each axis, as its sliders read them out. */
  format?: { x?(value: number): string, y?(value: number): string }
  renderer?: ScatterRenderer
  autoResize?: boolean
  animation?: AnimationSpec
  animationSource?: AnimationSource
  annotations?: (doc: Document) => {
    setAnswers?(notes: readonly AnswerCallout[]): void
    readPlaced?(): PlacedAnnotation[]
    paint(surface: SVGSVGElement | HTMLCanvasElement, scene: ScatterScene): void
    dispose(): void
  }
}

/** What the mount read from its request's `mode` and `inline`. */
interface ViewOptions extends ScatterMountOptions {
  /** The chart sits in a line of text: one image, with no data table. */
  inline?: boolean
  /** A reader can point at the chart or move through it with a keyboard. */
  reading?: boolean
  /** What the request or its mode left out. */
  leftOut?: ScatterFit["leftOut"]
  /** The brushes the request's axes asked for, and the labels that name them. */
  brushes?: ReadAxes["brushes"]
  labels?: ReadAxes["labels"]
}

/** DOM and hit testing are scoped to the last atomically published frame. */
export function createScatterView(container: HTMLElement, options: ViewOptions,
    onCommand: (command: ScatterCommand) => void | Promise<unknown>, onResume: () => void, hit?: ScatterHit,
    semantics?: (offset: number, limit: number) => SemanticScene | undefined | Promise<SemanticScene>) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const renderer = options.renderer ?? "canvas"
  const wording = options.tooltip
  if (wording !== undefined && wording !== false && typeof wording !== "function") throw new TypeError("Expected tooltip to be false or a function")
  if (options.onChange !== undefined && typeof options.onChange !== "function") throw new TypeError("Expected onChange to be a function")
  const observations = chartObservations(options.onChange)
  const annotations = options.annotations?.(doc)
  const listeners = new win.AbortController()
  const inline = options.inline === true, readable = options.reading !== false
  const leftOut = [...(options.leftOut ?? [])]
  // Phrasing elements, so that an inline chart may sit inside a paragraph.
  const root: HTMLElement = doc.createElement(inline ? "span" : "div")
  root.dataset.semioticScatter = ""
  if (inline) root.style.cssText = "display:inline-block;vertical-align:middle;max-width:100%"
  const plot: HTMLElement = doc.createElement(inline ? "span" : "div")
  plot.dataset.scatterPlot = ""
  plot.setAttribute("role", readable ? "group" : "img")
  if (readable) plot.tabIndex = 0
  plot.style.cssText = (inline ? "display:block;" : "") + "position:relative;width:fit-content;max-width:100%"
  // A themed chart's tooltip takes the theme's; any other keeps its own. A chart nobody can point at has none.
  const tooltip: Omit<ReturnType<typeof createTooltip>, "element"> & { element?: HTMLElement } = readable ? createTooltip(plot, {
    observations,
    idPrefix: "semiotic-scatter-tip-", layout: "white-space:pre-line;",
    plain: "background:white;color:#162936;border:1px solid #79909e;padding:4px 8px",
    // Escape with focus elsewhere closes the tooltip and leaves the selection.
    // A stationary pointer must not reopen it.
    onDismiss() { keyboardHover = true; hideTooltip() }
  }) : { visible: false, show() {}, hide() {}, reposition() {}, setTheme() {}, dispose() {} }
  // A chart in a line of text has no table under it.
  type Table = ReturnType<typeof scatterTable>
  const table: Pick<Table, "prepare" | "dispose" | "track" | "highlightRows"> &
    Partial<Pick<Table, "element" | "focus">> = inline
    ? { prepare: () => () => {}, track() {}, highlightRows() {}, dispose() {} } : scatterTable(doc, id => {
      if (!active() || !displayed || animation?.paused) return
      const source = displayed.sources.get(id)
      if (source === undefined) return
      dispatch({ op: "select", expectedRevision: presentedRevision, id: displayed.scene.selected === id ? null : source })
    }, id => displayed?.sources.get(id))
  const status = statusRegion(doc, inline ? "span" : "div")
  // The reading a keyboard reaches is spoken as well as shown.
  const spoken = doc.createElement(inline ? "span" : "div")
  spoken.setAttribute("role", "status")
  spoken.setAttribute("aria-live", "polite")
  spoken.dataset.reading = ""
  spoken.style.cssText = unseen
  root.append(plot)
  if (table.element) root.append(table.element)
  root.append(status.element)
  if (readable) root.append(spoken)
  function say(text: string) { if (spoken.textContent !== text) spoken.textContent = text }

  let disposed = false
  let committedRevision = 0
  let presentedRevision = 0
  let presentedMarks: MarkStamp = { generation: 0, revision: 0 }
  let presentationError: unknown = null
  let displayed: ReturnType<typeof indexScene<ScatterScene>> | undefined
  let surface: ScatterSurface | undefined
  let hasAnswer = false
  let focusAfterSelection: number | null = null
  // Hover can temporarily cover the reading while the plot still owns DOM focus.
  let keyboardCursor: number | null = null
  let keyboardHover = false
  let pointerPosition: { x: number, y: number } | undefined
  let observer: ResizeObserver | undefined
  let resolution: MediaQueryList | undefined
  let initialPlot: Plot | undefined
  let margin = 0
  let measuredWidth: number | undefined
  let resizeRequested = false
  let resizeFrame: number | undefined
  let resizeAttempt: { width: number, revision: number } | undefined

  const motionStatus = doc.createElement("div")
  motionStatus.dataset.animationStatus = ""
  motionStatus.setAttribute("role", "status")
  // A brush lies over the plot, above the drawing and under the tooltip.
  const brush = brushOverlay(plot, node => surface!.element.after(node), () => {
    if (!displayed) return undefined
    const { xDomain, yDomain, presentation: { viewport, plotRect, theme } } = displayed.scene
    return { viewport, plot: plotRect, x: xDomain, y: yDomain, accent: theme?.selection.color ?? "#121d28" }
  }, () => observations.geometryChanged())
  let painter: ReturnType<ScatterSurface["motion"]> | undefined
  let shownId: number | null = null
  let resetMotion = false
  let sourceChanged = false
  let spec = options.animation
  let source = options.animationSource
  let key = JSON.stringify(spec ?? false)
  function elementAtPointer(x: number, y: number) {
    const tree = plot.getRootNode()
    return (tree instanceof win!.ShadowRoot ? tree : doc).elementFromPoint(x, y)
  }
  // Exits can outlive several commits. Both painters read this map, and
  // the motion engine reports every live exit even on sparse frames.
  const outlines = new Map<string, [number, number][]>()
  let departing = new Set<string>()
  function clearOutlines() {
    outlines.clear()
    departing.clear()
  }
  function attach() { return spec ? attachAnimation(root, spec, {
    source,
    paint(frame: AnimationFrame) {
      if (departing.size) {
        const remaining = new Set<string>()
        for (const mark of frame.marks) if (mark.exiting && departing.delete(mark.id)) remaining.add(mark.id)
        for (const id of departing) outlines.delete(id)
        departing = remaining
      }
      painter?.paint(frame)
      const message = animationStatus(frame, spec!)
      if (motionStatus.textContent !== message) motionStatus.textContent = message
      if (shownId !== null && surface) {
        if (!keyboardHover && pointerPosition) {
          const { x, y } = pointerPosition
          const id = surface.hit(elementAtPointer(x, y), x, y)
          if (id === null) hideTooltip()
          else showTooltip(id)
        } else showTooltip(shownId)
      }
    },
    onResume() { resetMotion = true; onResume() },
    onError(error: unknown) {
      painter?.dispose()
      painter = undefined
      clearOutlines()
      motionStatus.textContent = error instanceof Error ? error.message : String(error)
    }
  }) : undefined }
  let animation = attach()
  function setAnimation(next?: AnimationSpec, wasm?: AnimationSource) {
    if (disposed) return
    const nextKey = JSON.stringify(next ?? false)
    if (nextKey === key && source === wasm) return
    key = nextKey
    animation?.dispose()
    painter?.dispose()
    painter = undefined
    clearOutlines()
    spec = next
    source = wasm
    animation = attach()
    motionStatus.textContent = ""
    if (animation) root.append(motionStatus)
    else motionStatus.remove()
    resetMotion = true
    if (displayed && presentedRevision === committedRevision && presentationError === null) animateScene(false)
    else if (displayed) onResume()
  }
  if (animation) root.append(motionStatus)
  function animateScene(initial: boolean) {
    if (!animation || !surface || !displayed) return
    const { scene, rows, sources } = displayed
    departing = new Set(outlines.keys())
    const targets = scene.marks.map(([id, x, y]) => {
      const row = rows.get(id)!
      const source = String(sources.get(id))
      departing.delete(source)
      if (row.vertices) outlines.set(source, row.vertices)
      else outlines.delete(source)
      const diameter = (row.radius ?? scene.presentation.legend.radius) * 2
      return { id: source, kind: "point" as const, x, y, width: diameter, height: diameter,
        group: row.category, value: row.y!, fingerprint: JSON.stringify([row.x, row.y, row.category, row.size, row.vertices]) }
    })
    painter = surface.motion(targets, spec!, outlines)
    animation.commit(targets, { initial, sourceChanged, reset: resetMotion })
    sourceChanged = false
    resetMotion = false
  }

  function active() {
    return !disposed && displayed !== undefined && (presentedRevision === committedRevision || animation?.paused === true) && presentationError === null
  }

  /** The picture can be read while a newer one is on its way. Only `active` may change the data or the selection. */
  function legible() {
    return !disposed && displayed !== undefined && presentationError === null
  }

  function hideTooltip() {
    if (keyboardHover) keyboardCursor = null
    shownId = null
    tooltip.hide()
    say("")
    announce()
  }

  /** A point as a listener reads it: its source ID and its table cells. */
  function observedMark(id: number | null): ObservedMark | null {
    if (id === null || !displayed) return null
    const row = displayed.rows.get(id), source = displayed.sources.get(id)
    if (!row || source === undefined) return null
    const { columns } = displayed.scene.presentation.accessibility.table
    return { id: String(source), ...(typeof source === "number" && { sourceId: source }), cells: columns.map(column => String((column.field === "id" ? source : row[column.field]) ?? "Missing")) }
  }

  /** Tell the listeners which point is hovered, focused and selected, and which revision is shown. */
  function announce() {
    if (disposed) return
    table.track(displayed?.scene.selected ?? null, shownId)
    const shown = observedMark(shownId)
    observations.update({ generation: presentedMarks.generation, sourceRevision: presentedRevision, hovered: keyboardHover ? null : shown,
      focused: keyboardHover ? shown : null, selected: observedMark(displayed?.scene.selected ?? null) })
  }

  function fail(error: unknown) {
    if (disposed) return
    hideTooltip()
    focusAfterSelection = null
    presentationError = error
    status.say("Showing revision " + presentedRevision + ". Revision " + committedRevision + " could not be displayed.")
  }

  function dispatch(command: ScatterCommand) {
    try {
      const pending = onCommand(command)
      pending?.catch(fail)
    } catch (error) {
      fail(error)
    }
  }

  function handleFor(source: SourceId) {
    if (displayed) for (const handle of displayed.scene.presentation.accessibility.navigation)
      if (displayed.sources.get(handle) === source) return handle
  }

  function showTooltip(id: number) {
    if (!displayed || !surface) return
    const row = displayed.rows.get(id)
    const rect = surface.bounds(id)
    if (!row || !rect) { hideTooltip(); return }
    shownId = id
    if (keyboardHover) keyboardCursor = id
    const { axes, accessibility, size } = displayed.scene.presentation
    let text = [String(displayed.sources.get(id)), axes.x.label + ": " + row.x, axes.y.label + ": " + row.y, ...(row.category == null ? [] : [row.category]),
      ...(size ? [size.label + ": " + (row.size ?? "Missing")] : []),
      ...(row.coincident ? ["Other points at these coordinates: " + row.coincident] : [])].join("\n")
    if (typeof wording === "function") {
      const mark = observedMark(id)!
      text = String(wording({ ...mark, columns: accessibility.table.columns.map(column => column.label), text }))
    }
    if (wording === false) tooltip.hide()
    else tooltip.show(text, rect, undefined, plot, displayed.sources.get(id))
    // A pointer reads the tooltip it is over; a keyboard is told.
    say(keyboardHover ? text.replaceAll("\n", ", ") : "")
    announce()
  }

  function select(id: number | null) {
    if (!active() || !displayed) return
    if (animation?.paused) {
      if (id === null) hideTooltip()
      else showTooltip(id)
      return
    }
    if (displayed.scene.selected === id) {
      if (id !== null) showTooltip(id)
      return
    }
    const source = id === null ? null : displayed.sources.get(id)
    if (source === undefined) return
    focusAfterSelection = id
    dispatch({ op: "select", expectedRevision: presentedRevision, id: source })
  }

  function onKey(event: KeyboardEvent) {
    const intent = navigationIntent(event)
    if (!active() || !displayed || !intent) return
    const ids = displayed.scene.presentation.accessibility.navigation
    // Restoring a reading moves focus independently of the committed selection.
    const origin = (animation?.paused ? shownId : keyboardCursor) ?? displayed.scene.selected
    if (intent.kind === "axis" && semantics && presentedRevision === committedRevision) {
      const revision = presentedRevision
      const rowIndex = origin === null ? -1 : displayed.scene.rows.findIndex(row => row.id === origin)
      const page = semantics(Math.max(0, rowIndex), 1)
      if (page) {
        event.preventDefault()
        keyboardHover = true
        const apply = (result: SemanticScene) => {
          if (!active() || result.sourceRevision !== revision || presentedRevision !== revision || committedRevision !== revision) return
          const target = keyboardTarget(event.key, true, result, rowIndex < 0 ? undefined : result.table.rows[0])
          if (target != null) select(displayed!.scene.rows[target].id)
        }
        if (page instanceof Promise) void page.then(apply, error => { if (active()) fail(error) })
        else apply(page)
        return
      }
    }
    event.preventDefault()
    keyboardHover = true
    if (intent.kind === "dismiss") {
      focusAfterSelection = null
      hideTooltip()
      select(null)
      return
    }
    // Without the axis reader, Shift and an arrow move in reading order.
    const step = intent.kind === "axis"
      ? { kind: intent.key === "ArrowRight" || intent.key === "ArrowDown" ? "next" as const : "previous" as const } : intent
    const index = cursorIndex(step, origin === null ? -1 : ids.indexOf(origin), ids.length)
    if (index !== null) select(ids[index])
  }

  function resizeToContainer() {
    if (animation?.paused || !resizeRequested || !active() || !displayed || !initialPlot || !measuredWidth) return
    const width = Math.max(1, Math.round(measuredWidth - margin))
    const height = Math.max(1, Math.round(width / initialPlot.width * initialPlot.height))
    if (displayed.scene.plot.width === width && displayed.scene.plot.height === height) {
      resizeRequested = false
      return
    }
    if (resizeAttempt?.revision === presentedRevision && resizeAttempt.width === width) return
    resizeAttempt = { width, revision: presentedRevision }
    dispatch({ op: "resizeViewport", expectedRevision: presentedRevision, plot: { width, height } })
  }

  // Reading a new content width is safe during ResizeObserver delivery. Defer
  // the resulting chart layout so it cannot resize the observed box in that pass.
  function scheduleResize() {
    if (disposed || !resizeRequested || resizeFrame !== undefined) return
    resizeFrame = win!.requestAnimationFrame(() => {
      resizeFrame = undefined
      resizeToContainer()
    })
  }

  function watchResolution() {
    if (renderer !== "canvas" || !win || disposed) return
    resolution = win.matchMedia("(resolution: " + win.devicePixelRatio + "dppx)")
    resolution.addEventListener("change", onResolution, { once: true })
  }

  function onResolution() {
    if (disposed || !surface || !displayed) return
    if (animation?.paused) { watchResolution(); return }
    try {
      const next = scatterSurface(doc, { scene: displayed.scene, svg: "" }, renderer, hit)
      painter?.dispose()
      surface.element.replaceWith(next.element)
      surface = next
      animateScene(false)
      annotations?.paint(next.element, displayed.scene)
      const id = keyboardReading()
      if (id !== null) showTooltip(id)
      else hideTooltip()
    } catch (error) {
      fail(error)
    }
    watchResolution()
  }

  // A resize can arrive just after an arrow press. Keep a live keyboard
  // reading on the old surface until we can anchor it to the new one.
  // Blur, Escape and pointer input can still dismiss it during a worker turn.
  function keyboardReading() {
    return keyboardHover && plot.matches(":focus") ? shownId : null
  }

  function commit(revision: number, dataChanged = true) {
    if (disposed) return
    if (!validRevision(revision) || revision < committedRevision) throw new Error("Expected a current unsigned scatter revision")
    committedRevision = revision
    if (hasAnswer && presentedRevision !== revision && annotations?.setAnswers && surface && displayed) {
      hasAnswer = false
      annotations.setAnswers([])
      try { annotations.paint(surface.element, displayed.scene) } catch (error) { fail(error) }
    }
    if (dataChanged && animation) {
      if (animation.paused) animation.noteActivity()
      else sourceChanged = true
    }
    if (revision !== presentedRevision && !animation?.paused && (dataChanged || keyboardReading() === null)) {
      keyboardCursor = null
      hideTooltip()
    }
  }

  function presentInitial(frame: ScatterFrame) {
    if (!validFullFrame(frame.scene.sourceRevision, frame.scene.sceneRevision)) {
      throw new Error("Invalid initial scatter frame revision")
    }
    commit(frame.scene.sourceRevision)
    present(frame)
    openBrushes()
  }
  // The brushes the request's axes asked for, laid over the plot once it is drawn.
  // A scatterplot mounts in one step, so it carries the code that draws a brush with it.
  let brushes: ReturnType<typeof requestBrushes> | undefined
  function openBrushes() {
    if (brushes || disposed || !surface) return
    withBrushes(brushEngine)
    brushes = requestBrushes(options.brushes ?? {}, options.labels ?? {}, options.format ?? {}, () => brush.surface(["x", "y"]),
      (brushed, brushing) => { observations.update({ brushed, brushing }) })
  }

  function present({ scene, svg }: ScatterFrame, stamp = presentedMarks) {
    if (disposed) return
    if (!validFullFrame(scene.sourceRevision, scene.sceneRevision) || scene.sceneRevision !== committedRevision) {
      throw new Error("The semantic scene must describe the committed revision")
    }
    const next = scatterSurface(doc, { scene, svg }, renderer, hit)
    const view = indexScene(scene)
    const updateTable = table.prepare(view)
    const reading = nextReading(scene, stamp)
    hideTooltip()
    tooltip.setTheme(scene.presentation.theme)
    painter?.dispose()
    if (surface) surface.element.replaceWith(next.element)
    else {
      plot.append(next.element)
      if (tooltip.element) plot.append(tooltip.element)
    }
    updateTable()
    name(scene)
    status.clear()
    const initial = !displayed
    surface = next
    displayed = view
    presentedMarks = stamp
    presentedRevision = scene.sceneRevision
    presentationError = null
    if (!initialPlot) {
      initialPlot = scene.plot
      margin = scene.presentation.viewport.width - scene.plot.width
      if (options.autoResize) {
        observer = new win!.ResizeObserver(entries => {
          const width = entries[0]?.contentRect.width
          if (disposed || width === measuredWidth) return
          measuredWidth = width
          resizeRequested = true
          scheduleResize()
        })
        observer.observe(container)
      }
      container.append(root)
      watchResolution()
    }
    animateScene(initial)
    annotations?.paint(next.element, scene)
    finishPresentation(reading)
  }

  function nextReading(scene: ScatterScene, stamp: MarkStamp) {
    if (stamp.generation !== presentedMarks.generation) return null
    if (focusAfterSelection !== null && focusAfterSelection === scene.selected) return focusAfterSelection
    if (!displayed || scene.selected !== displayed.scene.selected) return null
    const old = displayed.scene.plot
    return scene.plot.width !== old.width || scene.plot.height !== old.height ? keyboardReading() : null
  }

  function finishPresentation(reading: number | null) {
    focusAfterSelection = null
    brush.placed()
    if (reading !== null) showTooltip(reading)
    announce()
    scheduleResize()
  }

  /** The plot's name: its title, and for a chart in a line of text its one-line summary too. */
  function name(scene: ScatterScene) {
    const { title, evidence } = scene.presentation
    const summary = evidence.drawn + " of " + evidence.retained + " records plotted. " + evidence.omitted + " omitted"
    const keys = readable ? "Use arrow keys to select a point. Shift and an arrow follow a plot axis." : ""
    const named = inline ? [title, summary, keys].filter(Boolean).join(". ") : title + ". " + keys
    if (plot.getAttribute("aria-label") !== named) plot.setAttribute("aria-label", named)
  }

  function presentDelta(delta: ScatterDelta, project?: ScatterProject, chrome?: string, stamp = presentedMarks) {
    if (disposed) return
    if (!displayed || !surface || delta.revision !== committedRevision) throw new Error("Unexpected scatter delta revision")
    const prior = displayed
    const scene = sceneFromDelta(prior.scene, prior.rows, delta, project)
    const updateTable = table.prepare({ scene, rows: prior.rows, sources: prior.sources }, delta)
    const reading = nextReading(scene, stamp)
    if (reading === null && shownId !== null) hideTooltip()
    painter?.dispose()
    const next = surface.patch(scene, delta, chrome)
    if (next !== surface) surface.element.replaceWith(next.element)
    updateTable()
    for (let i = 0; i < delta.dropRows; i++) {
      const id = prior.scene.rows[i].id
      prior.rows.delete(id)
      prior.sources.delete(id)
    }
    for (const row of delta.rows) prior.rows.set(row.id, row)
    for (const [id, source] of delta.sourceMap) prior.sources.set(id, source)
    surface = next
    displayed = { scene, rows: prior.rows, sources: prior.sources }
    presentedMarks = stamp
    presentedRevision = scene.sceneRevision
    presentationError = null
    status.clear()
    if (inline) name(scene)
    animateScene(false)
    annotations?.paint(next.element, scene)
    finishPresentation(reading)
  }

  function pointerMove(event: PointerEvent) {
    // Replacing an SVG under a stationary cursor can generate new boundary
    // events. Keep keyboard selection/dismissal until the pointer really moves.
    if (keyboardHover) {
      if (!pointerMoved(event, pointerPosition)) return
      keyboardHover = false
    }
    pointerPosition = { x: event.clientX, y: event.clientY }
    // A replaced surface can report its parent as the pointerover target.
    const target = event.type === "pointerover" && event.target === plot
      ? elementAtPointer(event.clientX, event.clientY) : event.target
    const id = legible() && surface ? surface.hit(target, event.clientX, event.clientY) : null
    if (id !== null) showTooltip(id)
    else hideTooltip()
  }
  const events = { signal: listeners.signal }
  // A chart nobody reads answers no pointer or keyboard.
  if (readable) listen()
  function listen() {
    plot.addEventListener("pointerover", pointerMove, events)
    plot.addEventListener("pointermove", pointerMove, events)
    // Replacing the hovered surface on selection can skip pointerout in WebKit.
    // The next boundary event still reaches the document.
    doc.addEventListener("pointerover", () => {
      if (shownId !== null && !keyboardHover && !plot.matches(":hover")) hideTooltip()
    }, { capture: true, signal: listeners.signal })
    plot.addEventListener("pointerout", event => {
      if (keyboardHover) {
        // A replacement can put a new canvas under a stationary pointer.
        // WebKit then sends out, over and move at the same coordinates.
        // Remember the outgoing position even on a keyboard-only mount.
        pointerPosition ??= { x: event.clientX, y: event.clientY }
        if (event.clientX === pointerPosition.x && event.clientY === pointerPosition.y) return
        keyboardHover = false
      }
      hideTooltip()
    }, events)
    plot.addEventListener("pointercancel", hideTooltip, events)
    plot.addEventListener("blur", () => { keyboardCursor = null; hideTooltip() }, events)
    plot.addEventListener("click", event => {
      keyboardCursor = null
      keyboardHover = false
      pointerPosition = { x: event.clientX, y: event.clientY }
      const id = active() && surface ? surface.hit(event.target, event.clientX, event.clientY) : null
      if (id !== null) {
        plot.focus({ preventScroll: true })
        select(id)
      }
    }, events)
    plot.addEventListener("keydown", onKey, events)
  }

  return {
    renderer,
    get committedRevision() { return committedRevision },
    get presentedRevision() { return presentedRevision },
    get presentationError() { return presentationError },
    get animation() { return animation },
    setAnimation, commit, presentInitial, present, presentDelta, fail,
    /** What the reader is doing: the hovered, focused and selected points. The record is frozen. */
    state() { return observations.state() },
    highlightSurface(): HighlightSurface {
      return {
        element: plot, tableFocus: table.focus,
        markId(active) {
          return active === plot && keyboardCursor !== null ? displayed?.sources.get(keyboardCursor) : undefined
        },
        focusMark(source) {
          if (!readable || !active()) return
          const handle = handleFor(source)
          if (handle === undefined || !surface?.bounds(handle)) return
          plot.focus({ preventScroll: true })
          keyboardHover = true
          showTooltip(handle)
        },
        highlightRows: (next, token) => table.highlightRows(next, token, id => displayed?.sources.get(id)),
        markRevision: () => presentedMarks.revision,
        brushRegions: () => brush.inUnits(brushes?.regions() ?? []),
        readMarks() {
          if (!displayed) throw Error("Wait for the scatterplot to be presented")
          const { scene, sources } = displayed
          const { viewport, plotRect, legend, size } = scene.presentation
          // The marks and retained rows share painter order. Skip omissions
          // in one pass, without building navigation for each semantic page.
          function* rows(): Iterable<LinkRow> {
            let next = 0
            for (const [rowIndex, row] of scene.rows.entries()) {
              const mark = scene.marks[next]
              if (!mark || mark[0] !== row.id) continue
              next++
              const category = row.category === undefined ? {} : { category: row.category }
              yield {
                id: sources.get(row.id)!, rowIndex, cells: [row.x, row.y],
                shape: { kind: "point", x: mark[1], y: mark[2], radius: row.radius ?? legend.radius },
                ...(size ? { details: { ...category, size: row.size ?? null, sizeLabel: size.label, coincident: row.coincident ?? null } }
                  : row.category === undefined ? {} : { details: { category: row.category } }),
              }
            }
          }
          return { evidence: { ...viewport, plot: plotRect }, rows: rows() }
        },
      }
    },
    /** Hear every later change of `state()`. Returns the function that stops it. */
    subscribe(listener: (state: ChartState) => void) { return observations.subscribe(listener) },
    /**
     * Set what is brushed, or clear the brush with null. Each key is an axis
     * whose request asked for a brush; the two axes of a rectangle are given
     * together. Throws until the chart is ready, and on a chart with no brush.
     */
    brush(next: Readonly<Record<string, readonly [number, number]>> | null) {
      if (disposed) throw Error("Chart is disposed")
      if (!brushes) throw Error("Wait for the chart to be ready before brushing it")
      brushes.set(next as Parameters<typeof brushes.set>[0])
    },
    /**
     * Select the point with this source ID, or clear the selection with null.
     * The engine owns the selection, so `state().selected` follows once the
     * chart has presented it. Returns whether the request was sent: false for
     * a point that is not drawn, and while the chart cannot take a command.
     */
    select(source: SourceId | null) {
      if (!active() || !displayed || animation?.paused) return false
      let id: SourceId | null = null
      if (source !== null) {
        if (handleFor(source) === undefined) return false
        id = source
      }
      dispatch({ op: "select", expectedRevision: presentedRevision, id })
      return true
    },
    annotationScene(): PlacedAnnotationScene {
      if (disposed) throw new DOMException("The scatterplot has been disposed", "InvalidStateError")
      const readable = displayed && presentationError === null && annotations?.readPlaced
      return { scope: "placed-overlay", status: readable ? "available" : "unavailable",
        sourceRevision: displayed ? committedRevision : null, presentedRevision: displayed ? presentedRevision : null,
        paused: Boolean(animation?.paused), annotations: readable ? annotations!.readPlaced!() : [] }
    },
    /** A scatter revision is never reused, so it identifies the data on its own. `expectedGeneration` is checked when given, as on every other chart. */
    async setAnswerAnnotations(notes: readonly AnswerCallout[], expectedRevision: number, expectedGeneration?: number) {
      if (!Array.isArray(notes) || notes.length > 2 || !validRevision(expectedRevision) ||
          (expectedGeneration !== undefined && !validRevision(expectedGeneration))) {
        throw new TypeError("Expected a scatter revision, an optional generation and up to two answer callouts")
      }
      const callouts = Array.from(notes, note => {
        if (!note || note.type !== "callout" || typeof note.label !== "string" ||
            (typeof note.pointId !== "string" && !validRevision(note.pointId))) {
          throw new TypeError("Expected a scatter answer callout with a source point ID")
        }
        return { type: "callout" as const, pointId: note.pointId, label: note.label }
      })
      if (!active() || !displayed || !surface || !annotations?.setAnswers ||
          expectedRevision !== committedRevision || expectedRevision !== presentedRevision ||
          (expectedGeneration !== undefined && expectedGeneration !== observations.state().generation)) return false
      annotations.setAnswers(callouts)
      hasAnswer = callouts.length > 0
      annotations.paint(surface.element, displayed.scene)
      return true
    },
    retryResize() {
      resizeAttempt = undefined
      scheduleResize()
    },
    /** The sizes the points are drawn at in the plot shown, and what the request or its mode left out. */
    fit(): ScatterFit {
      const shown = displayed?.scene
      if (!shown) return { box: [0, 0], used: { point: 0, selection: 0 }, crowded: [], leftOut: [...leftOut] }
      const { legend, sizes, theme } = shown.presentation
      return { box: [shown.plot.width, shown.plot.height],
        used: { point: shown.presentation.size?.range[1] ?? legend.radius, selection: sizes?.selectionWidth ?? theme?.selection.strokeWidth ?? 2 },
        crowded: [...(sizes?.crowded ?? [])], leftOut: [...leftOut] }
    },
    snapshot() {
      if (disposed || !displayed) throw new DOMException("No live scatterplot is displayed", "InvalidStateError")
      return structuredClone(displayed.scene)
    },
    dispose() {
      if (disposed) return
      disposed = true
      observations.dispose()
      animation?.dispose()
      painter?.dispose()
      clearOutlines()
      annotations?.dispose()
      listeners.abort()
      brushes?.dispose()
      brush.dispose()
      observer?.disconnect()
      if (resizeFrame !== undefined) win!.cancelAnimationFrame(resizeFrame)
      resolution?.removeEventListener("change", onResolution)
      surface = undefined
      displayed = undefined
      presentationError = null
      tooltip.dispose()
      root.remove()
      plot.replaceChildren()
      table.dispose()
    }
  }
}
