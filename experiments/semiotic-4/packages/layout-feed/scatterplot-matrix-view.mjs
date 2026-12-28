import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
// A scatterplot matrix is a composition, not a chart of its own: a plot for
// each pair of fields, a histogram for each field, and one link between
// them. Hover, pin, legend and brush all come from the link.
import { keyedTable } from "@semiotic-experiment/host-core/core/keyed-table.js"
import { retainSeries, seriesFilter } from "@semiotic-experiment/host-core/core/series.js"
import { indexedReadings } from "./readings.mjs"
import { framePlot, legendInteractionOf, openChartFrame, splitFrameRequest, readUpdate } from "./chart-frame.mjs"
import { categoryOf, hiddenNote, legendFilter, shownPoints } from "./solver-furniture.mjs"
import { seriesColor } from "./solver-geometry.mjs"
import { mountPlot } from "./author-view.mjs"
import { mountCountChart } from "./count-view.mjs"
import { linkCharts } from "./linked.mjs"

/** The space between two panels and the least a panel's side can be, in pixels. */
const gap = 8, smallest = 24
/**
 * The most fields a matrix draws, which is that number squared in charts on
 * the page, the most rows, and the most points across its plots: its rows
 * times its pairs of fields.
 */
export const MAX_MATRIX_FIELDS = 6
export const MAX_MATRIX_ROWS = 4096
export const MAX_MATRIX_POINTS = 30000
/** The most style rules one chart takes. The engine holds the same cap. */
const MAX_STYLE_RULES = 64
const brushModes = ["crossfilter", "intersect", "union"]
const unseen = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0"
const columns = ["X", "Y"]
const round = n => Number(n.toPrecision(12))
const some = (n, noun) => n + " " + noun + (n === 1 ? "" : "s")
/** The name a panel is linked, brushed and saved under. */
const panelName = (x, y) => JSON.stringify([x, y])
/** The categories of some rows, in the order they first appear. */
function named(rows) {
  const seen = new Set()
  for (const { category } of rows) if (category !== undefined) seen.add(category)
  return Array.from(seen, label => ({ label }))
}

function readSeries(series) {
  if (!Array.isArray(series)) throw new TypeError("Expected scatterplot matrix series")
  const names = series.map(name => {
    if (typeof name !== "string" || !name.trim()) throw new TypeError("Expected a scatterplot matrix series name")
    return name
  })
  if (new Set(names).size !== names.length) throw new TypeError("Duplicate scatterplot matrix series")
  if (names.length > MAX_MATRIX_FIELDS) throw new RangeError("Scatterplot matrix field limit exceeded")
  return names
}

function readRows(rows, fields) {
  if (!Array.isArray(rows)) throw new TypeError("Expected scatterplot matrix rows")
  if (rows.length > MAX_MATRIX_ROWS) throw new RangeError("Scatterplot matrix row limit exceeded")
  if (rows.length * fields * (fields - 1) > MAX_MATRIX_POINTS) throw new RangeError("Scatterplot matrix point limit exceeded")
  const seen = new Set()
  const read = rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a scatterplot matrix row")
    const { id, values, category, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown scatterplot matrix field " + Object.keys(rest)[0])
    if (typeof id === "string" ? !id : !Number.isSafeInteger(id)) throw new TypeError("Expected a scatterplot matrix row id")
    if (!Array.isArray(values)) throw new TypeError("Expected scatterplot matrix values")
    if (values.length !== fields || !values.every(Number.isFinite))
      throw new TypeError("Expected a finite value for each scatterplot matrix series")
    if (category != null && (typeof category !== "string" || !category.trim())) throw new TypeError("Expected a category name")
    // Every panel knows a row by the same text, so a mark in one finds its row in the others.
    const key = String(id)
    if (seen.has(key)) throw new TypeError("Duplicate scatterplot matrix row " + key)
    seen.add(key)
    return { id: key, values: values.slice(), ...categoryOf(category) }
  })
  if (read.some(row => row.category === undefined) && read.some(row => row.category !== undefined))
    throw new TypeError("Expected a category on every scatterplot matrix row or on none")
  return read
}

/** The request's `data`, which `reset` takes too. */
function readData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected scatterplot matrix data with series")
  const { series: givenSeries, rows: given = [], ...rest } = data
  if (Object.keys(rest).length) throw new TypeError("Unknown scatterplot matrix data " + Object.keys(rest)[0])
  const series = readSeries(givenSeries)
  return { series, rows: readRows(given, series.length) }
}

/**
 * A field's bins: about eight, on round edges, with every value inside
 * them. Every panel of the field is drawn between the first edge and the last.
 */
function binsOf(rows, field) {
  let low = Infinity, high = -Infinity
  for (const { values } of rows) {
    low = Math.min(low, values[field])
    high = Math.max(high, values[field])
  }
  if (!rows.length) [low, high] = [0, 1]
  if (low === high) [low, high] = [low - .5, high + .5]
  const rough = (high - low) / 8
  if (!Number.isFinite(rough) || !(rough > 0)) throw new RangeError("Excessive range in a scatterplot matrix series")
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = round([1, 2, 2.5, 5, 10].map(m => m * power).find(size => size >= rough) ?? 10 * power)
  const start = round(Math.floor(low / step) * step)
  const bins = Math.floor(round((high - start) / step)) + 1
  return { start, step, bins, extent: [start, round(start + bins * step)] }
}

/** What a request said of the matrix's axes: which edges draw ticks, and how many each asks for. */
function readEdges(axes) {
  if (axes === undefined || typeof axes === "boolean") return { x: axes !== false, y: axes !== false, ticks: {} }
  if (axes === null || typeof axes !== "object" || Array.isArray(axes)) throw new TypeError("Expected axes to be a boolean or { x, y }")
  const edges = { x: true, y: true, ticks: {} }
  for (const [key, stated] of Object.entries(axes)) {
    if (key !== "x" && key !== "y") throw new TypeError("A scatterplot matrix has an x and a y axis for each panel, and no " + key)
    if (typeof stated === "boolean") edges[key] = stated
    else if (stated === null || typeof stated !== "object" || Array.isArray(stated))
      throw new TypeError("Expected axes." + key + " to be a boolean or { ticks, draw }")
    else for (const [member, value] of Object.entries(stated)) {
      // A panel's axes are named by its two fields and run to their limits, and the brush belongs to the link between panels.
      if (member === "draw" && typeof value === "boolean") edges[key] = value
      else if (member === "ticks") edges.ticks[key] = value
      else throw new TypeError(member === "brush" ? "A scatterplot matrix takes its brush as a member of its own"
        : "A scatterplot matrix takes ticks and draw for axes." + key + ", not " + member)
    }
  }
  return edges
}

export async function mountScatterplotMatrix(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Scatterplot matrix", description, animation, brush = false, ...unknown } = own
  if (Object.keys(unknown).length) throw new TypeError("Unknown scatterplot matrix option " + Object.keys(unknown)[0])
  const animate = selectAnimation(options.animation, animation)
  if (shared.mode !== undefined || shared.inline !== undefined) throw new TypeError("A scatterplot matrix is not drawn in a line of text")
  if (brush !== false && !brushModes.includes(brush)) throw new TypeError("Expected brush as crossfilter, intersect, union or false")
  if (options.format != null && typeof options.format !== "object") throw new TypeError("Expected format to be an object of functions by field")
  for (const key of ["onChange", "onError"])
    if (options[key] !== undefined && typeof options[key] !== "function") throw new TypeError("Expected " + key + " to be a function")
  const interaction = legendInteractionOf(shared, true)
  const edges = readEdges(shared.axes)
  const { width, height } = framePlot(shared, plot, { width: 480, height: 360 })
  let { series, rows } = readData(data)
  const doc = container.ownerDocument
  const scope = options.scope ?? "scatterplot-matrix"
  // The frame reads the look every panel is drawn in, so the one legend is drawn in the panels' colors.
  const frame = await openChartFrame("scatterplot-matrix", { theme: shared.theme, styleRules: shared.styleRules, intent: shared.intent,
    legend: shared.legend, axes: false }, { viewSource: options.viewSource }, { furnished: true, plot: { width, height }, interaction })
  const format = options.format ?? {}
  const word = (field, value) => typeof format[field] === "function" ? String(format[field](value)) : String(value)
  const listeners = new Set()
  if (options.onChange) listeners.add(options.onChange)
  // A change of rows is a new generation of marks: none of the ones drawn before is kept.
  let revision = 0, generation = 0, disposed = false
  // The categories a reader has taken out of the drawing through the legend.
  let hidden = new Set()
  let shown = rows
  // Each category's place in the palette. A category keeps its place while it is in the data, hidden or not.
  let palette = []
  let grid, motion, look, readings, reported, queue = Promise.resolve()
  const attachment = Symbol("matrix")

  const root = doc.createElement("div")
  root.dataset.matrix = ""
  const status = doc.createElement("div")
  status.setAttribute("role", "status")
  status.setAttribute("aria-live", "polite")
  status.dataset.reading = ""
  status.style.cssText = unseen
  const key = doc.createElement("div")
  const panels = doc.createElement("div")
  panels.setAttribute("role", "group")
  panels.setAttribute("aria-label", title)
  if (description) panels.setAttribute("aria-description", description)
  panels.dataset.panels = ""
  panels.style.cssText = "max-width:100%;overflow:auto"
  const summary = doc.createElement("p")
  const details = doc.createElement("details")
  details.style.overflowX = "auto"
  const toggle = doc.createElement("summary")
  toggle.textContent = "Chart data"
  const table = keyedTable(doc, { disclosure: details, rowAttribute: "data-source-id", onActivate: id => pin(id) })
  details.append(toggle, table.element)
  root.append(status, key, panels, summary, details)

  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function say(text) { status.textContent = text }
  function fail(error) {
    if (options.onError) options.onError(error)
    else queueMicrotask(() => { throw error })
  }

  /** What one panel is asked to draw: a plot of two fields, or one field's histogram. */
  function panelRequest(x, y, lattice) {
    const { series: fields, bins } = lattice
    const across = fields.indexOf(x), up = fields.indexOf(y), last = fields.length - 1
    const worn = { theme: frame.authored.theme, styleRules: frame.authored.styleRules }
    const brushed = brush === false ? {} : { brush: true }
    // A bar counts the rows of every category together, so beside colored points it wears no category's color.
    // The rule comes first: one the author wrote for the same bars still wins.
    const authored = worn.styleRules ?? []
    const counted = lattice.grouped && authored.length < MAX_STYLE_RULES
      ? { ...worn, styleRules: [{ when: true, style: { fill: "var(--semiotic-neutral)" } }, ...authored] } : worn
    if (x === y) return {
      histogram: true,
      request: { chart: "histogram", idField: "id", xField: "value", x: { start: bins[across].start, step: bins[across].step, bins: bins[across].bins },
        capacity: MAX_MATRIX_ROWS, legend: false, inline: true, ...counted, axes: { x: { draw: edges.x && up === last, ...brushed }, y: false } },
      options: { plot: lattice.plot, title: "Distribution of " + x, source: options.source, viewSource: options.viewSource, animation: false,
        format: { x: format[x] }, tooltip: options.tooltip ?? (({ text }) => x + " · " + text) },
      records: list => list.map(row => ({ id: row.id, value: row.values[across] }))
    }
    const axis = (field, drawn, dim) => ({ label: fields[field], extent: bins[field].extent, draw: drawn,
      ...(edges.ticks[dim] !== undefined && { ticks: edges.ticks[dim] }), ...brushed })
    return {
      request: { title: y + " by " + x, plot: lattice.plot, id: "id", x: row => row.values[across], y: row => row.values[up],
        // A panel is a fraction of a chart, and its points are drawn to its size.
        radius: Math.min(4, Math.max(2, Math.min(lattice.plot.width, lattice.plot.height) / 40)),
        // The matrix keeps the palette, so every panel draws a category in the color its one legend shows.
        ...(lattice.grouped && { colorBy: "category", mark: (row, { base }) => ({ ...base, fill: lattice.fills.get(row.category) }) }),
        legend: false, ...worn,
        axes: { x: axis(across, edges.x && up === last, "x"), y: axis(up, edges.y && across === 0, "y") } },
      options: { embedded: true, viewSource: options.viewSource, format: { x: format[x], y: format[y] },
        tooltip: options.tooltip ?? (({ id, cells }) => {
          const category = lattice.categories.get(id)
          return id + " · " + x + " " + cells[1] + ", " + y + " " + cells[2] + (category === undefined ? "" : " · " + category)
        }) },
      records: list => list
    }
  }

  /** The color each palette entry is drawn in, under the theme in force, by category. */
  function colors(entries, plot) {
    const placed = frame.place({ plot, series: entries }).look
    return new Map(entries.map((entry, i) => [entry.label, placed.series(i, entry.fill)]))
  }

  /**
   * Mount every panel and link them. Nothing of the matrix in place changes
   * until all of it is drawn, so a refused request leaves the last one standing.
   */
  async function build(next, resume) {
    const fields = next.series.length
    const side = (whole, name) => {
      const each = (whole - gap * (fields - 1)) / Math.max(1, fields)
      if (!(each >= smallest)) throw new RangeError("Expected a plot " + name + " enough for " + fields + " panels of " + smallest + " pixels")
      return each
    }
    const solved = shownPoints(next.rows, next.hidden)
    const each = { width: side(width, "wide"), height: side(height, "tall") }
    // A category that stays in the data keeps the color it had.
    const entries = retainSeries(palette, named(next.rows), seriesColor)
    const lattice = { series: next.series, plot: each, fills: colors(entries, each),
      bins: next.series.map((_, field) => binsOf(next.rows, field)), grouped: solved.groups.names.length > 0,
      categories: new Map(next.rows.map(row => [row.id, row.category])) }
    const stage = doc.createElement("div")
    stage.style.cssText = "position:relative;visibility:hidden;height:0;overflow:hidden"
    panels.append(stage)
    const cells = new Map()
    let links
    const discard = () => {
      links?.dispose()
      for (const cell of cells.values()) cell.chart.dispose()
      stage.remove()
    }
    try {
      const asked = []
      for (const y of next.series) for (const x of next.series) {
        const element = doc.createElement("div")
        element.dataset.panel = panelName(x, y)
        element.style.cssText = "position:absolute"
        stage.append(element)
        const { histogram, request: cellRequest, options: cellOptions, records } = panelRequest(x, y, lattice)
        asked.push((histogram ? mountCountChart : mountPlot)(element, { ...cellRequest, data: records(solved.rows) }, cellOptions)
          .then(chart => { cells.set(panelName(x, y), { x, y, histogram: Boolean(histogram), element, chart, records }) }))
      }
      const refused = (await Promise.allSettled(asked)).find(result => result.status === "rejected")
      if (refused) throw refused.reason
      guard()
      // Each panel says where its plot sits among its own ticks. The panels are laid on one lattice of plots.
      const margin = { left: 0, top: 0, right: 0, bottom: 0 }
      for (const cell of cells.values()) {
        const { evidence } = cell.chart.semanticScene(0, 1)
        cell.plot = evidence.plot
        margin.left = Math.max(margin.left, evidence.plot.x)
        margin.top = Math.max(margin.top, evidence.plot.y)
        margin.right = Math.max(margin.right, evidence.width - evidence.plot.x - evidence.plot.width)
        margin.bottom = Math.max(margin.bottom, evidence.height - evidence.plot.y - evidence.plot.height)
      }
      for (const cell of cells.values()) {
        cell.left = next.series.indexOf(cell.x) * (each.width + gap)
        cell.top = next.series.indexOf(cell.y) * (each.height + gap)
        cell.element.style.left = margin.left + cell.left - cell.plot.x + "px"
        cell.element.style.top = margin.top + cell.top - cell.plot.y + "px"
        // A tooltip reaches past its panel. The panel a reader is in is drawn over its neighbors.
        const raise = () => { for (const other of cells.values()) other.element.style.zIndex = other === cell ? "1" : "" }
        cell.element.addEventListener("pointerenter", raise)
        cell.element.addEventListener("focusin", raise)
        if (!cell.histogram) continue
        // A histogram counts on its own axis, so its field is named inside it.
        const caption = doc.createElement("span")
        caption.setAttribute("aria-hidden", "true")
        caption.dataset.field = ""
        caption.textContent = cell.x
        caption.style.cssText = "position:absolute;pointer-events:none;font:600 11px/1.3 system-ui,sans-serif;padding:0 3px;left:" +
          (cell.plot.x + 2) + "px;top:" + (cell.plot.y + 2) + "px;max-width:" + Math.max(0, each.width - 10) +
          "px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"
        cell.element.append(caption)
      }
      const outer = { width: margin.left + width + margin.right, height: margin.top + height + margin.bottom }
      const first = [...cells.values()].find(cell => !cell.histogram)
      const views = {}
      for (const [name, cell] of cells) views[name] = { chart: cell.chart, ...(!cell.histogram && { members: "id" }),
        ...(cell === first && frame.legend && interaction !== "filter" && entries.length > 0 && { legend: {
          container: key, title, entries: entries.map(entry => ({ ...entry, fill: lattice.fills.get(entry.label) })),
          series: row => lattice.categories.get(String(row.id)) } }) }
      links = await linkCharts(scope, views, { brush, source: options.indexSource, veil: options.veil, styles: options.styles, resume,
        onChange: () => { if (!disposed && links && grid?.links === links) changed() }, onError: fail })
      guard()
      return { cells, links, lattice, stage, margin, outer, palette: entries, solved, dispose: discard }
    } catch (error) {
      discard()
      throw error
    }
  }

  /** Put a built matrix in place of the one on the page. A reader may have used the legend while it was built. */
  function show(built, all) {
    const wanted = shownPoints(all, hidden)
    const last = grid
    if (last) {
      revision++
      generation++
    }
    // The matrix it replaces lets go of its brushes as it leaves. That is no change a listener should hear.
    grid = built
    last?.dispose()
    series = built.lattice.series
    rows = all
    shown = built.solved.rows
    hidden = built.solved.hidden
    palette = built.palette
    built.stage.style.cssText = "position:relative;width:" + built.outer.width + "px;height:" + built.outer.height + "px"
    if (wanted.hidden.size !== hidden.size || [...wanted.hidden].some(name => !hidden.has(name))) {
      redraw(wanted)
      grid.links.refresh().catch(fail)
    } else present()
  }

  /** Give every panel the rows that are left, in place. */
  function redraw(solved, all = rows) {
    grid.links.suspend()
    palette = retainSeries(palette, named(all), seriesColor)
    grid.lattice.fills = colors(palette, grid.lattice.plot)
    grid.lattice.categories = new Map(all.map(row => [row.id, row.category]))
    for (const cell of grid.cells.values()) cell.chart.reset(cell.records(solved.rows))
    rows = all
    shown = solved.rows
    hidden = solved.hidden
    revision++
    generation++
    present()
  }

  function present() {
    readings = undefined
    const all = named(rows)
    look = frame.place({ plot: grid.lattice.plot }).look
    filter?.toolbar?.update(palette.map(({ label }) => ({ label, fill: grid.lattice.fills.get(label) })), (_, fill) => fill, hidden)
    const surface = look.ink("surface", "Canvas")
    for (const caption of grid.stage.querySelectorAll("[data-field]")) {
      caption.style.color = look.ink("text", "")
      caption.style.background = "color-mix(in srgb, " + surface + " 80%, transparent)"
    }
    const grouped = all.length > 0
    table.prepare({ caption: title + " data", columns: ["Row", ...series, ...(grouped ? ["Category"] : [])], total: shown.length,
      rows: (offset, limit) => shown.slice(offset, offset + limit).map(row => ({ id: row.id,
        cells: [row.id, ...row.values.map((value, field) => word(series[field], value)), ...(grouped ? [row.category] : [])] })) })()
    changed()
  }

  /** What a reader chose across the panels, with what the legend hides. */
  function state() {
    guard()
    return reported ??= Object.freeze({ ...grid.links.state(), hidden: Object.freeze([...hidden]), generation, sourceRevision: revision })
  }
  function changed() {
    reported = undefined
    const link = state(), marks = new Map(), stroke = look.ink("selection", "#16323d")
    for (const id of link.passing ?? []) marks.set(id, { relation: "brushed", description: "In the brush", stroke, dash: [] })
    if (link.highlight) for (const id of link.highlight.members) marks.set(id, { relation: "shared", stroke, dash: [],
      description: link.highlight.kind === "pin" ? "Pinned in every panel" : "Highlighted in every panel" })
    table.highlightRows(marks, attachment)
    // The table's own row is pressed while one row is pinned, and current while one is read.
    const only = link.highlight?.members.length === 1 ? link.highlight.members[0] : null
    table.track(link.highlight?.kind === "pin" ? only : null, link.highlight?.kind === "preview" ? only : null)
    const text = some(shown.length, "row") + " in " + some(series.length * series.length, "panel") +
      (hidden.size ? " · " + hiddenNote(hidden, named(rows).length) : "") +
      (link.passing && !link.brushing ? " · " + link.passing.length + " in the brush" : "")
    if (summary.textContent !== text) summary.textContent = text
    for (const listener of [...listeners]) {
      try { listener(link) } catch (error) { fail(error) }
    }
  }

  /** Pin a row in every panel from the table, or let go of it. */
  function pin(id) {
    const first = [...grid.cells].find(([, cell]) => !cell.histogram)
    if (!first) return
    const held = grid.links.state().highlight
    const again = held?.kind === "pin" && held.members.length === 1 && held.members[0] === id
    // A table can be used while the panels are read again. Then there is nothing to pin yet.
    try { grid.links.pin(again ? null : { view: first[0], id }) } catch { say("The panels are still being read") }
  }

  /** One reading for each row in each plot, in the order the panels are read. */
  function semantics(offset, limit) {
    if (!readings) {
      const pages = []
      for (const x of series) for (const y of series) {
        if (x === y) continue
        const cell = grid.cells.get(panelName(x, y))
        for (const { id, box, cells } of cell.chart.snapshot().marks) pages.push({ id: JSON.stringify([x, y, id]), cells: [cells[1], cells[2]],
          shape: { kind: "point", x: cell.left + box.left + box.width / 2, y: cell.top + box.top + box.height / 2,
            radius: Math.min(box.width, box.height) / 2 } })
      }
      readings = indexedReadings(pages)
    }
    return readings({ component: "ScatterplotMatrix", frameType: "xy", title, basis: "render",
      scope: "panel observations" + (hidden.size ? ", " + hiddenNote(hidden, named(rows).length) + " in the legend" : ""),
      columns, width, height, revision, origin: [grid.margin.left, grid.margin.top], outer: [grid.outer.width, grid.outer.height] }, offset, limit)
  }

  function snapshot() {
    guard()
    const { plot: each, bins } = grid.lattice
    return {
      chart: "scatterplot-matrix", width, height, sourceRevision: revision, series: series.slice(),
      rows: rows.map(row => ({ id: row.id, values: row.values.slice(), ...categoryOf(row.category) })),
      hidden: [...hidden],
      panels: Array.from(grid.cells.values(), ({ x, y, histogram, left, top }) => {
        const across = bins[series.indexOf(x)], up = bins[series.indexOf(y)]
        return { x, y, chart: histogram ? "histogram" : "plot", left, top, width: each.width, height: each.height,
          ...(histogram ? { bins: { start: across.start, step: across.step, bins: across.bins } } : { extent: { x: [...across.extent], y: [...up.extent] } }) }
      })
    }
  }

  /** What the brushes hold, to carry onto a matrix of the same fields. */
  function brushes() {
    try {
      const { brushed } = grid.links.checkpoint()
      return brushed && Object.keys(brushed).length ? { version: 1, scope, pin: null, locks: [], brushed } : undefined
    } catch { return undefined }
  }
  const sameFields = next => next.length === series.length && next.every((name, i) => name === series[i])
  /** One change at a time: each waits for the one before it, whether or not that one was taken. */
  function turn(change) {
    const next = queue.then(() => { guard(); return change() })
    queue = next.catch(() => {})
    return next
  }
  /** Draw other rows. The panels are kept when the fields and their limits are, and built again otherwise. */
  function replace(next, reset = false) {
    return turn(async () => {
      const kept = sameFields(next.series) && named(next.rows).length > 0 === grid.lattice.grouped &&
        next.series.every((_, field) => {
          const bin = binsOf(next.rows, field), now = grid.lattice.bins[field]
          return bin.start === now.start && bin.step === now.step && bin.bins === now.bins
        })
      if (!reset) motion?.capture()
      if (kept) {
        redraw(shownPoints(next.rows, hidden), next.rows)
        await grid.links.refresh()
      } else show(await build({ ...next, hidden }, sameFields(next.series) ? brushes() : undefined), next.rows)
      motion?.commit(reset)
      return snapshot()
    })
  }
  // Without a drawn legend there are no buttons, and the handle still hides.
  const filter = interaction === "filter" ? (() => {
    const control = legendFilter({ names: () => named(rows).map(({ label }) => label), hidden: () => hidden, guard, say,
      turn(next) {
        redraw(shownPoints(rows, next))
        grid.links.refresh().catch(fail)
      } })
    const toolbar = frame.legend ? seriesFilter(panels, title, control.view.ask) : undefined
    if (toolbar) key.append(toolbar.element)
    return { toolbar, members: control.members }
  })() : undefined

  // The panels measure themselves as they mount, so they are built on the page.
  container.append(root)
  try {
    show(await build({ series, rows, hidden }, options.resume), rows)
    if (animate) {
      const { sceneMotion } = await import("./scene-motion.mjs")
      motion = await sceneMotion(container, animate, options.animationSource, () =>
        [...grid.stage.querySelectorAll("[data-panel]")].map(el => el.querySelector("canvas")).filter(Boolean))
      motion.commit()
    }
  } catch (error) {
    motion?.dispose()
    grid?.dispose()
    filter?.toolbar?.dispose()
    table.dispose()
    frame.dispose()
    root.remove()
    throw error
  }
  const mounted = {
    get animation() { return motion?.controller },
    get presentationError() { return motion?.controller.error ?? null },
    /** The chart drawn for a pair of fields: a plot, or with one field its histogram. */
    cell(x, y = x) {
      guard()
      const cell = grid.cells.get(panelName(x, y))
      if (!cell) throw new RangeError("The matrix has no panel of " + x + " and " + y)
      return cell.chart
    },
    state,
    subscribe(listener) {
      if (typeof listener !== "function") throw new TypeError("Expected a listener")
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Let go of every brush, pin and legend highlight. */
    clear() {
      guard()
      for (const cell of grid.cells.values()) if (cell.chart.state().brushed) cell.chart.brush(null)
      grid.links.pin(null)
      grid.links.clearLegends()
    },
    /** What the reader chose, to hand back as `options.resume` on a matrix of the same data. */
    checkpoint() { guard(); return grid.links.checkpoint() },
    contributorFrame() {
      guard()
      const marks = []
      for (const x of series) for (const y of series) if (x !== y)
        for (const { id } of shown) marks.push({ id: JSON.stringify([x, y, id]), members: [id] })
      return { sourceRevision: revision, marks }
    },
    semanticScene(offset, limit) { guard(); return semantics(offset, limit) },
    /** Draw these rows of the same fields in place of the ones drawn. An empty list leaves them. */
    push(input) {
      guard()
      const list = Array.isArray(input) ? input : [input]
      if (!list.length) return Promise.resolve(snapshot())
      return replace({ series, rows: readRows(list, series.length) })
    },
    /** Replace the fields and the rows. The brushes are kept when the fields are. */
    reset(next) {
      guard()
      return replace(readData(next), true)
    },
    /** Change the theme or the style rules. A refused look leaves the one in force. */
    async update(change) {
      guard()
      const patch = readUpdate(change)
      return turn(async () => {
        if (patch) await frame.restyle(patch)
        show(await build({ series, rows, hidden }, brushes()), rows)
        return frame.diagnostics
      })
    },
    snapshot,
    get intent() { return frame.intent },
    dispose() {
      if (disposed) return
      disposed = true
      listeners.clear()
      motion?.dispose()
      grid.dispose()
      filter?.toolbar?.dispose()
      table.dispose()
      frame.dispose()
      root.remove()
    }
  }
  if (filter) Object.defineProperties(mounted, filter.members)
  return mounted
}
