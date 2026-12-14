import { keyedTable } from "./dist/keyed-table.js"
import { chartObservations } from "./dist/observations.js"
import { createTooltip } from "./dist/tooltip.js"
import { readingPage } from "./readings.mjs"
import { declaredFrames } from "./declared-frames.mjs"
import { createRecordFrame } from "./record-frame.mjs"
import { drawRecords } from "./record-geometry.mjs"

function mount(kind, component) {
  return async (container, request = {}, options = {}) => {
    const { frame, title = component, description, showIds = true, ...schema } = request
    if (typeof showIds !== "boolean") throw TypeError("Expected boolean showIds")
    if (frame !== undefined && (!frame || Object.keys(schema).length)) throw TypeError("Supply a frame or its inputs")
    if ((options.animation ?? false) !== false || (options.renderer ?? "svg") !== "svg")
      throw TypeError("Record views support immediate SVG updates")
    const { tooltip, onChange } = options
    if (tooltip !== undefined && tooltip !== false && typeof tooltip !== "function")
      throw TypeError("Expected tooltip to be false or a function")
    const owner = frame ?? createRecordFrame(schema)
    owner.marks(kind)
    const observations = chartObservations(onChange)
    const doc = container.ownerDocument
    const root = doc.createElement("div")
    root.dataset.recordView = kind
    function append(parent, tag, text) {
      const el = doc.createElement(tag)
      if (text !== undefined) el.textContent = text
      parent.appendChild(el)
      return el
    }
    const plot = append(root, "div")
    plot.style.position = "relative"
    const viewport = append(plot, "div")
    viewport.style.overflow = "auto"
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("role", "group")
    svg.setAttribute("aria-label", [title, description].filter(Boolean).join(". "))
    svg.style.cssText = "width:100%;display:block;background:white;font-family:system-ui"
    viewport.appendChild(svg)
    const tip = createTooltip(plot, { idPrefix: "record-tip",
      plain: "padding:5px 9px;background:white;color:#16323d;border:1px solid #829da1;border-radius:4px;font:14px/1.4 system-ui" })
    plot.appendChild(tip.element)
    viewport.onscroll = tip.hide
    const details = append(root, "details")
    append(details, "summary", "Read as a table")
    const table = keyedTable(doc, {
      onActivate(id) {
        const row = rows.find(row => row.id === id)
        if (row) row.activate()
      }
    })
    details.append(table.element)
    const relation = kind.startsWith("weighted-")
    const facts = relation ? ["encodedValue", "linkedItems"] : kind === "trajectories"
      ? ["orderedObservations", "categoryMembership", "encodedValue"]
      : kind === "intersections" ? ["categoryMembership", "encodedValue"] : ["encodedValue"]
    const columns = ["Reading", relation ? "Weight" : "Count"]
    let marks, rows, width, height, disposed = false, stamp = {}
    function guard() { if (disposed) throw Error("Chart is disposed") }
    function observed(i) { return { id: rows[i].id, cells: rows[i].cells.map(String) } }
    function select(id) {
      guard()
      if (id !== null && !marks.some(m => m.id === id)) return false
      owner.select(kind, id)
      return true
    }
    function show(i, g, event) {
      const { label, members } = marks[i]
      const text = !showIds ? label : label + " · " + members.slice(0, 4).map(v => JSON.stringify(v)).join(", ") +
        (members.length > 4 ? " and " + (members.length - 4) + " more" : "")
      const content = tooltip === false ? "" : tooltip ? tooltip({ ...observed(i), columns: [...columns], text }) : text
      if (!content) return tip.hide()
      const rect = event?.target?.closest("rect")
      const box = rect ? rect.getBoundingClientRect() : event
        ? { left: event.clientX - 6, top: event.clientY - 6, width: 12, bottom: event.clientY + 6 }
        : g.getBoundingClientRect()
      tip.show(String(content), box, undefined, g, marks[i].id)
    }
    function bind({ g, shape, hit }, i) {
      const { id, label, value } = marks[i]
      function activate() {
        // A push may leave the pinned set intact or put outsiders in a
        // mark with the same ID. Toggle what this button actually reports.
        select(g.getAttribute("aria-pressed") === "true" ? null : id)
      }
      g.onclick = activate
      g.onpointermove = event => {
        show(i, g, event)
        observations.update({ hovered: observed(i) })
      }
      g.onpointerleave = () => {
        tip.hide()
        observations.update({ hovered: null })
      }
      if (hit) {
        hit.onclick = activate
        hit.onpointermove = g.onpointermove
        hit.onpointerleave = g.onpointerleave
      }
      g.onfocus = () => {
        for (const row of rows) row.g.setAttribute("tabindex", row.g === g ? "0" : "-1")
        show(i, g)
        observations.update({ focused: observed(i) })
      }
      g.onblur = () => {
        tip.hide()
        observations.update({ focused: null })
      }
      g.onkeydown = e => {
        const shift = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
        if (shift) rows[(i + shift + rows.length) % rows.length].g.focus()
        else if (e.key === "Enter" || e.key === " ") activate()
        else return
        e.preventDefault()
      }
      return { id, cells: [label, value], shape, g, activate }
    }
    function render() {
      if (disposed) return
      const { sourceRevision, generation, selection } = owner.state()
      const changed = stamp.sourceRevision !== sourceRevision
      const update = { sourceRevision, generation, selected: null }
      let restore
      if (changed) {
        const focused = rows?.find(row => row.g === doc.activeElement)
        tip.hide()
        marks = owner.marks(kind)
        stamp = { sourceRevision, generation }
        svg.replaceChildren()
        const drawing = drawRecords(svg, kind, owner.schema, marks)
        width = drawing.width
        height = drawing.height
        rows = drawing.rows.map(bind)
        if (focused) restore = (rows.find(row => row.id === focused.id) ?? rows[0])?.g
        update.hovered = update.focused = null
      }
      const pinned = new Set(selection?.members)
      rows.forEach(({ g }, i) => {
        const { members, label } = marks[i]
        const count = members.reduce((sum, id) => sum + Number(pinned.has(id)), 0)
        const whole = count === members.length
        const exact = whole && count === pinned.size
        const match = exact ? "exact" : whole ? "part" : count ? "mixed" : "none"
        g.dataset.match = match
        g.style.color = count ? "#ad431b" : pinned.size ? "#50797d" : "#136b71"
        for (const box of g.querySelectorAll("[data-cell],[data-bar]")) {
          box.style.stroke = count ? (box.hasAttribute("data-bar") ? "#542007" : "currentColor") : "none"
          box.style.strokeWidth = "2"
        }
        g.style.strokeDasharray = match === "mixed" ? "5 3" : ""
        const pressed = exact || (count ? "mixed" : false)
        const description = label + (pinned.size ? " · " + count + " of " + members.length + " pinned" : "")
        rows[i].pressed = pressed
        rows[i].label = description
        g.setAttribute("aria-pressed", String(pressed))
        g.setAttribute("aria-label", description)
        if (exact && selection.id === marks[i].id) update.selected = observed(i)
      })
      table.prepare({
        caption: title + " data", columns: showIds ? [...columns, "Record IDs"] : columns, total: rows.length,
        rows(offset, limit) {
          return rows.slice(offset, offset + limit).map(({ id, cells, pressed, label }, i) => {
            const values = cells.map(String)
            if (showIds) values.push(marks[offset + i].members.map(v => JSON.stringify(v)).join(", "))
            return { id, cells: values, pressed, label }
          })
        }
      })()
      observations.update(update)
      restore?.focus({ preventScroll: true })
    }
    function contributors() {
      guard()
      return { sourceRevision: stamp.sourceRevision, marks: marks.map(({ id, members }) => ({ id, members })) }
    }
    observations.subscribe(state => table.track(state.selected?.id ?? null, state.hovered?.id ?? state.focused?.id ?? null))
    const unsubscribe = owner.subscribe(render)
    try {
      render()
      container.appendChild(root)
    } catch (error) {
      unsubscribe()
      tip.dispose()
      observations.dispose()
      throw error
    }
    const Resize = doc.defaultView?.ResizeObserver
    const observer = Resize && new Resize(() => tip.hide())
    observer?.observe(plot)
    return {
      frame: owner, select, state: observations.state, subscribe: observations.subscribe,
      contributorFrame: contributors,
      semanticFrames() {
        guard()
        return declaredFrames(marks.length ? [{ id: kind, facts: [...facts] }] : [])
      },
      push(data) { guard(); return owner.push(data) },
      reset(data) { guard(); return owner.reset(data) },
      semanticScene(offset, limit) {
        guard()
        const scale = (svg.clientWidth || width) / width
        const pageRows = rows.map(({ id, cells, shape }) => ({
          id, cells: [...cells],
          shape: { ...shape, x: scale * shape.x, y: scale * shape.y, ...(shape.kind === "point"
            ? { radius: scale * shape.radius } : { width: scale * shape.width, height: scale * shape.height }) }
        }))
        return readingPage({ component, frameType: relation ? "network" : kind === "parallel-coordinates" ? "xy" : "ordinal",
          title, basis: "aggregate", scope: "record groups", columns, width: width * scale, height: height * scale,
          revision: stamp.sourceRevision }, pageRows, offset, limit)
      },
      dispose() {
        if (disposed) return
        disposed = true
        unsubscribe()
        observer?.disconnect()
        table.dispose()
        tip.dispose()
        observations.dispose()
        root.remove()
      }
    }
  }
}

export const mountIntersections = mount("intersections", "IntersectionChart")
export const mountParallelCoordinates = mount("parallel-coordinates", "ParallelCoordinates")
export const mountTrajectories = mount("trajectories", "TrajectoryChart")
export const mountWeightedMatrix = mount("weighted-matrix", "WeightedMatrix")
export const mountWeightedNetwork = mount("weighted-network", "WeightedNetwork")
