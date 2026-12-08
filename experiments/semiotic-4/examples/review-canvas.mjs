// The review tools author a reference drawing. Compile its paths into a Canvas
// display list while the document can resolve fonts, transforms and the cascade.
// Only titles and SVG text decoration stay in the interactive document.
export const reviewRenderer =
  new URLSearchParams(globalThis.location?.search).get("renderer") === "svg" ? "svg" : "canvas"

export function referenceLink(parent) {
  const link = document.createElement("a")
  const target = new URL(location.href)
  if (reviewRenderer === "svg") target.searchParams.delete("renderer")
  else target.searchParams.set("renderer", "svg")
  link.href = target.href
  link.textContent = reviewRenderer === "svg" ? "Open Canvas view" : "Open SVG reference"
  parent.append(link)
  if (reviewRenderer !== "svg") return
  const downloads = document.createElement("details")
  const summary = document.createElement("summary")
  summary.textContent = "Save SVG"
  downloads.append(summary)
  parent.append(downloads)
  const drawings = () =>
    Array.from(document.querySelectorAll("svg[viewBox]")).filter(
      (svg) => !svg.ownerSVGElement && svg.getBoundingClientRect().width
    )
  const name = (svg) =>
    svg.getAttribute("aria-label") || svg.querySelector("title")?.textContent || "Chart"
  let labels = []
  function updateChoices() {
    const current = drawings().map(name)
    if (current.length === labels.length && current.every((label, i) => label === labels[i])) return
    labels = current
    downloads.replaceChildren(summary)
    for (const [index, title] of labels.entries()) {
      const button = document.createElement("button")
      button.type = "button"
      button.textContent = "Download " + title
      button.onclick = () => {
        const svg = drawings()[index]
        if (!svg) return updateChoices()
        const copy = svg.cloneNode(true)
        // Freeze the page's presentation so the standalone drawing keeps its
        // colors and text metrics when opened without the review stylesheet.
        const source = [svg, ...svg.querySelectorAll("*")],
          output = [copy, ...copy.querySelectorAll("*")]
        for (let i = 0; i < source.length; i++) {
          const style = getComputedStyle(source[i])
          for (const prop of [
            "fill",
            "stroke",
            "vector-effect",
            "stroke-width",
            "stroke-dasharray",
            "stroke-linecap",
            "stroke-linejoin",
            "opacity",
            "fill-opacity",
            "stroke-opacity",
            "font-family",
            "font-size",
            "font-weight",
            "text-anchor",
            "dominant-baseline",
            "paint-order",
            "stop-color",
            "stop-opacity"
          ]) {
            const value = style
              .getPropertyValue(prop)
              .replace(/url\(["']?[^#)]*#([^"')]+)["']?\)/g, "url(#$1)")
            output[i].style.setProperty(prop, value)
          }
        }
        const url = URL.createObjectURL(
          new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" })
        )
        const save = document.createElement("a")
        save.href = url
        save.download = name(svg) + ".svg"
        save.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      downloads.append(button)
    }
  }
  const observer = new MutationObserver(updateChoices)
  downloads.ontoggle = () => {
    observer.disconnect()
    if (downloads.open) {
      updateChoices()
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-label", "hidden"]
      })
    }
  }
}

const views = new WeakMap()
export function clearReview(container) {
  views.get(container)?.dispose()
}
const shapes = "path,rect,circle,line,polyline,polygon,ellipse"
const n = (node, k) => Number(node.getAttribute(k) ?? 0)
function pathOf(node) {
  if (node.localName === "path") return new Path2D(node.getAttribute("d") ?? "")
  const path = new Path2D()
  if (node.localName === "circle") path.arc(n(node, "cx"), n(node, "cy"), n(node, "r"), 0, Math.PI * 2)
  else if (node.localName === "ellipse")
    path.ellipse(n(node, "cx"), n(node, "cy"), n(node, "rx"), n(node, "ry"), 0, 0, Math.PI * 2)
  else if (node.localName === "rect")
    path.roundRect(n(node, "x"), n(node, "y"), n(node, "width"), n(node, "height"), n(node, "rx"))
  else if (node.localName === "line") {
    path.moveTo(n(node, "x1"), n(node, "y1"))
    path.lineTo(n(node, "x2"), n(node, "y2"))
  } else {
    for (let i = 0; i < node.points.numberOfItems; ++i) {
      const p = node.points.getItem(i)
      if (i) path.lineTo(p.x, p.y)
      else path.moveTo(p.x, p.y)
    }
    if (node.localName === "polygon") path.closePath()
  }
  return path
}

function color(root, node, key, ctx, matrix) {
  const value = getComputedStyle(node)[key]
  if (!value.startsWith("url(")) return value
  const id = value.match(/#([^)"']+)/)?.[1]
  const source = id && root.querySelector("#" + CSS.escape(id))
  if (source?.localName !== "linearGradient") throw Error("Unsupported review paint " + value)
  const start = new DOMPoint(n(source, "x1"), n(source, "y1")).matrixTransform(matrix)
  const end = new DOMPoint(n(source, "x2"), n(source, "y2")).matrixTransform(matrix)
  const gradient = ctx.createLinearGradient(start.x, start.y, end.x, end.y)
  for (const stop of source.children) {
    const style = getComputedStyle(stop)
    const opacity = Number(style.stopOpacity)
    gradient.addColorStop(
      stop.offset.baseVal,
      opacity === 1
        ? style.stopColor
        : "color-mix(in srgb, " + style.stopColor + " " + opacity * 100 + "%, transparent)"
    )
  }
  return gradient
}

function chrome(node, selector) {
  if (["title", "desc", "text"].includes(node.localName)) return node.cloneNode(true)
  if (node.localName !== "g") return null
  const children = Array.from(node.children, (child) => chrome(child, selector)).filter(Boolean)
  if (!children.length) return null
  const group = node.cloneNode(false)
  if (node.matches(selector))
    for (const name of group.getAttributeNames()) {
      if (name.startsWith("data-") || name.startsWith("aria-") || ["class", "id"].includes(name))
        group.removeAttribute(name)
    }
  group.removeAttribute("tabindex")
  group.removeAttribute("role")
  group.setAttribute("aria-hidden", "true")
  group.append(...children)
  return group
}

// Each stable parent has one view. Replacing the reference for a new solver
// frame also releases the previous observer, drawing and keyboard listeners.
export function presentReview(
  root,
  {
    renderer = reviewRenderer,
    selector,
    inspect,
    activate,
    tooltip,
    overlay,
    selected,
    nextMark,
    sample
  } = {}
) {
  const container = root.parentElement
  views.get(container)?.dispose()
  if (renderer === "svg") return
  const doc = root.ownerDocument
  const canvas = doc.createElement("canvas")
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const v = root.viewBox.baseVal
  const view = { x: v.x, y: v.y, width: v.width, height: v.height }
  const viewport = doc.createElementNS(root.namespaceURI, "foreignObject")
  for (const [key, value] of Object.entries(view)) viewport.setAttribute(key, value)
  viewport.setAttribute("aria-hidden", "true")
  canvas.style.cssText = "display:block;width:100%;height:100%"
  viewport.append(canvas)
  const inverse = root.getScreenCTM().inverse()
  const records = []
  const marks = Array.from(root.querySelectorAll(selector))
  const boxes = new Map()
  for (const node of root.querySelectorAll(shapes)) {
    if (node.closest("defs,clipPath,mask,pattern")) continue
    const style = getComputedStyle(node)
    if (style.display === "none" || style.visibility === "hidden") continue
    const matrix = inverse.multiply(node.getScreenCTM())
    const mark = node.closest(selector)
    let opacity = 1
    for (let parent = node; parent !== root; parent = parent.parentElement)
      opacity *= Number(getComputedStyle(parent).opacity)
    const local = pathOf(node)
    const path = new Path2D()
    path.addPath(local, matrix)
    const bbox = node.getBBox()
    const corners = [
      [bbox.x, bbox.y],
      [bbox.x + bbox.width, bbox.y],
      [bbox.x, bbox.y + bbox.height],
      [bbox.x + bbox.width, bbox.y + bbox.height]
    ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
    if (mark) {
      const previous = boxes.get(mark)
      boxes.set(mark, {
        left: Math.min(previous?.left ?? Infinity, ...corners.map((p) => p.x)),
        top: Math.min(previous?.top ?? Infinity, ...corners.map((p) => p.y)),
        right: Math.max(previous?.right ?? -Infinity, ...corners.map((p) => p.x)),
        bottom: Math.max(previous?.bottom ?? -Infinity, ...corners.map((p) => p.y))
      })
    }
    // Placement transforms used by the solvers are translations, rotations
    // and uniform scaling. Linear gradients use the same user-space transform.
    records.push({
      path,
      mark,
      node,
      fill: color(root, node, "fill", ctx, matrix),
      stroke: color(root, node, "stroke", ctx, matrix),
      opacity,
      fillOpacity: Number(style.fillOpacity),
      strokeOpacity: Number(style.strokeOpacity),
      nonScaling: style.vectorEffect === "non-scaling-stroke",
      width: parseFloat(style.strokeWidth),
      scale: Math.hypot(matrix.a, matrix.b),
      cap: style.strokeLinecap,
      join: style.strokeLinejoin,
      dash: style.strokeDasharray === "none" ? [] : style.strokeDasharray.split(/[ ,]+/).map(parseFloat)
    })
  }
  const decoration = Array.from(root.children, (child) => chrome(child, selector)).filter(Boolean)
  for (const node of decoration) node.style.pointerEvents = "none"
  root.replaceChildren(viewport, ...decoration)
  root.dataset.reviewCanvas = ""
  root.tabIndex = 0
  root.setAttribute("role", "group")
  canvas.setAttribute("aria-hidden", "true")
  let active = null,
    pointer = null,
    frame
  function stroke(record, cssScale) {
    const factor = record.nonScaling ? 1 / cssScale : record.scale
    ctx.lineWidth = record.width * factor || 1
    ctx.setLineDash(record.dash.map((n) => n * factor))
    ctx.lineCap = record.cap
    ctx.lineJoin = record.join
  }
  function sampled(record) {
    const motion = sample?.(record.mark, record.node)
    if (!motion) return record
    if (record.node.localName !== "rect") return { ...record, opacity: record.opacity * motion.opacity }
    const path = new Path2D()
    path.rect(motion.x, motion.y, motion.width, motion.height)
    return { ...record, path, opacity: record.opacity * motion.opacity }
  }
  function paint() {
    const rect = canvas.getBoundingClientRect()
    const ratio = Math.min(
      devicePixelRatio || 1,
      32767 / Math.max(1, rect.width, rect.height),
      Math.sqrt(16777216 / Math.max(1, rect.width * rect.height))
    )
    const w = Math.max(1, Math.floor(rect.width * ratio)),
      h = Math.max(1, Math.floor(rect.height * ratio))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    ctx.setTransform(
      w / view.width,
      0,
      0,
      h / view.height,
      (-view.x * w) / view.width,
      (-view.y * h) / view.height
    )
    ctx.clearRect(view.x, view.y, view.width, view.height)
    const cssScale = rect.width / view.width || 1
    for (const base of records) {
      const record = sampled(base)
      const dim = selected && record.mark && !selected(record.mark) ? 0.35 : 1
      if (record.fill !== "none") {
        ctx.fillStyle = record.fill
        ctx.globalAlpha = record.opacity * record.fillOpacity * dim
        ctx.fill(record.path)
      }
      if (record.stroke !== "none" && record.width) {
        ctx.strokeStyle = record.stroke
        ctx.globalAlpha = record.opacity * record.strokeOpacity * dim
        stroke(record, cssScale)
        ctx.stroke(record.path)
      }
    }
    ctx.globalAlpha = 1
    ctx.setLineDash([])
    if (overlay) {
      ctx.save()
      overlay(ctx)
      ctx.restore()
    }
    const b = boxes.get(active)
    if (b) {
      ctx.strokeStyle = "#1b454c"
      ctx.lineWidth = 1.5 / cssScale
      ctx.strokeRect(b.left, b.top, b.right - b.left, b.bottom - b.top)
    }
  }
  function pick(x, y) {
    const r = canvas.getBoundingClientRect()
    if (!r.width || !r.height || x < r.left || x > r.right || y < r.top || y > r.bottom) return null
    const px = view.x + ((x - r.left) * view.width) / r.width,
      py = view.y + ((y - r.top) * view.height) / r.height
    ctx.save()
    ctx.resetTransform()
    let mark = null
    for (let i = records.length - 1; i >= 0; i--) {
      const p = sampled(records[i])
      if (!p.mark || !p.opacity) continue
      stroke(p, r.width / view.width)
      if (
        (p.fill !== "none" && ctx.isPointInPath(p.path, px, py)) ||
        (p.stroke !== "none" && p.width && ctx.isPointInStroke(p.path, px, py))
      ) {
        mark = p.mark
        break
      }
    }
    ctx.restore()
    return mark
  }
  function select(mark, point) {
    if (!active && !mark) return
    const changed = active !== mark
    active = mark
    const b = boxes.get(mark),
      rect = canvas.getBoundingClientRect()
    const at =
      point ??
      (b && {
        x: rect.left + (((b.left + b.right) / 2 - view.x) * rect.width) / view.width,
        y: rect.top + (((b.top + b.bottom) / 2 - view.y) * rect.height) / view.height
      })
    inspect?.(mark, at)
    if (changed && root.isConnected) paint()
    if (mark && tooltip?.id) root.setAttribute("aria-describedby", tooltip.id)
    else root.removeAttribute("aria-describedby")
  }
  const events = new AbortController()
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal })
  on(root, "pointermove", (e) => {
    pointer = { x: e.clientX, y: e.clientY }
    select(pick(pointer.x, pointer.y), pointer)
  })
  on(root, "pointerleave", () => {
    if (!pointer) return
    pointer = null
    select(null)
  })
  on(root, "focus", () => {
    pointer = null
    select(active ?? marks[0] ?? null)
  })
  on(root, "blur", () => select(null))
  on(root, "click", (e) => {
    const m = pick(e.clientX, e.clientY)
    if (m) {
      pointer = { x: e.clientX, y: e.clientY }
      select(m, pointer)
      activate?.(m)
      if (root.isConnected) paint()
    }
  })
  on(root, "keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      if (active && activate) {
        e.preventDefault()
        activate(active)
        paint()
      }
      return
    }
    if (
      !["Home", "End", "ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key) ||
      !marks.length
    )
      return
    e.preventDefault()
    pointer = null
    const dir = ["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1
    const index = marks.indexOf(active)
    select(
      e.key === "Home"
        ? marks[0]
        : e.key === "End"
          ? marks.at(-1)
          : (nextMark?.(active, dir) ??
            marks[
              index < 0 ? (dir > 0 ? 0 : marks.length - 1) : (index + dir + marks.length) % marks.length
            ])
    )
  })
  on(doc, "keydown", (e) => {
    if (e.key === "Escape") {
      pointer = null
      select(null)
    }
  })
  function refresh() {
    if (pointer)
      select(
        root.contains(doc.elementFromPoint(pointer.x, pointer.y)) ? pick(pointer.x, pointer.y) : null,
        pointer
      )
    else if (active) select(active)
  }
  function resize() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      paint()
      refresh()
    })
  }
  doc.addEventListener(
    "scroll",
    () => {
      if (active || pointer) resize()
    },
    { capture: true, signal: events.signal }
  )
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  paint()
  const api = {
    paint,
    marks,
    get focusedMark() {
      return doc.activeElement === root ? active : null
    },
    refresh,
    focus(mark) {
      root.focus({ preventScroll: true })
      select(mark)
    },
    dispose() {
      observer.disconnect()
      cancelAnimationFrame(frame)
      events.abort()
      views.delete(container)
    }
  }
  views.set(container, api)
  return api
}
