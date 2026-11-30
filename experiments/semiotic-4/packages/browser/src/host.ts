import type { ScatterCommand, ScatterReceipt, ScatterRequest, ScatterRuntime, ScatterScene } from "./runtime.js"

export interface MountedScatter {
  readonly committedRevision: number
  readonly presentedRevision: number
  readonly presentationError: unknown
  dispatch(command: ScatterCommand): ScatterReceipt
  snapshot(): ScatterScene
  dispose(): void
}

type Row = ScatterScene["rows"][number]
const marks = '[data-layer="marks"] circle[data-record-id]'
let tooltipSequence = 0

function indexScene(scene: ScatterScene) {
  return {
    scene,
    rows: new Map<number, Row>(scene.rows.map(row => [row.id, row])),
    sources: new Map(scene.sourceMap)
  }
}

function dataTable(doc: Document, view: ReturnType<typeof indexScene>) {
  const { presentation } = view.scene
  const { columns, rowIds } = presentation.accessibility.table
  const table = doc.createElement("table")
  table.createCaption().textContent = presentation.title + " data"
  const header = table.createTHead().insertRow()
  for (const column of columns) {
    const th = doc.createElement("th")
    th.scope = "col"
    th.textContent = column.label
    header.append(th)
  }
  const body = table.createTBody()
  for (const id of rowIds) {
    const row = view.rows.get(id)!
    const tr = body.insertRow()
    tr.dataset.recordId = String(id)
    for (const { field } of columns) {
      const value = field === "id" ? view.sources.get(id) : row[field]
      tr.insertCell().textContent = String(value ?? "Missing")
    }
  }
  return table
}

/** Mount one synchronously presented chart after the runtime has loaded. */
export function mountScatter(container: HTMLElement, runtime: ScatterRuntime, request: ScatterRequest): MountedScatter {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const ElementType = win.Element
  const SvgType = win.SVGSVGElement
  const parser = new win.DOMParser()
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
  tooltip.style.cssText = "position:absolute;pointer-events:none;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;white-space:pre-line;background:white;color:#162936;border:1px solid #79909e;padding:4px 8px"
  const tableHost = doc.createElement("div")
  const status = doc.createElement("div")
  status.setAttribute("role", "status")
  root.append(plot, tableHost, status)

  const owner = runtime.createOwner(request)
  let disposed = false
  let committedRevision = 0
  let presentedRevision = 0
  let presentationError: unknown = null
  let displayed: ReturnType<typeof indexScene> | undefined

  function ensureLive() {
    if (disposed) throw new DOMException("The scatterplot has been disposed", "InvalidStateError")
  }

  function hideTooltip() {
    tooltip.hidden = true
    tooltip.textContent = ""
    plot.removeAttribute("aria-describedby")
  }

  function present(revision?: number) {
    const { scene, svg } = owner.frame()
    const parsed = parser.parseFromString(svg, "image/svg+xml").documentElement
    const element = doc.importNode(parsed, true)
    if (!(element instanceof SvgType) || scene.sourceRevision !== scene.sceneRevision ||
        (revision !== undefined && scene.sceneRevision !== revision) ||
        element.getAttribute("data-source-revision") !== String(scene.sceneRevision)) {
      throw new Error("The SVG and semantic scene must describe the committed revision")
    }
    element.style.cssText = "display:block;max-width:100%;height:auto"
    const view = indexScene(scene)
    const table = dataTable(doc, view)
    hideTooltip()
    plot.replaceChildren(element, tooltip)
    tableHost.replaceChildren(table)
    plot.setAttribute("aria-label", scene.presentation.title + ". Use arrow keys to select a point.")
    status.textContent = ""
    displayed = view
    committedRevision = scene.sceneRevision
    presentedRevision = scene.sceneRevision
    presentationError = null
  }

  function dispatch(command: ScatterCommand) {
    ensureLive()
    const receipt = owner.dispatch(command)
    if ("revision" in receipt) {
      committedRevision = receipt.revision
      try {
        present(receipt.revision)
      } catch (error) {
        hideTooltip()
        presentationError = error
        status.textContent = "Showing revision " + presentedRevision + ". Revision " + committedRevision + " could not be displayed."
      }
    }
    return receipt
  }

  function markAt(target: EventTarget | null) {
    if (disposed || presentedRevision !== committedRevision || !(target instanceof ElementType)) return null
    const mark = target.closest(marks)
    return mark && plot.contains(mark) ? mark : null
  }

  function showTooltip(mark: Element) {
    if (!displayed) return
    const id = Number(mark.getAttribute("data-record-id"))
    const row = displayed.rows.get(id)
    if (!row) return
    const { axes } = displayed.scene.presentation
    tooltip.textContent = [String(displayed.sources.get(id)), axes.x.label + ": " + row.x, axes.y.label + ": " + row.y].join("\n")
    tooltip.hidden = false
    plot.setAttribute("aria-describedby", tooltip.id)
    const rect = mark.getBoundingClientRect()
    const box = plot.getBoundingClientRect()
    const scaleX = box.width > 0 ? plot.offsetWidth / box.width : 1
    const scaleY = box.height > 0 ? plot.offsetHeight / box.height : 1
    const x = (rect.left + rect.width / 2 - box.left) * scaleX + 6
    const above = (rect.top - box.top) * scaleY - tooltip.offsetHeight - 6
    const y = above >= 0 ? above : (rect.bottom - box.top) * scaleY + 6
    tooltip.style.left = Math.max(0, Math.min(x, plot.clientWidth - tooltip.offsetWidth)) + "px"
    tooltip.style.top = Math.max(0, Math.min(y, plot.clientHeight - tooltip.offsetHeight)) + "px"
  }

  function select(id: number | null) {
    if (!displayed || committedRevision !== presentedRevision) return
    if (displayed.scene.selected !== id) {
      const source = id === null ? null : displayed.sources.get(id)
      if (source === undefined) return
      dispatch({ op: "select", expectedRevision: presentedRevision, id: source })
    }
    if (id !== null && committedRevision === presentedRevision && displayed.scene.selected === id) {
      const mark = plot.querySelector(marks + '[data-record-id="' + id + '"]')
      if (mark) showTooltip(mark)
    }
  }

  function onKey(event: KeyboardEvent) {
    if (!displayed || committedRevision !== presentedRevision || event.altKey || event.ctrlKey || event.metaKey) return
    const ids = displayed.scene.presentation.accessibility.navigation
    const selected = displayed.scene.selected
    const current = selected === null ? -1 : ids.indexOf(selected)
    let index: number
    switch (event.key) {
      case "Escape":
        event.preventDefault()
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
    if (ids[index] !== undefined) select(ids[index])
  }

  function dispose() {
    if (disposed) return
    disposed = true
    listeners.abort()
    displayed = undefined
    presentationError = null
    hideTooltip()
    plot.replaceChildren()
    tableHost.replaceChildren()
    root.remove()
    owner.dispose()
  }

  try {
    present()
    const options = { signal: listeners.signal }
    plot.addEventListener("pointerover", event => {
      const mark = markAt(event.target)
      if (mark) showTooltip(mark)
    }, options)
    plot.addEventListener("pointerout", hideTooltip, options)
    plot.addEventListener("pointercancel", hideTooltip, options)
    plot.addEventListener("blur", hideTooltip, options)
    plot.addEventListener("click", event => {
      const mark = markAt(event.target)
      if (mark) {
        plot.focus({ preventScroll: true })
        select(Number(mark.getAttribute("data-record-id")))
      }
    }, options)
    plot.addEventListener("keydown", onKey, options)
    container.append(root)
  } catch (error) {
    dispose()
    throw error
  }

  return {
    get committedRevision() { return committedRevision },
    get presentedRevision() { return presentedRevision },
    get presentationError() { return presentationError },
    dispatch,
    snapshot() {
      ensureLive()
      return structuredClone(displayed!.scene)
    },
    dispose
  }
}
