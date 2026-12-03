import { positionBeside } from "./beside.js"
import { attachAnimation, type AnimationFrame, type AnimationSource, type AnimationSpec } from "./animation.js"
import { animationStatus } from "./svg-marks.js"
import type { Plot, ScatterCommand, ScatterDelta, ScatterFrame, ScatterHit, ScatterProject, ScatterScene } from "./types.js"
import { scatterTable, indexScene, TABLE_PAGE_SIZE } from "./table.js"
import { sceneFromDelta } from "./delta.js"
import { validFullFrame, validRevision } from "./frame-policy.js"
import { scatterSurface } from "./surface.js"
import type { ScatterRenderer, ScatterSurface } from "./surface.js"
import { keyboardTarget, type AnswerCallout, type PlacedAnnotation, type PlacedAnnotationScene, type SemanticScene } from "./semantic.js"

export interface ScatterMountOptions {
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

let tooltipSequence = 0
/** DOM and hit testing are scoped to the last atomically published frame. */
export function createScatterView(container: HTMLElement, options: ScatterMountOptions,
    onCommand: (command: ScatterCommand) => void | Promise<unknown>, onResume: () => void, hit?: ScatterHit,
    semantics?: (offset: number, limit: number) => SemanticScene | undefined | Promise<SemanticScene>) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const renderer = options.renderer ?? "svg"
  const annotations = options.annotations?.(doc)
  const listeners = new win.AbortController()
  const root = doc.createElement("div")
  root.dataset.semioticScatter = ""
  const plot = doc.createElement("div")
  plot.dataset.scatterPlot = ""
  plot.setAttribute("role", "group")
  plot.tabIndex = 0
  plot.style.cssText = "position:relative;width:fit-content;max-width:100%"
  const tooltip = doc.createElement("div")
  do {
    tooltip.id = "semiotic-scatter-tip-" + ++tooltipSequence
  } while (doc.getElementById(tooltip.id))
  tooltip.setAttribute("role", "tooltip")
  tooltip.hidden = true
  tooltip.style.cssText = "position:absolute;pointer-events:none;box-sizing:border-box;width:max-content;max-width:100%;overflow-wrap:anywhere;white-space:pre-line;background:white;color:#162936;border:1px solid #79909e;padding:4px 8px"
  const table = scatterTable(doc)
  const status = doc.createElement("div")
  status.setAttribute("role", "status")
  root.append(plot, table.element, status)

  let disposed = false
  let committedRevision = 0
  let presentedRevision = 0
  let presentationError: unknown = null
  let displayed: ReturnType<typeof indexScene<ScatterScene>> | undefined
  let surface: ScatterSurface | undefined
  let hasAnswer = false
  let focusAfterSelection: number | null = null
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
  let painter: ReturnType<ScatterSurface["motion"]> | undefined
  let shownId: number | null = null
  let resetMotion = false
  let sourceChanged = false
  let spec = options.animation
  let source = options.animationSource
  let key = JSON.stringify(spec ?? false)
  function attach() { return spec ? attachAnimation(root, spec, {
    source,
    paint(frame: AnimationFrame) {
      painter?.paint(frame)
      const message = animationStatus(frame, spec!)
      if (motionStatus.textContent !== message) motionStatus.textContent = message
      if (shownId !== null && surface) {
        if (!keyboardHover && pointerPosition) {
          const { x, y } = pointerPosition
          const id = surface.hit(doc.elementFromPoint(x, y), x, y)
          if (id === null) hideTooltip()
          else showTooltip(id)
        } else showTooltip(shownId)
      }
    },
    onResume() { resetMotion = true; onResume() },
    onError(error: unknown) {
      painter?.dispose()
      painter = undefined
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
    const diameter = scene.presentation.legend.radius * 2
    const targets = scene.marks.map(([id, x, y]) => {
      const row = rows.get(id)!
      return { id: String(sources.get(id)), kind: "point" as const, x, y, width: diameter, height: diameter,
        group: row.category, value: row.y!, fingerprint: JSON.stringify([row.x, row.y, row.category]) }
    })
    painter = surface.motion(targets, spec!)
    animation.commit(targets, { initial, sourceChanged, reset: resetMotion })
    sourceChanged = false
    resetMotion = false
  }

  function active() {
    return !disposed && displayed !== undefined && (presentedRevision === committedRevision || animation?.paused === true) && presentationError === null
  }

  function hideTooltip() {
    shownId = null
    tooltip.hidden = true
    tooltip.textContent = ""
    plot.removeAttribute("aria-describedby")
  }

  function fail(error: unknown) {
    if (disposed) return
    hideTooltip()
    focusAfterSelection = null
    presentationError = error
    status.textContent = "Showing revision " + presentedRevision + ". Revision " + committedRevision + " could not be displayed."
  }

  function dispatch(command: ScatterCommand) {
    try {
      const pending = onCommand(command)
      pending?.catch(fail)
    } catch (error) {
      fail(error)
    }
  }

  function showTooltip(id: number) {
    if (!displayed || !surface) return
    const row = displayed.rows.get(id)
    const rect = surface.bounds(id)
    if (!row || !rect) { hideTooltip(); return }
    shownId = id
    const { axes } = displayed.scene.presentation
    tooltip.textContent = [String(displayed.sources.get(id)), axes.x.label + ": " + row.x, axes.y.label + ": " + row.y, ...(row.category == null ? [] : [row.category])].join("\n")
    tooltip.hidden = false
    plot.setAttribute("aria-describedby", tooltip.id)
    positionBeside(plot, tooltip, rect)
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
    if (!active() || !displayed || event.altKey || event.ctrlKey || event.metaKey) return
    const ids = displayed.scene.presentation.accessibility.navigation
    const selected = animation?.paused && shownId !== null ? shownId : displayed.scene.selected
    if (event.shiftKey && semantics && /^Arrow(Left|Right|Up|Down)$/.test(event.key) && presentedRevision === committedRevision) {
      const revision = presentedRevision
      const rowIndex = selected === null ? -1 : displayed.scene.rows.findIndex(row => row.id === selected)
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
    const current = selected === null ? -1 : ids.indexOf(selected)
    let index: number
    switch (event.key) {
      case "Escape":
        event.preventDefault()
        keyboardHover = true
        focusAfterSelection = null
        hideTooltip()
        select(null)
        return
      case "Home":
        index = 0
        break
      case "End":
        index = ids.length - 1
        break
      case "ArrowDown":
      case "ArrowRight":
        index = Math.min(current + 1, ids.length - 1)
        break
      case "ArrowUp":
      case "ArrowLeft":
        index = current < 0 ? ids.length - 1 : Math.max(0, current - 1)
        break
      default: return
    }
    event.preventDefault()
    keyboardHover = true
    if (ids[index] !== undefined) select(ids[index])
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
      hideTooltip()
    } catch (error) {
      fail(error)
    }
    watchResolution()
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
    if (revision !== presentedRevision && !animation?.paused) hideTooltip()
  }

  function presentInitial(frame: ScatterFrame) {
    if (!validFullFrame(frame.scene.sourceRevision, frame.scene.sceneRevision)) {
      throw new Error("Invalid initial scatter frame revision")
    }
    commit(frame.scene.sourceRevision)
    present(frame)
  }

  function present({ scene, svg }: ScatterFrame) {
    if (disposed) return
    if (!validFullFrame(scene.sourceRevision, scene.sceneRevision) || scene.sceneRevision !== committedRevision) {
      throw new Error("The semantic scene must describe the committed revision")
    }
    const next = scatterSurface(doc, { scene, svg }, renderer, hit)
    const view = indexScene(scene)
    const updateTable = table.prepare(view, displayed)
    hideTooltip()
    painter?.dispose()
    plot.replaceChildren(next.element, tooltip)
    updateTable()
    plot.setAttribute("aria-label", scene.presentation.title + ". Use arrow keys to select a point. Shift and an arrow follow a plot axis.")
    status.textContent = ""
    const initial = !displayed
    surface = next
    displayed = view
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
    if (focusAfterSelection !== null && focusAfterSelection === scene.selected) showTooltip(focusAfterSelection)
    focusAfterSelection = null
    scheduleResize()
  }

  function presentDelta(delta: ScatterDelta, project?: ScatterProject, chrome?: string) {
    if (disposed) return
    if (!displayed || !surface || delta.revision !== committedRevision) throw new Error("Unexpected scatter delta revision")
    const prior = displayed
    const scene = sceneFromDelta(prior.scene, prior.rows, delta, project)
    const updateTable = prior.scene.rows.length > TABLE_PAGE_SIZE || scene.rows.length > TABLE_PAGE_SIZE
      ? table.prepare({ scene, rows: prior.rows, sources: prior.sources }, prior, undefined, delta)
      : table.prepareDelta(prior, delta)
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
    presentedRevision = scene.sceneRevision
    presentationError = null
    status.textContent = ""
    animateScene(false)
    annotations?.paint(next.element, scene)
    if (focusAfterSelection !== null && focusAfterSelection === scene.selected) showTooltip(focusAfterSelection)
    focusAfterSelection = null
    scheduleResize()
  }

  function pointerMove(event: PointerEvent) {
    // Replacing an SVG under a stationary cursor can generate new boundary
    // events. Keep keyboard selection/dismissal until the pointer really moves.
    if (keyboardHover) {
      const moved = pointerPosition ? pointerPosition.x !== event.clientX || pointerPosition.y !== event.clientY
        : event.movementX !== 0 || event.movementY !== 0
      if (event.type !== "pointermove" || !moved) return
      keyboardHover = false
    }
    pointerPosition = { x: event.clientX, y: event.clientY }
    const id = active() && surface ? surface.hit(event.target, event.clientX, event.clientY) : null
    if (id !== null) showTooltip(id)
    else hideTooltip()
  }
  const events = { signal: listeners.signal }
  plot.addEventListener("pointerover", pointerMove, events)
  plot.addEventListener("pointermove", pointerMove, events)
  plot.addEventListener("pointerout", event => {
    if (keyboardHover) {
      if (!pointerPosition || (event.clientX === pointerPosition.x && event.clientY === pointerPosition.y)) return
      keyboardHover = false
    }
    hideTooltip()
  }, events)
  plot.addEventListener("pointercancel", hideTooltip, events)
  plot.addEventListener("blur", hideTooltip, events)
  plot.addEventListener("click", event => {
    keyboardHover = false
    pointerPosition = { x: event.clientX, y: event.clientY }
    const id = active() && surface ? surface.hit(event.target, event.clientX, event.clientY) : null
    if (id !== null) {
      plot.focus({ preventScroll: true })
      select(id)
    }
  }, events)
  plot.addEventListener("keydown", onKey, events)

  return {
    get committedRevision() { return committedRevision },
    get presentedRevision() { return presentedRevision },
    get presentationError() { return presentationError },
    get animation() { return animation },
    setAnimation, commit, presentInitial, present, presentDelta, fail,
    annotationScene(): PlacedAnnotationScene {
      if (disposed) throw new DOMException("The scatterplot has been disposed", "InvalidStateError")
      const readable = displayed && presentationError === null && annotations?.readPlaced
      return { scope: "placed-overlay", status: readable ? "available" : "unavailable",
        sourceRevision: displayed ? committedRevision : null, presentedRevision: displayed ? presentedRevision : null,
        paused: Boolean(animation?.paused), annotations: readable ? annotations!.readPlaced!() : [] }
    },
    async setAnswerAnnotations(notes: readonly AnswerCallout[], expectedRevision: number) {
      if (!Array.isArray(notes) || notes.length > 2 || !validRevision(expectedRevision)) {
        throw new TypeError("Expected a scatter revision and up to two answer callouts")
      }
      const callouts = Array.from(notes, note => {
        if (!note || note.type !== "callout" || typeof note.label !== "string" ||
            (typeof note.pointId !== "string" && !validRevision(note.pointId))) {
          throw new TypeError("Expected a scatter answer callout with a source point ID")
        }
        return { type: "callout" as const, pointId: note.pointId, label: note.label }
      })
      if (!active() || !displayed || !surface || !annotations?.setAnswers ||
          expectedRevision !== committedRevision || expectedRevision !== presentedRevision) return false
      annotations.setAnswers(callouts)
      hasAnswer = callouts.length > 0
      annotations.paint(surface.element, displayed.scene)
      return true
    },
    retryResize() {
      resizeAttempt = undefined
      scheduleResize()
    },
    snapshot() {
      if (disposed || !displayed) throw new DOMException("No live scatterplot is displayed", "InvalidStateError")
      return structuredClone(displayed.scene)
    },
    dispose() {
      if (disposed) return
      disposed = true
      animation?.dispose()
      painter?.dispose()
      annotations?.dispose()
      listeners.abort()
      observer?.disconnect()
      if (resizeFrame !== undefined) win!.cancelAnimationFrame(resizeFrame)
      resolution?.removeEventListener("change", onResolution)
      surface = undefined
      displayed = undefined
      presentationError = null
      root.remove()
      plot.replaceChildren()
      table.dispose()
    }
  }
}
