import { plainJson } from "@semiotic-experiment/host-core/core/theme.js"
import { createTimeChart } from "./time.mjs"
import { loadBrushes, readTitle } from "./chart-frame.mjs"
import { rectFurniture, rectMembers, rectObservations, rectSetting, sparklineBox } from "./rect-members.mjs"
import { createRectView, loadRectAnimation, loadRectPresentation } from "./rect-view.mjs"

const given = fields => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

/** Cumulative changes in step order or at explicitly timed positions. */
export async function mountWaterfall(container, request = {}, options = {}) {
  const { data, x = "step", plot: stated, title: named,
    description, animation, capacity = 50000, initialValue, positiveColor, negativeColor, gap,
    connectors = false, idField, xField, valueField, units, theme, styleRules, intent, axes, legend, mode, inline, ...unknown } = request
  if (idField !== undefined && (typeof idField !== "string" || !idField.trim())) throw TypeError("Expected a nonempty idField")
  if (typeof connectors !== "boolean") throw TypeError("Expected a boolean connectors option")
  const title = readTitle(named).text
  if (Object.keys(unknown).length) throw TypeError("Unknown waterfall option " + Object.keys(unknown)[0])
  if (x !== "step" && x !== "time") throw TypeError("Waterfall x must be step or time")
  if (data !== undefined && !Array.isArray(data)) throw TypeError("Expected a data array")
  const setting = rectSetting({ mode, inline, axes, legend }, options)
  const plot = stated ?? (setting.sparkline ? { ...sparklineBox } : { width: 540, height: 240 })
  const { furniture, asked } = rectFurniture({ axes: setting.axes, legend: setting.legend })
  const observations = rectObservations(options)
  function normalize(row, position) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw TypeError("Expected a waterfall row")
    const id = idField === undefined ? (row.id === undefined ? "step-" + (position + 1) : row.id) : row[idField]
    if (idField !== undefined && (!Object.hasOwn(row, idField) || typeof id !== "string" || !id.trim()))
      throw TypeError("Expected a string record ID at " + idField)
    const coordinate = xField !== undefined ? row[xField] : x === "time" ? (row.time ?? row.x) : (row.step ?? row.x)
    const time = x === "step" ? position : coordinate instanceof Date ? coordinate.getTime() : coordinate
    const step = x === "step" && coordinate != null ? String(coordinate) : row.category
    const delta = valueField !== undefined ? row[valueField] : Object.hasOwn(row, "value") ? row.value : row.y
    return { id, time, ...(delta !== undefined && { value: delta }), ...(step !== undefined && { category: step }) }
  }
  const open = rows => createTimeChart(given({ chart: "waterfall", plot, capacity, initialValue, gap, positiveColor, negativeColor,
    data: rows?.map(normalize) }), { source: options.source })
  let owner = await open(data)
  let sequence = data?.length ?? 0
  // A reset opens a new owner, whose revisions start over. A reader's never go back.
  let revisions = 0, resetting = Promise.resolve(), disposed = false
  const committed = scene => revisions ? { ...scene, revision: scene.revision + revisions } : scene
  const snapshot = () => committed(owner.snapshot())
  let presentation, view, members
  // The revision of the data the view last drew, and the scene it was drawn from.
  let revision = 0, shown
  let enabled = connectors, drawn = [], pending, shapes, svg, lines
  function visitGaps(records, geometry, line) {
    for (let i = 1; i < records.length; i++) {
      const from = records[i - 1], to = records[i]
      if (from.after !== to.before) continue
      const a = geometry(from), b = geometry(to)
      if (!a || !b) continue
      const right = a.x + a.width, otherRight = b.x + b.width
      if (right >= b.x && otherRight >= a.x) continue
      const endAtTop = from.value >= 0, startAtTop = to.value < 0
      const end = endAtTop ? a.y : a.y + a.height
      const start = startAtTop ? b.y : b.y + b.height
      // During a transition each end must actually reach the join.
      if (Math.abs(end - start) > 1e-7) continue
      // At a peak or valley put the outer edge of the stroke flush
      // with both bars. Continuing steps meet on its centerline.
      const inset = endAtTop === startAtTop ? (endAtTop ? .5 : -.5) : 0
      line(right < b.x ? right : a.x, right < b.x ? b.x : otherRight, (end + start) / 2 + inset)
    }
  }
  function drawConnectors() {
    lines?.remove()
    lines = undefined
    if (!enabled || drawn.length < 2) return
    const group = svg("g", { "data-layer": "connectors", "aria-hidden": "true", "pointer-events": "none" })
    visitGaps(drawn, mark => mark, (x1, x2, y) => {
      group.append(svg("line", { x1, x2, y1: y, y2: y, stroke: "#355c66", "stroke-width": 1, "pointer-events": "none" }))
    })
    if (group.childElementCount) { shapes.before(group); lines = group }
  }
  function paint(packet, flags, scene) {
    if (scene.rows.length !== scene.marks.length) {
      const indices = new Map(scene.rows.map((row, i) => [row.id, i]))
      for (const mark of packet.upsert) mark.sourceIndex = indices.get(mark.id)
    }
    // Preserve the raw values behind the formatted labels on the drawn
    // marks. The owner may have moved past this scene during a pause.
    packet.upsert.forEach((mark, i) => {
      const row = scene.rows[mark.sourceIndex ?? i]
      const change = scene.marks[i]
      mark.coordinate = x === "time" ? row.time : row.category ?? row.id
      mark.before = change.baseline
      mark.after = change.cumEnd
    })
    // Rust's waterfall packet has the entire target in arrival order. Only
    // publish it when the corresponding bars reach the view, including resume.
    pending = packet.upsert
    revision = packet.revision
    shown = scene
    view.present({ ...packet, ...flags, source: members.source })
  }
  function show(scene, sourceChanged = true, whole = false) {
    presentation.apply(scene)
    if (sourceChanged) members.changed(whole)
    paint(presentation.present(), { sourceChanged }, scene)
    return scene
  }
  try {
    if (![plot.width, plot.height].every(n => Number.isFinite(n) && n > 0)) throw new RangeError("Expected a positive plot width and height")
    await Promise.all([loadBrushes(asked.brushes), loadRectAnimation({ animation, ...options }.animation)])
    presentation = await loadRectPresentation(options.viewSource, options.format)
    const initial = owner.snapshot()
    presentation.open(given({ chart: "waterfall", plot, title, description, x, positiveColor, negativeColor, theme, styleRules, intent,
      units: units === undefined ? undefined : plainJson(units) }),
      initial, furniture)
    const first = presentation.present()
    const receipt = first.intent
    view = createRectView(container, { animation, ...options, inline: setting.inline, reading: setting.reading, observations,
      title: first.title, description: first.description,
      linkRow(mark) {
        return { cells: [mark.coordinate, mark.value], details: { change: { before: mark.before, after: mark.after } } }
      },
      drawUnderlay(ctx, order, marks, geometry) {
        if (!enabled) return
        ctx.strokeStyle = "#355c66"
        ctx.lineWidth = 1
        ctx.beginPath()
        visitGaps(order.map(id => marks.get(id)), mark => geometry(mark.id), (x1, x2, y) => {
          ctx.moveTo(x1, y)
          ctx.lineTo(x2, y)
        })
        ctx.stroke()
      },
      onDraw(group, element) {
        if (!pending) return
        shapes = group
        svg = element
        drawn = pending
        pending = undefined
        drawConnectors()
      },
      columns: first.columns, viewport: first.viewport,
      semantics: (offset, limit) => presentation.semantics(offset, limit) })
    members = rectMembers(view, observations, () => revision, (look, rules) => {
      // A refused look throws here and leaves the one in force.
      const report = presentation.restyle(plainJson({ theme: look, styleRules: rules }))
      paint(presentation.present(), { sourceChanged: false }, shown)
      return report.diagnostics
    }, setting, {
      look: { theme, styleRules }, asked, format: options.format,
      // The running total up the chart, and the times across it when the steps are times.
      ground: () => view.brushSurface(() => {
        const { xDomain, yDomain } = shown, { width, height } = view.viewport.plot
        return { x: x === "time" && xDomain ? { domain: xDomain, range: [0, width] } : undefined,
          y: yDomain ? { domain: yDomain, range: [height, 0] } : undefined }
      }, x === "time" ? ["x", "y"] : ["y"]),
      settings: {
        connectors(value) {
          if (disposed) throw Error("Chart is disposed")
          if (typeof value !== "boolean") throw TypeError("Expected a boolean connectors option")
          if (value !== enabled) { enabled = value; drawConnectors(); view.redrawDecoration() }
        }
      }
    })
    paint(first, { initial: true, sourceChanged: false }, initial)
    await view.animation?.ready
    return members.handle({
      get animation() { return view.animation },
      // Read the visible changes, including while a newer presentation is paused.
      ...(idField !== undefined && { contributorFrame() {
        return { sourceRevision: observations.state().sourceRevision,
          marks: Array.from(view.highlightSurface().readMarks().rows, ({ id }) => ({ id, members: [id] })) }
      } }),
      get presentationError() { return presentation.formatError ?? view.presentationError },
      /** What the view did with the request's intent. Undefined without one. */
      intent: receipt,
      semanticScene(offset, limit) {
        const reading = presentation.semantics(offset, limit)
        reading.sourceGeneration = members.source.generation
        reading.evidence.presentation = view.readingPresentation
        return reading
      },
      push(rows) {
        const batch = Array.isArray(rows) ? rows : [rows]
        const scene = committed(owner.push(batch.map((row, i) => normalize(row, sequence + i))))
        sequence += batch.length
        if (batch.length) return show(scene)
        // An empty batch still advances the owner's revision. Nothing is redrawn.
        presentation.apply(scene)
        presentation.present()
        revision = scene.revision
        members.changed()
        view.present({ revision, sourceChanged: false, source: members.source })
        return scene
      },
      /**
       * Replace every retained reading. The owner has no reset of its own, so a
       * new one is opened on `rows` and takes its place when it is ready.
       * Resets apply in the order they were asked for; a refused one leaves the
       * chart as it was. Rows pushed while one is pending are replaced with the rest.
       */
      reset(rows = []) {
        const settled = resetting.then(async () => {
          if (!Array.isArray(rows)) throw TypeError("Expected a data array")
          const next = await open(rows)
          // Nobody is waiting for a reset that a disposal overtook.
          if (disposed) { next.dispose(); throw new DOMException("Chart is disposed", "AbortError") }
          const scene = next.snapshot()
          revisions = snapshot().revision + 1 - scene.revision
          owner.dispose()
          owner = next
          sequence = rows.length
          return show(committed(scene), true, true)
        })
        resetting = settled.catch(() => {})
        return settled
      },
      snapshot,
      dispose() { disposed = true; view.dispose(); presentation.dispose(); owner.dispose(); observations.dispose() }
    })
  } catch (error) {
    view?.dispose()
    presentation?.dispose()
    owner.dispose()
    observations.dispose()
    throw error
  }
}
