import { positionBeside } from "../../browser/src/beside.js"
import { indexScene, scatterTable } from "../../browser/src/table.js"
import { keyboardTarget, type SemanticScene } from "../../browser/src/semantic.js"
import { snapshotReader } from "./semantic.js"
import { loadArtifact, type SnapshotArtifact } from "./artifact.js"
import { snapshotSurface, type SnapshotRenderer } from "./surface.js"

export { loadArtifact } from "./artifact.js"
export type { SnapshotArtifact } from "./artifact.js"
export type { SnapshotRenderer } from "./surface.js"
export type SnapshotInput = string | Uint8Array
export interface SnapshotLocation { artifactId: string, variantId: string, generation: number }
export interface SnapshotState extends SnapshotLocation {
  sourceRevision: number
  presentationRevision: number
  selected: number | null
  focused: number | null
  hovered: number | null
}
export interface SnapshotOptions {
  renderer?: SnapshotRenderer
  signal?: AbortSignal
  onChange?: (state: SnapshotState) => void
}
export interface SnapshotCommand { op: "select", id: number | null, target?: SnapshotLocation }
export type SnapshotReceipt = { presentationRevision: number } |
  { error: "unsupported-capability" | "invalid-command" | "ineligible-id" | "stale-owner" | "disposed" }
export interface SnapshotSession {
  semanticScene(offset?: number, limit?: number): SemanticScene<number>
  state(): SnapshotState
  capabilities(): readonly string[]
  subscribe(listener: (state: SnapshotState) => void): () => void
  dispatch(command: SnapshotCommand): SnapshotReceipt
  replace(input: SnapshotInput, options?: { signal?: AbortSignal }): Promise<void>
  dispose(): void
}

type Variant = SnapshotArtifact["variants"][number]
type Surface = ReturnType<typeof snapshotSurface>
interface Published {
  artifact: SnapshotArtifact
  variant: Variant
  semantic?: ReturnType<typeof snapshotReader>
  surface: Surface
  rows: Map<number, SnapshotArtifact["semantics"]["rows"][number]>
  table: ReturnType<typeof scatterTable>
}

let nextOwner = 0
function aborted() { return new DOMException("Snapshot operation was canceled", "AbortError") }
function choose(artifact: SnapshotArtifact, width: number) {
  let variant = artifact.variants[0]
  for (const next of artifact.variants) {
    if (next.minWidth > width) break
    variant = next
  }
  return variant
}

function prepareTable(doc: Document, artifact: SnapshotArtifact) {
  const { labels, rows } = artifact.semantics
  const index = indexScene({
    rows,
    sourceMap: rows.map(({id}): [number, number] => [id, id]),
    presentation: { title: labels.title, accessibility: { table: {
      columns: [{field: "id", label: "Record ID"}, {field: "x", label: labels.xLabel}, {field: "y", label: labels.yLabel}],
      rowIds: rows.map(row => row.id)
    } } }
  })
  const table = scatterTable(doc)
  table.prepare(index)()
  return { table, rows: index.rows }
}

/** Validate and mount a frozen point snapshot. Each successful replacement creates a new owner generation. */
export async function mountSnapshot(container: HTMLElement, input: SnapshotInput, options: SnapshotOptions = {}): Promise<SnapshotSession> {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const renderer = options.renderer ?? "svg"
  if (renderer !== "svg" && renderer !== "canvas") throw new TypeError("Unsupported snapshot renderer")
  if (options.signal?.aborted) throw aborted()
  const initial = await loadArtifact(input)
  if (options.signal?.aborted) throw aborted()

  const root = doc.createElement("div")
  root.dataset.semioticSnapshot = ""
  // Observe only the available width. Replacing a table or a viewport can
  // change the chart's height while another instance is being measured.
  const measure = doc.createElement("div")
  measure.setAttribute("aria-hidden", "true")
  measure.style.cssText = "width:100%;height:0;overflow:hidden"
  const plot = doc.createElement("div")
  plot.dataset.snapshotPlot = ""
  plot.setAttribute("role", "group")
  plot.style.position = "relative"
  plot.tabIndex = 0
  const tip = doc.createElement("div")
  do { tip.id = "semiotic-snapshot-tip-" + ++nextOwner } while (doc.getElementById(tip.id))
  tip.setAttribute("role", "tooltip")
  tip.hidden = true
  tip.style.cssText = "position:absolute;pointer-events:none;box-sizing:border-box;width:max-content;max-width:100%;overflow-wrap:anywhere;white-space:pre-line;background:white;color:#162936;border:1px solid #79909e;padding:4px 8px"
  const status = doc.createElement("div")
  status.setAttribute("role", "status")
  root.append(measure, plot, status)
  const listeners = new win.AbortController()
  const changes = new win.EventTarget()
  let lastState: SnapshotState
  let current: Published | undefined
  let disposed = false
  let pending = 0
  let generation = 0
  let revision = 0
  let selected: number | null = null
  let focused: number | null = null
  let hovered: number | null = null
  let keyboardHover = false
  let pointer: { x: number, y: number } | undefined
  let observedWidth: number | undefined
  let resizeFrame: number | undefined

  function state(): SnapshotState {
    if (!current) throw new DOMException("Snapshot is disposed", "InvalidStateError")
    return { artifactId: current.artifact.artifactId, variantId: current.variant.id, generation,
      sourceRevision: current.artifact.semantics.sourceRevision, presentationRevision: revision, selected, focused, hovered }
  }
  function capabilities(): readonly string[] {
    if (!current) throw new DOMException("Snapshot is disposed", "InvalidStateError")
    return current.artifact.manifest.capabilities
  }
  function subscribe(listener: (state: SnapshotState) => void) {
    if (disposed) throw new DOMException("Snapshot is disposed", "InvalidStateError")
    const handler = (event: Event) => listener((event as CustomEvent<SnapshotState>).detail)
    changes.addEventListener("change", handler, { signal: listeners.signal })
    return () => changes.removeEventListener("change", handler)
  }
  function announceChange(replaced = false) {
    if (!current || (lastState.generation === generation && lastState.selected === selected &&
        lastState.hovered === hovered && lastState.focused === focused)) return
    revision = replaced ? 0 : revision + 1
    lastState = Object.freeze(state())
    changes.dispatchEvent(new win!.CustomEvent("change", { detail: lastState }))
  }
  function hideTip() {
    tip.hidden = true
    tip.textContent = ""
    plot.removeAttribute("aria-describedby")
    hovered = null
  }
  function showTip(id: number | null) {
    if (!current) return
    if (id === null) { hideTip(); return }
    const mark = current.surface.byId.get(id)
    const row = current.rows.get(id)
    if (!mark || !row) { hideTip(); return }
    const { axes, plotRect, viewport, legend } = current.variant.presentation
    const surfaceBox = current.surface.element.getBoundingClientRect()
    const bounds = plot.getBoundingClientRect()
    if (!bounds.width || !bounds.height) { hideTip(); return }
    hovered = id
    tip.textContent = [String(id), axes.x.label + ": " + row.x, axes.y.label + ": " + row.y].join("\n")
    tip.hidden = false
    plot.setAttribute("aria-describedby", tip.id)
    const sx = surfaceBox.width / viewport.width, sy = surfaceBox.height / viewport.height
    const cx = surfaceBox.left + (plotRect.x + mark[1]) * sx
    const cy = surfaceBox.top + (plotRect.y + mark[2]) * sy
    positionBeside(plot, tip, { left: cx - legend.radius * sx, top: cy - legend.radius * sy,
      width: 2 * legend.radius * sx, bottom: cy + legend.radius * sy })
  }
  function layout(item: Published) {
    const fixed = item.artifact.manifest.viewportPolicy === "fixed"
    root.style.overflowX = fixed ? "auto" : ""
    plot.style.width = fixed ? item.variant.presentation.viewport.width + "px" : "100%"
    plot.setAttribute("aria-label", item.variant.presentation.title + ". Use arrow keys to select a point." + (item.variant.axisOrder ? " Shift and an arrow follow a plot axis." : ""))
    const retained = item.rows.size, drawn = item.variant.marks.length
    item.surface.element.setAttribute("aria-description", `${drawn} of ${retained} records plotted. ${retained - drawn} omitted.`)
    root.dataset.artifactId = item.artifact.artifactId
    root.dataset.variantId = item.variant.id
  }
  function publish(artifact: SnapshotArtifact) {
    const style = win!.getComputedStyle(container)
    const width = container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const variant = choose(artifact, width)
    const surface = snapshotSurface(doc, variant, renderer, null)
    const next: Published = { artifact, variant, surface, ...prepareTable(doc, artifact) }
    const old = current
    const tableHadFocus = old?.table.element.matches(":focus-within")
    // Finish all parsing, rendering and table preparation before changing the displayed owner.
    plot.replaceChildren(surface.element, tip)
    old?.table.element.remove()
    root.insertBefore(next.table.element, status)
    current = next
    layout(next)
    generation = ++nextOwner
    revision = 0
    selected = null
    focused = null
    keyboardHover = false
    pointer = undefined
    hideTip()
    status.textContent = old ? "Snapshot replaced. Selection cleared." : ""
    if (tableHadFocus) plot.focus({ preventScroll: true })
    old?.table.dispose()
  }
  function resize() {
    resizeFrame = undefined
    if (!current || disposed) return
    const variant = choose(current.artifact, observedWidth ?? container.clientWidth)
    if (variant !== current.variant) {
      const surface = snapshotSurface(doc, variant, renderer, selected)
      current.surface.element.replaceWith(surface.element)
      current.semantic = undefined
      current.variant = variant
      current.surface = surface
      generation = ++nextOwner
      layout(current)
      if (selected !== null && !surface.byId.has(selected)) selected = null
      if (focused !== null && !surface.byId.has(focused)) {
        focused = null
        status.textContent = "The previously focused point is unavailable in this view."
      }
    }
    if (keyboardHover) showTip(focused)
    else if (pointer) {
      // A stationary pointer may cease to hit a point when the surface scales,
      // even when the browser doesn't synthesize a boundary event (Canvas).
      const tree = plot.getRootNode()
      const target = (tree instanceof win!.ShadowRoot ? tree : doc).elementFromPoint(pointer.x, pointer.y)
      showTip(current.surface.hit({ target, clientX: pointer.x, clientY: pointer.y }))
    }
    announceChange()
  }

  function dispatch(command: SnapshotCommand): SnapshotReceipt {
    if (!current || disposed) return { error: "disposed" }
    if (!command || command.op !== "select") return { error: "unsupported-capability" }
    if (Object.keys(command).some(key => !["op", "id", "target"].includes(key)) ||
        (command.id !== null && !Number.isInteger(command.id))) return { error: "invalid-command" }
    if (command.target !== undefined) {
      const target = command.target
      if (!target || generation !== target.generation || current.artifact.artifactId !== target.artifactId ||
          current.variant.id !== target.variantId) return { error: "stale-owner" }
    }
    if (command.id !== null && !current.surface.byId.has(command.id)) return { error: "ineligible-id" }
    if (selected !== command.id) {
      current.surface.select(command.id)
      selected = command.id
    }
    announceChange()
    return { presentationRevision: revision }
  }
  function navigate(id: number | null) {
    focused = id
    showTip(id)
    dispatch({ op: "select", id })
  }
  const events = { signal: listeners.signal }
  function pointerMove(event: PointerEvent) {
    if (!current) return
    if (keyboardHover) {
      const moved = pointer ? pointer.x !== event.clientX || pointer.y !== event.clientY :
        event.movementX !== 0 || event.movementY !== 0
      if (event.type !== "pointermove" || !moved) return
    }
    keyboardHover = false
    pointer = { x: event.clientX, y: event.clientY }
    showTip(current.surface.hit(event))
    announceChange()
  }
  plot.addEventListener("pointerover", pointerMove, events)
  plot.addEventListener("pointermove", pointerMove, events)
  function clearPointer() {
    keyboardHover = false
    pointer = undefined
    hideTip()
    announceChange()
  }
  plot.addEventListener("pointerleave", event => {
    if (keyboardHover && (!pointer || (event.clientX === pointer.x && event.clientY === pointer.y))) return
    clearPointer()
  }, events)
  plot.addEventListener("pointercancel", clearPointer, events)
  plot.addEventListener("blur", () => { focused = null; clearPointer() }, events)
  plot.addEventListener("click", event => {
    if (!current) return
    const id = current.surface.hit(event)
    if (id !== null) {
      keyboardHover = false
      pointer = { x: event.clientX, y: event.clientY }
      plot.focus({ preventScroll: true })
      navigate(id)
    }
  }, events)
  plot.addEventListener("keydown", event => {
    if (!current || event.ctrlKey || event.altKey || event.metaKey) return
    if (event.shiftKey && current.variant.axisOrder && /^Arrow(Left|Right|Up|Down)$/.test(event.key)) {
      const reader = current.semantic ??= snapshotReader(current.artifact, current.variant)
      const index = selected === null ? undefined : reader.rowById.get(selected)
      const page = reader.read(index ?? 0, 1)
      const target = keyboardTarget(event.key, true, page, index === undefined ? undefined : page.table.rows[0])
      event.preventDefault()
      keyboardHover = true
      if (target != null) navigate(current.artifact.semantics.rows[target].id)
      return
    }
    const ids = current.artifact.semantics.navigation
    const i = selected === null ? -1 : ids.indexOf(selected)
    let next: number | null
    switch (event.key) {
      case "Escape": next = null; break
      case "Home": next = ids[0] ?? null; break
      case "End": next = ids.at(-1) ?? null; break
      case "ArrowRight": case "ArrowDown": next = ids[Math.min(i + 1, ids.length - 1)] ?? null; break
      case "ArrowLeft": case "ArrowUp": next = ids[i < 0 ? ids.length - 1 : Math.max(0, i - 1)] ?? null; break
      default: return
    }
    event.preventDefault()
    keyboardHover = true
    navigate(next)
  }, events)
  const observer = new win.ResizeObserver(([entry]) => {
    if (disposed || !entry || observedWidth === entry.contentRect.width) return
    observedWidth = entry.contentRect.width
    // Changing variants can change the container's height. Publish after the
    // observer delivery cycle to avoid a resize loop or a late write at teardown.
    if (resizeFrame === undefined) resizeFrame = win.requestAnimationFrame(resize)
  })
  function dispose() {
    if (disposed) return
    disposed = true
    ++pending
    listeners.abort()
    options.signal?.removeEventListener("abort", dispose)
    observer.disconnect()
    if (resizeFrame !== undefined) win!.cancelAnimationFrame(resizeFrame)
    root.remove()
    current?.table.dispose()
    current = undefined
    plot.replaceChildren()
  }
  try {
    publish(initial)
    lastState = state()
    if (options.onChange) subscribe(options.onChange)
    container.append(root)
    // An asynchronous mount may settle while another chart is delivering a resize.
    // Initial layout already measured the container. Register before the next paint.
    resizeFrame = win.requestAnimationFrame(() => {
      resizeFrame = undefined
      if (!disposed) observer.observe(measure)
    })
    options.signal?.addEventListener("abort", dispose, { once: true })
  } catch (error) {
    dispose()
    throw error
  }
  return {
    state, capabilities, subscribe, dispatch, dispose,
    semanticScene(offset, limit) {
      if (!current) throw aborted()
      const reader = current.semantic ??= snapshotReader(current.artifact, current.variant)
      return reader.read(offset, limit)
    },
    async replace(input, { signal } = {}) {
      if (disposed || signal?.aborted) throw aborted()
      const version = ++pending
      const next = await loadArtifact(input)
      if (disposed || signal?.aborted || version !== pending) throw aborted()
      publish(next)
      announceChange(true)
    }
  }
}
export { observeSemanticPages } from "../../browser/src/semantic.js"
