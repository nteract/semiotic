import { svgInterior } from "@semiotic-experiment/host-core/core/interior.js"
import { observeSize } from "./observe-size.mjs"
import { focusControl, previewOnFocus } from "@semiotic-experiment/host-core/core/keyboard.js"
import { keyedTable } from "@semiotic-experiment/host-core/core/keyed-table.js"
import { watchDisplay, systemInk } from "@semiotic-experiment/host-core/core/display.js"
import { semanticBox } from "@semiotic-experiment/host-core/core/semantic.js"
import { chartAnswers } from "./chart-answers.mjs"
import { openChartFrame, readAxes, readTitle, requestBrushes, ruledRecords, readUpdate } from "./chart-frame.mjs"
import { createTooltip } from "@semiotic-experiment/host-core/core/tooltip.js"
import { indexedReadings } from "./readings.mjs"
import { declaredFrames } from "./declared-frames.mjs"
import { createRecordFrame } from "./record-frame.mjs"
import { drawRecords } from "./record-geometry.mjs"
import { brushStrips } from "./brush-axes.mjs"

function mount(kind, component) {
  return async (container, request = {}, options = {}) => {
    const { frame, title: named, description, showIds = true, theme, styleRules, intent, axes, ...schema } = request
    const title = readTitle(named, component).text
    // A record view's axes come from its records. A request says only which of them a reader can brush.
    const stated = readAxes(axes)
    if (!stated.x || !stated.y || [stated.labels, stated.ticks, stated.extents].some(given => Object.keys(given).length))
      throw TypeError("A record view draws its axes from its records. Its request says only which of them to brush")
    const brushable = kind === "parallel-coordinates" ? "y" : kind === "intersections" ? "x" : undefined
    for (const key of Object.keys(stated.brushes)) if (key !== brushable) throw TypeError("This chart has no numeric " + key + " axis to brush")
    const brushing = stated.brushes[brushable]
    if (kind === "parallel-coordinates" && brushing?.extent) throw TypeError("Each measure has its own units. Set a first span with brush()")
    if (typeof showIds !== "boolean") throw TypeError("Expected boolean showIds")
    if (frame !== undefined && (!frame || Object.keys(schema).length)) throw TypeError("Supply a frame or its inputs")
    if ((options.animation ?? false) !== false || (options.renderer ?? "svg") !== "svg")
      throw TypeError("Record views support immediate SVG updates")
    const { tooltip } = options
    const owner = frame ?? createRecordFrame(schema)
    owner.marks(kind)
    // The code that draws a brush is fetched only for a request that asks for one.
    const chartBrushes = brushing && (await import("@semiotic-experiment/host-core/core/brush.js")).chartBrushes
    const presentation = await openChartFrame(kind, { axes: false, legend: false, theme, styleRules, intent }, options)
    const { observations } = presentation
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
    // Keep marks and answers in the same scrollable, responsive coordinate system.
    const stage = append(viewport, "div")
    stage.style.position = "relative"
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("role", "group")
    svg.setAttribute("aria-label", [title, description].filter(Boolean).join(". "))
    svg.style.cssText = "width:100%;display:block;background:white;font-family:system-ui"
    stage.appendChild(svg)
    function dismiss() {
      keyboardTarget = undefined
      observations.update({ hovered: null, focused: null })
    }
    const tip = createTooltip(plot, { idPrefix: "record-tip", onDismiss: dismiss, observations,
      plain: "padding:5px 9px;background:white;color:#16323d;border:1px solid #829da1;border-radius:4px;font:14px/1.4 system-ui" })
    plot.appendChild(tip.element)
    // ResizeObserver also reports the *initial* size. Keep the description
    // attached when focus or layout scrolls a keyboard target into view.
    let keyboardTarget
    function moved() {
      if (!tip.visible) return
      if (!keyboardTarget || doc.activeElement !== keyboardTarget) return tip.hide()
      const box = keyboardTarget.getBoundingClientRect()
      const clip = viewport.getBoundingClientRect()
      if (box.right < clip.left || box.left > clip.right || box.top > clip.bottom || box.bottom < clip.top)
        return tip.hide()
      tip.reposition(box)
    }
    viewport.onscroll = moved
    const details = append(root, "details")
    append(details, "summary", "Read as a table")
    const table = keyedTable(doc, {
      disclosure: details,
      onActivate(id) {
        byId.get(id)?.activate()
      }
    })
    details.append(table.element)
    const relation = kind.startsWith("weighted-")
    const facts = relation ? ["encodedValue", "linkedItems"] : kind === "trajectories"
      ? ["orderedObservations", "categoryMembership", "encodedValue"]
      : kind === "intersections" ? ["categoryMembership", "encodedValue"] : ["encodedValue"]
    const columns = ["Reading", relation ? "Weight" : "Count"]
    let marks, rows, byId, read, width, height, tabStop, look, layer, display, disposed = false, stamp = {}
    // The axes a brush can run along: each measure of parallel coordinates, and the counts of intersections.
    let numeric = []
    const strips = brushing && brushStrips(stage, [brushable], () =>
      ({ width, height, axes: numeric, accent: forced ? "Highlight" : look.ink("selection", "#ad431b") }))
    const tell = (brushed, held) => { observations.update({ brushed, brushing: held }) }
    let brushes = requestBrushes({}, {}, {}, () => undefined, observations), brushedAxes = ""
    /** Every measure of parallel coordinates holds a brush of its own, reported under its name. The counts of intersections are `x`. */
    function brushAxes() {
      const names = numeric.map(axis => axis.name), next = JSON.stringify(names)
      if (!strips || next === brushedAxes) return
      const kept = brushes.brushed()
      brushes.dispose()
      const key = name => kind === "intersections" ? "x" : name
      brushes = chartBrushes(names.map(name => ({ ground: strips.ground(name), keys: { [brushable]: key(name) }, label: name + " brush",
        settings: { [brushable]: brushing } })), tell)
      brushedAxes = next
      const still = kept && Object.fromEntries(Object.entries(kept).filter(([held]) => names.some(name => key(name) === held)))
      if (still && Object.keys(still).length) brushes.set(still)
      tell(brushes.brushed(), false)
    }
    let forced = false, geometryRevision = 0
    const overlay = {
      get annotations() { return layer },
      annotate() {
        guard()
        layer?.paint(svg, {
          viewport: { width, height, plot: { x: 0, y: 0, width, height } },
          get marks() { return rows.map(({ id, shape }) => ({ id, box: semanticBox(shape) })) }
        })
      }
    }
    const answers = chartAnswers(overlay, () => { guard(); return stamp.sourceRevision }, () => stamp.generation)

    function style() {
      const system = forced ? systemInk(root) : undefined
      const records = ruledRecords(presentation, () => marks.map(({ id, label, value }) =>
        ({ id, category: label, value, mark: kind === "intersections" || kind === "weighted-matrix" ? "fill" : "line" })))
      look = presentation.place({ plot: { width, height }, records }, system).look
      svg.style.forcedColorAdjust = forced ? "none" : ""
      svg.style.setProperty("--record-paper", look.ink("surface", "white"))
      svg.style.setProperty("--record-ink", look.ink("text", "#163f49"))
      svg.style.setProperty("--record-guide", look.ink("grid", "#b6ccca"))
      svg.style.setProperty("--record-tint", system?.background ?? look.ink("grid", "#edf4f2"))
      svg.style.setProperty("--record-focus", look.ink("cursor", "#163f49"))
      svg.style.background = "var(--record-paper)"
      svg.style.fontFamily = look.font("system-ui")
    }
    function guard() { if (disposed) throw Error("Chart is disposed") }
    function observed(i) { return { id: rows[i].id, cells: rows[i].cells.map(String) } }
    function select(id) {
      guard()
      if (id !== null && !byId.has(id)) return false
      owner.select(kind, id)
      return true
    }
    // A non-interactive copy brings the inspected line above crossings
    // without moving its focus target or stealing the next pointer event.
    let foreground
    function isolate(id) {
      if (kind !== "parallel-coordinates") return
      foreground?.remove()
      foreground = undefined
      svg.style.removeProperty("--profile-opacity")
      const group = byId.get(id)?.g
      if (!group) return
      svg.style.setProperty("--profile-opacity", ".18")
      foreground = doc.createElementNS(svg.namespaceURI, "g")
      foreground.setAttribute("aria-hidden", "true")
      foreground.style.pointerEvents = "none"
      foreground.style.color = look.ink("cursor", "#163f49")
      for (const mark of group.children) foreground.append(mark.cloneNode(true))
      foreground.querySelector("polyline").setAttribute("stroke-width", "4")
      svg.append(foreground)
    }
    function show(i, g, event) {
      keyboardTarget = event ? undefined : g
      const { label, members } = marks[i]
      const state = look.states.get(marks[i].id)
      const title = state ? label + " · " + state : label
      const text = !showIds ? title : title + " · " + members.slice(0, 4).map(v => JSON.stringify(v)).join(", ") +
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
      function focusReading() {
        if (tabStop !== g) {
          tabStop?.setAttribute("tabindex", "-1")
          g.setAttribute("tabindex", "0")
          tabStop = g
        }
        g.style.outline = "2px solid var(--record-focus)"
        if (!previewOnFocus(g)) return
        show(i, g)
        observations.update({ hovered: null, focused: observed(i) })
      }
      g.onfocus = focusReading
      g.onblur = () => {
        keyboardTarget = undefined
        g.style.outline = ""
        tip.hide()
        observations.update({ focused: null })
      }
      g.onkeydown = e => {
        if (e.key === "Escape") {
          tip.hide()
          dismiss()
          return
        }
        const shift = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
        if (shift) rows[(i + shift + rows.length) % rows.length].g.focus()
        else if (e.key === "Enter" || e.key === " ") activate()
        else return
        e.preventDefault()
      }
      return { id, cells: [label, value], shape, g, activate, focusReading, boxes: g.querySelectorAll("[data-cell],[data-bar]") }
    }
    function render(restyle = false) {
      if (disposed) return
      const { sourceRevision, generation, selection } = owner.state()
      const changed = stamp.sourceRevision !== sourceRevision
      const update = { sourceRevision, generation, selected: null }
      let restore
      if (changed) {
        const focused = rows?.find(row => row.g === doc.activeElement)
        tip.hide()
        answers.sourceChanged()
        marks = owner.marks(kind)
        stamp = { sourceRevision, generation }
        svg.replaceChildren()
        const drawing = drawRecords(svg, kind, owner.schema, marks)
        width = drawing.width
        height = drawing.height
        numeric = drawing.axes
        stage.style.minWidth = Math.round(width * .78) + "px"
        rows = drawing.rows.map(bind)
        read = indexedReadings(rows.map(({ id, cells, shape }) => ({ id, cells, shape })))
        byId = new Map(rows.map(row => [row.id, row]))
        tabStop = rows[0]?.g
        if (focused) restore = byId.get(focused.id)?.g ?? tabStop
        update.hovered = update.focused = null
      }
      if (changed || restyle) style()
      const pinned = new Set(selection?.members)
      rows.forEach(({ g, boxes }, i) => {
        const { members, label } = marks[i]
        const count = members.reduce((sum, id) => sum + Number(pinned.has(id)), 0)
        const whole = count === members.length
        const exact = whole && count === pinned.size
        const match = exact ? "exact" : whole ? "part" : count ? "mixed" : "none"
        g.dataset.match = match
        const rule = forced ? undefined : look.style(i)
        const normal = forced ? look.ink("text") : rule?.fill ?? rule?.stroke ?? look.ink("series", "#136b71")
        g.style.color = count ? look.ink("selection", "#ad431b") : pinned.size ? look.ink("muted", "#50797d") : normal
        g.style.opacity = kind === "parallel-coordinates" && !forced
          ? "min(var(--profile-opacity,1)," + (count ? 1 : rule?.opacity ?? (pinned.size ? .28 : 1)) + ")"
          : count ? "1" : String(rule?.opacity ?? 1)
        if (changed || restyle) {
          const state = look.states.get(marks[i].id)
          if (state) g.dataset.state = state
          else delete g.dataset.state
          for (const fill of rows[i].interiors ?? []) {
            fill.pattern?.remove()
            fill.rect.setAttribute("fill", "currentColor")
          }
          rows[i].interiors = rule?.tile ? Array.from(g.querySelectorAll('rect[fill="currentColor"]'),
            rect => ({ rect, pattern: svgInterior(rect, rule.tile, "currentColor") })) : undefined
        }
        for (const box of boxes) {
          box.style.stroke = count ? (box.hasAttribute("data-bar") ? look.ink("text", "#542007") : "currentColor") : "none"
          box.style.strokeWidth = "2"
        }
        g.style.strokeDasharray = match === "mixed" ? "5 3" : rule?.dash?.join(" ") ?? ""
        const pressed = exact || (count ? "mixed" : false)
        const description = label + (g.dataset.state ? " · " + g.dataset.state : "") + (pinned.size ? " · " + count + " of " + members.length + " pinned" : "")
        rows[i].pressed = pressed
        rows[i].label = description
        g.setAttribute("aria-pressed", String(pressed))
        g.setAttribute("aria-label", description)
        if (exact && selection.id === marks[i].id) update.selected = observed(i)
      })
      table.prepare({
        caption: title + " data", columns: [...columns, ...(showIds ? ["Record IDs"] : []), ...(look.states.size ? ["Data state"] : [])], total: rows.length,
        rows(offset, limit) {
          return rows.slice(offset, offset + limit).map(({ id, cells, pressed, label }, i) => {
            const values = cells.map(String)
            if (showIds) values.push(marks[offset + i].members.map(v => JSON.stringify(v)).join(", "))
            if (look.states.size) values.push(look.states.get(id) ?? "settled")
            return { id, cells: values, pressed, label }
          })
        }
      })()
      if (changed) overlay.annotate()
      observations.update(update)
      restore?.focus({ preventScroll: true })
      brushAxes()
      strips?.placed()
    }
    function contributors() {
      guard()
      return { sourceRevision: stamp.sourceRevision, marks: marks.map(({ id, members }) => ({ id, members })) }
    }
    observations.subscribe(state => {
      const id = state.hovered?.id ?? state.focused?.id ?? null
      table.track(state.selected?.id ?? null, id)
      isolate(id)
    })
    const unsubscribe = owner.subscribe(() => render())
    let observer, resizeFrame
    function dispose() {
      if (disposed) return
      disposed = true
      unsubscribe()
      observer?.disconnect()
      if (resizeFrame !== undefined) doc.defaultView.cancelAnimationFrame(resizeFrame)
      display?.dispose()
      brushes.dispose()
      strips?.dispose()
      layer?.dispose()
      table.dispose()
      tip.dispose()
      presentation.dispose()
      root.remove()
    }
    try {
      layer = presentation.annotations?.(doc)
      display = watchDisplay(doc.defaultView, state => {
        if (state.forcedColors === forced) return
        forced = state.forcedColors
        render(true)
      })
      forced = display.state().forcedColors
      container.appendChild(root)
      render()
      // Moving a tooltip can change the observed layout, especially with
      // wrapped labels. Wait for resize delivery to finish before writing.
      observer = observeSize(plot, () => {
        if (!tip.visible || resizeFrame !== undefined) return
        resizeFrame = doc.defaultView.requestAnimationFrame(() => {
          resizeFrame = undefined
          moved()
        })
      })
    } catch (error) {
      dispose()
      throw error
    }
    return {
      highlightSurface() {
        // The semantic anchor alone cannot describe a mirrored cell or a whole trajectory.
        const scale = (svg.clientWidth || width) / width
        return { element: stage, tableFocus: table.focus, highlightRows: table.highlightRows,
          markId(active) { return rows.find(row => row.g === active)?.id },
          focusMark(id, preview = true) {
            const row = byId.get(id)
            if (row?.g.matches(":focus")) row.focusReading()
            else if (row) focusControl(row.g, preview)
          },
          subscribeGeometry: observations.subscribeGeometry,
          // A push can make a fully selected mark mixed without changing the
          // frame's selection. Only explicit writes replace that selection.
          subscribeSelection(listener) {
            let prior = owner.state().selection
            return owner.subscribe(({ selection }) => {
              if (selection === prior) return
              const previous = prior
              prior = selection
              if (selection && byId.has(selection.id)) listener(selection.id)
              else if (previous) listener(null)
            })
          },
          paths(id) {
            const row = byId.get(id)
            if (!row) return
            const path = new doc.defaultView.Path2D()
            const line = row.g.querySelector("line, polyline")
            if (row.boxes.length) {
              for (const box of row.boxes) {
                const { x, y, width, height } = box.getBBox()
                path.rect(x * scale, y * scale, width * scale, height * scale)
              }
            } else if (line?.points) {
              for (const point of line.points) path.lineTo(point.x * scale, point.y * scale)
            } else if (line) {
              path.moveTo(line.x1.baseVal.value * scale, line.y1.baseVal.value * scale)
              path.lineTo(line.x2.baseVal.value * scale, line.y2.baseVal.value * scale)
            } else return
            return [path]
          } }
      },
      frame: owner, select, state: observations.state, subscribe: observations.subscribe,
      /** Brush these spans, each under the name of its measure (or `x` for counts), or clear every brush with null. */
      brush(next) {
        guard()
        brushes.set(next)
      },
      ...answers.members,
      get intent() { return presentation.intent },
      get geometryRevision() { return geometryRevision },
      /** Change the theme and style rules in place. A member left out stays as it is. Resolves with the theme's diagnostics. */
      async update(change) {
        guard()
        const patch = readUpdate(change)
        if (patch) {
          await presentation.restyle(patch)
          geometryRevision++
        }
        render(true)
        observations.geometryChanged()
        return presentation.diagnostics
      },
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
        // Uniform SVG scaling preserves order. Only scale the requested page.
        const page = read({ component, frameType: relation ? "network" : kind === "parallel-coordinates" ? "xy" : "ordinal",
          title, basis: "aggregate", scope: "record groups", columns, width: width * scale, height: height * scale,
          revision: stamp.sourceRevision }, offset, limit)
        for (const row of page.table.rows) {
          const { shape } = row
          row.cells = [...row.cells]
          row.shape = { ...shape, x: scale * shape.x, y: scale * shape.y, ...(shape.kind === "point"
            ? { radius: scale * shape.radius } : { width: scale * shape.width, height: scale * shape.height }) }
        }
        return page
      },
      dispose
    }
  }
}

export const mountIntersections = mount("intersections", "IntersectionChart")
export const mountParallelCoordinates = mount("parallel-coordinates", "ParallelCoordinates")
export const mountTrajectories = mount("trajectories", "TrajectoryChart")
export const mountWeightedMatrix = mount("weighted-matrix", "WeightedMatrix")
export const mountWeightedNetwork = mount("weighted-network", "WeightedNetwork")
