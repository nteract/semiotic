import { positionBeside } from "./dist/beside.js"
import { attachAnimation, selectAnimation } from "./dist/animation.js"
import { animatedSvg, animationStatus } from "./dist/svg-marks.js"

const svgNS = "http://www.w3.org/2000/svg"
let nextId = 0

/** Present rectangles from a retained chart owner in plot coordinates. */
export function createRectView(container, options) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const { width, height } = options.plot
  if (![width, height].every(n => Number.isFinite(n) && n > 0)) throw new RangeError("Expected a positive plot width and height")
  const spec = selectAnimation(options.animation, { transition: true, changes: true })
  const listeners = new win.AbortController()
  const margin = { left: 48, top: 10, right: 20, bottom: 26 }
  const outerWidth = width + margin.left + margin.right
  const outerHeight = height + margin.top + margin.bottom
  function svg(tag, attrs) {
    const el = doc.createElementNS(svgNS, tag)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
    return el
  }
  const root = doc.createElement("div")
  root.dataset.rectChart = ""
  const plot = doc.createElement("div")
  plot.style.cssText = "position:relative;width:fit-content;max-width:100%"
  const surface = svg("svg", { role: "group", "aria-label": options.title,
    width: outerWidth, height: outerHeight, viewBox: [-margin.left, -margin.top, outerWidth, outerHeight].join(" ") })
  surface.style.cssText = "display:block;max-width:100%;height:auto"
  if (options.description) {
    const description = svg("desc", {})
    description.textContent = options.description
    surface.append(description)
  }
  const axes = svg("g", { "aria-hidden": "true", fill: "currentColor", "font-size": 11 })
  const layer = svg("g", { "data-layer": "marks", fill: "#267582" })
  const shapes = svg("g", {})
  layer.append(shapes)
  surface.append(axes, layer)
  const tooltip = doc.createElement("div")
  do { tooltip.id = "semiotic-rect-tip-" + ++nextId } while (doc.getElementById(tooltip.id))
  tooltip.setAttribute("role", "tooltip")
  tooltip.hidden = true
  tooltip.style.cssText = "position:absolute;pointer-events:none;width:max-content;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;padding:4px 8px;background:white;color:#16323d;border:1px solid #829da1"
  plot.append(surface, tooltip)
  const summary = doc.createElement("p")
  const status = doc.createElement("div")
  status.dataset.animationStatus = ""
  status.setAttribute("role", "status")
  const details = doc.createElement("details")
  const toggle = doc.createElement("summary")
  toggle.textContent = "Chart data"
  const table = doc.createElement("table")
  table.createCaption().textContent = options.title + " data"
  const header = table.createTHead().insertRow()
  for (const name of options.columns) {
    const th = doc.createElement("th")
    th.scope = "col"
    th.textContent = name
    header.append(th)
  }
  const tbody = table.createTBody()
  details.append(toggle, table)
  root.append(plot, summary, status, details)
  container.append(root)

  const data = new Map()
  let nextRevision = 0, presentedRevision = 0
  const nodes = new Map()
  const dirty = new Set()
  const labelNodes = new Map()
  let labelLayer, pendingLabels
  let lastSummary = "", nextTicks, nextOrder, inspected, disposed = false
  const painter = spec ? animatedSvg(layer, [], spec) : undefined
  function dismiss() {
    inspected?.removeAttribute("aria-describedby")
    inspected = undefined
    tooltip.hidden = true
  }
  function positionTip() {
    if (!inspected || !inspected.isConnected) { dismiss(); return }
    positionBeside(plot, tooltip, inspected.getBoundingClientRect())
  }
  function inspect(node) {
    if (!node?.hasAttribute?.("data-source-id")) return
    dismiss()
    inspected = node
    tooltip.textContent = node.getAttribute("aria-label")
    tooltip.hidden = false
    node.setAttribute("aria-describedby", tooltip.id)
    positionTip()
  }
  const on = (target, event, handler) => target.addEventListener(event, handler, { signal: listeners.signal })
  on(shapes, "pointerover", event => inspect(event.target))
  on(shapes, "pointerout", event => { if (event.target === inspected) dismiss() })
  on(shapes, "focusin", event => inspect(event.target))
  on(shapes, "focusout", event => { if (event.target === inspected) dismiss() })
  on(doc, "keydown", event => { if (event.key === "Escape") dismiss() })
  let resizeFrame
  function schedulePosition() {
    if (!inspected || resizeFrame !== undefined) return
    resizeFrame = win.requestAnimationFrame(() => {
      resizeFrame = undefined
      if (inspected) positionTip()
    })
  }
  // Position relative to the final plot bounds, after resize delivery.
  const observer = win.ResizeObserver && new win.ResizeObserver(schedulePosition)
  if (!observer) on(win, "resize", schedulePosition)
  observer?.observe(plot)

  function drawAxes(ticks) {
    axes.replaceChildren(svg("path", { d: "M0 0V" + height + "H" + width, fill: "none", stroke: "currentColor" }))
    for (const [direction, labels] of Object.entries(ticks)) {
      for (const tick of labels) {
        const isX = direction === "x"
        const text = svg("text", { x: isX ? tick.at : -5, y: isX ? height + 17 : tick.at,
          "text-anchor": isX ? "middle" : "end", "dominant-baseline": isX ? "auto" : "middle" })
        text.textContent = tick.label
        axes.append(text)
      }
    }
  }
  function labelFits(label) {
    return label.width >= String(label.text).length * 7 + 8 && label.height >= 20
  }
  function labelFill(fill) {
    const match = /^rgb\((\d+) (\d+) (\d+)\)$/.exec(fill ?? "")
    if (!match) return "#16323d"
    const luminance = 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3])
    return luminance < 150 ? "#f4fbfb" : "#16323d"
  }
  function placeLabels(labels) {
    if (!labels.length && !labelNodes.size) return
    if (!labelLayer) {
      labelLayer = svg("g", { "data-layer": "values", "aria-hidden": "true", "pointer-events": "none" })
      layer.append(labelLayer)
    }
    const keep = new Set()
    for (const label of labels) {
      if (!labelFits(label)) continue
      keep.add(label.id)
      let node = labelNodes.get(label.id)
      if (!node) {
        node = svg("text", { "aria-hidden": "true", "pointer-events": "none", "text-anchor": "middle",
          "dominant-baseline": "middle", "font-size": 12 })
        labelLayer.append(node)
        labelNodes.set(label.id, node)
      }
      node.setAttribute("x", String(label.x + label.width / 2))
      node.setAttribute("y", String(label.y + label.height / 2))
      node.setAttribute("fill", labelFill(label.fill))
      if (node.textContent !== label.text) node.textContent = label.text
    }
    for (const [id, node] of labelNodes) {
      if (keep.has(id)) continue
      node.remove()
      labelNodes.delete(id)
    }
    if (!labelNodes.size) { labelLayer.remove(); labelLayer = undefined }
  }
  function motionMark(mark) {
    const { id, x, y, width, height, value, baseline, group, fingerprint } = mark
    return { id, kind: "rect", x, y, width, height, value, baseline, group, fingerprint }
  }
  function flush() {
    if (nextTicks) { drawAxes(nextTicks); nextTicks = undefined }
    if (summary.textContent !== lastSummary) summary.textContent = lastSummary
    // Remove old identities before searching the surviving ordered marks.
    for (const id of dirty) {
      const entry = nodes.get(id)
      if (entry && !data.has(id)) {
        if (inspected === entry.rect) dismiss()
        entry.rect.remove()
        entry.row.remove()
        painter?.removeTarget(id)
        nodes.delete(id)
      }
    }
    for (const id of dirty) {
      const mark = data.get(id)
      if (!mark) continue
      let entry = nodes.get(id)
      if (!entry) {
        const rect = svg("rect", { tabindex: 0, role: "img", "data-source-id": id })
        const row = doc.createElement("tr")
        row.dataset.sourceId = id
        for (const _ of options.columns) row.insertCell()
        let before
        if (options.compareMarks) {
          let lo = 0, hi = shapes.childElementCount
          while (lo < hi) {
            const mid = (lo + hi) >>> 1
            const current = data.get(shapes.children[mid].getAttribute("data-source-id"))
            if (options.compareMarks(current, mark) < 0) lo = mid + 1
            else hi = mid
          }
          if (lo < shapes.childElementCount) before = nodes.get(shapes.children[lo].getAttribute("data-source-id"))
        }
        shapes.insertBefore(rect, before?.rect ?? null)
        tbody.insertBefore(row, before?.row ?? null)
        entry = { rect, row }
        nodes.set(id, entry)
      }
      const { rect, row } = entry
      for (const key of ["x", "y", "width", "height", "fill"]) rect.setAttribute(key, String(mark[key]))
      const label = mark.label ?? options.columns.map((name, i) => name + " " + mark.cells[i]).join(", ")
      rect.setAttribute("aria-label", label)
      mark.cells.forEach((text, i) => {
        if (row.cells[i].textContent !== String(text)) row.cells[i].textContent = String(text)
      })
      painter?.setTarget(mark, rect)
      if (rect === inspected) inspect(rect)
    }
    if (nextOrder) {
      const focused = doc.activeElement
      let following = null
      for (let i = nextOrder.length - 1; i >= 0; i--) {
        const current = nodes.get(nextOrder[i])
        if (!current) continue
        if (current.rect.nextElementSibling !== (following?.rect ?? null)) {
          shapes.insertBefore(current.rect, following?.rect ?? null)
          tbody.insertBefore(current.row, following?.row ?? null)
        }
        following = current
      }
      if (focused?.isConnected && focused !== doc.activeElement && shapes.contains(focused)) focused.focus({ preventScroll: true })
      nextOrder = undefined
    }
    if (pendingLabels) { placeLabels(pendingLabels); pendingLabels = undefined }
    dirty.clear()
    presentedRevision = nextRevision
  }
  const animation = spec && attachAnimation(root, spec, {
    source: options.animationSource,
    paint(frame) {
      painter.paint(frame)
      const content = animationStatus(frame, spec)
      if (status.textContent !== content) status.textContent = content
      if (inspected) positionTip()
      options.onAnimation?.(frame)
    },
    onResume() { flush(); animation.commit(Array.from(data.values(), motionMark), { reset: true, sourceChanged: false }) },
    onError: options.onAnimationError ?? (() => {})
  })
  return {
    animation: animation || undefined,
    readingViewport: { width, height, origin: [margin.left, margin.top], outer: [outerWidth, outerHeight] },
    get readingPresentation() { return { geometry: "committed-target", presentedRevision, paused: Boolean(animation?.paused) } },
    readingMarks() {
      if (disposed) throw Error("Chart is disposed")
      const marks = [...data.values()]
      return options.compareMarks ? marks.sort(options.compareMarks) : marks
    },
    get presentationError() { return animation?.error ?? null },
    present({ revision, upsert = [], remove = [], summary: caption = lastSummary, ticks, order, labels, initial = false, sourceChanged = true }) {
      if (disposed) throw Error("Chart is disposed")
      nextRevision = revision
      if (labels) pendingLabels = labels
      for (const id of remove) { data.delete(id); dirty.add(id) }
      for (const mark of upsert) { data.set(mark.id, mark); dirty.add(mark.id) }
      lastSummary = caption
      if (ticks) nextTicks = ticks
      if (order) nextOrder = order
      if (animation?.paused && !initial) { if (sourceChanged) animation.noteActivity(); return }
      flush()
      if (!animation || (!initial && !sourceChanged && !upsert.length && !remove.length)) return
      if (animation.canPatch && !animation.error && sourceChanged && !initial) {
        try { animation.patch(upsert.map(motionMark), remove) }
        catch (error) { if (animation.error !== error) throw error }
      } else animation.commit(Array.from(data.values(), motionMark), { initial, sourceChanged })
    },
    dispose() {
      disposed = true
      observer?.disconnect()
      if (resizeFrame !== undefined) win.cancelAnimationFrame(resizeFrame)
      listeners.abort()
      animation?.dispose?.()
      painter?.dispose()
      dismiss()
      data.clear()
      nodes.clear()
      dirty.clear()
      labelNodes.clear()
      pendingLabels = undefined
      root.remove()
    }
  }
}
