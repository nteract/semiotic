import { gaugeSummary, guides, likertColor } from "./solver-guides.mjs"
import { observeSize } from "./observe-size.mjs"
import { mountGeoLayer } from "./geo-view.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { readingCount, indexedReadings, strokeBox } from "./readings.mjs"
import { solverGeometry, paintSolverMark, inside, seriesColor } from "./solver-geometry.mjs"
import { solverObservations } from "./solver-observations.mjs"
import { canFitWidth, readingFormat, hiddenNote, legendFilter, regionColor, solverFurnished, solverFurniture, solverStack } from "./solver-furniture.mjs"
import { hasSeriesKey } from "./solver-series.mjs"
import { chartMembers, framePlot, legendInteractionOf, openChartFrame, openTogether, ruledRecords, splitFrameRequest, usualSizes } from "./chart-frame.mjs"
import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { settleHidden } from "@semiotic-experiment/host-core/core/series.js"

const plainFamily = "sans-serif"
function measure(ctx, text, size, family) {
  ctx.font = size + "px " + family
  const m = ctx.measureText(text)
  const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
  const height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  if (!(width > 0 && height > 0)) throw RangeError("Expected visible word text")
  return { width, height, left: m.actualBoundingBoxLeft, ascent: m.actualBoundingBoxAscent }
}

function wordBoxes(ctx, words, family) {
  if (!Array.isArray(words) || words.length > 512) throw RangeError("Expected at most 512 words")
  return words.map(word => {
    if (!Number.isFinite(word.fontSize) || word.fontSize <= 0) throw RangeError("Expected a positive fontSize")
    if (word.width !== undefined || word.height !== undefined) {
      if (word.width === undefined || word.height === undefined) throw TypeError("Provide both word dimensions")
      return word
    }
    const { width, height } = measure(ctx, word.text, word.fontSize, family)
    return { ...word, width, height }
  })
}

function nearest(rows, item, x) {
  let left = item.first, right = item.end - 1
  while (left < right) {
    const mid = Math.floor((left + right) / 2)
    if (rows[mid].point[0] < x) left = mid + 1
    else right = mid
  }
  return left > item.first && x - rows[left - 1].point[0] <= rows[left].point[0] - x ? left - 1 : left
}

// Framework adapters can change the formatter without replacing the data.
// Format only the readings in use, leaving the semantic cells untouched.
function displayCells({ cells, formatted, format }) {
  if (formatted) return [cells[0], formatted()]
  return format ? [cells[0], String(format(cells[1]))] : cells
}

function tooltip(row) {
  const detail = typeof row.detail === "function" ? row.detail() : row.detail
  const text = [...displayCells(row), detail].filter(s => s !== "").join(" · ")
  return text + row.suffix
}

function prepare(chart, scene, data, win, ctx, family, sizes, format) {
  const items = [], rows = [], semantics = [], groups = new Map()
  for (const { id } of data.groups ?? []) groups.set(id, groups.size)
  const observations = solverObservations(chart, data, scene, format)
  const positions = Array.isArray(data.series) && Array.isArray(data.rows)
    ? new Map(data.rows.map((r, i) => [r.id, r.x ?? i])) : undefined
  let low = Infinity, high = -Infinity
  const regions = new Map()
  if (chart === "choropleth") data.forEach((region, index) => {
    low = Math.min(low, region.value)
    high = Math.max(high, region.value)
    regions.set(region.id, index)
  })
  for (const mark of scene.marks) {
    const item = solverGeometry(win.Path2D, mark,
      mark.role === "outlier" && data.outlierRadius != null ? undefined : sizes, scene.gauge?.cornerRadius)
    const readings = observations(mark)
    item.first = rows.length
    const group = readings[0]?.group
    if (!groups.has(group)) groups.set(group, groups.size)
    // The colors a chart without a theme is drawn in. A look replaces them.
    item.series = groups.get(group)
    item.plain = chart === "likert" ? likertColor(item.series, data.series.length) : seriesColor(item.series)
    if (chart === "area") item.alpha = .65
    // The median uses the same series ink as the box.
    // A ridge in front lets the one behind it show.
    if (mark.role === "density" && data.ridge && mark.closed) item.alpha = .7
    if (mark.role === "density" && data.showIQR && mark.closed) item.alpha = .35
    if (mark.role === "quartiles") item.alpha = .2
    if (mark.role === "track" || mark.role === "cost-ring") item.plain = "#a9b7bc"
    if (mark.role === "tile") item.plain = group === "0" ? "#adced0" : "#cddfdd"
    if (mark.role === "region") {
      item.plain = regionColor(readings[0].cells[1], low, high)
      item.region = regions.get(mark.key[0])
    }
    item.color = item.plain
    if (mark.shape === "text") item.textMetrics = measure(ctx, mark.text, mark.size, family)
    if (mark.shape === "path" && !item.fill) item.visible = strokeBox(item.box, sizes.stroke, scene)
    if (mark.role === "tile") {
      // An XYZ footprint can extend beyond every edge of a small viewport.
      // Anchor its label and reading in the visible portion of the tile.
      const { left, top, width, height } = item.box
      const x = Math.max(0, left), y = Math.max(0, top)
      item.visible = { left: x, top: y, width: Math.min(scene.width, left + width) - x,
        height: Math.min(scene.height, top + height) - y }
    }
    items.push(item)
    for (const { cells, formatted, detail, source, point, members } of readings) {
      const id = JSON.stringify(source === undefined ? [mark.role, mark.key] : [mark.role, mark.key, source])
      const dot = sizes.point * 2 / 3
      const box = point ? { left: point[0] - dot, top: point[1] - dot, width: 2 * dot, height: 2 * dot } : item.visible ?? item.box
      const barTrace = mark.role === "bar" ? data.barTraces?.[rows.length] : undefined
      const scalar = typeof cells[1] === "number" && mark.role !== "density"
      let suffix = ""
      if (barTrace) {
        const { unit, inputs, denominator } = barTrace
        suffix += " " + unit + " · " + (inputs.length ? inputs.length + (inputs.length === 1 ? " record" : " records") : "filled zero")
        if (denominator !== undefined) suffix += " · total magnitude " + denominator
      }
      rows.push({ id, cells, formatted, format: scalar ? format : undefined, detail, suffix,
        members, box, point, item, group, sourceX: positions?.get(source ?? mark.key[0]), selectable: !item.empty,
        anchorAtPointer: ["region", "route", "tile"].includes(mark.role) })
      const shape = item.empty ? null : point || mark.shape === "point"
        ? { kind: "point", x: point?.[0] ?? mark.x, y: point?.[1] ?? mark.y, radius: point ? dot : item.radius }
        : { kind: "rect", x: box.left, y: box.top, width: box.width, height: box.height }
      semantics.push({ id, cells, shape, ...(barTrace && { details: { barTrace } }) })
    }
    item.end = rows.length
  }
  const series = Array.from(groups.keys(), (label, index) => ({ label: String(label), fill: chart === "likert" ? likertColor(index, data.series.length) : seriesColor(index) }))
  return { data, scene, geographic: chart === "flow-map" || chart === "proportional-symbol-map", items, rows, read: indexedReadings(semantics), series }
}

// A reading owns the interval ending at it. Interpolated stack crossings
// are vertices, never observations or additional state boundaries.
function bands(item, rows) {
  const { points } = item.mark
  const end = points.length / 2
  const knots = new Map()
  for (let i = item.first; i < item.end; i++) knots.set(rows[i].point[0], rows[i])
  const runs = []
  let prior, next = rows[item.end - 1]
  for (let i = end - 1; i > 0; i--) {
    next = knots.get(points[i][0]) ?? next
    const { id, index, ...paint } = next.style ?? {}
    const key = JSON.stringify(paint)
    if (prior !== key) {
      runs.push({ first: i - 1, last: i, style: next.style })
      prior = key
    } else runs.at(-1).first = i - 1
  }
  return runs.reverse().map(({ first, last, style }) => {
    const path = new Path2D()
    let top = Infinity, bottom = -Infinity
    for (let i = first; i <= last; i++) {
      const y = points[i][1], base = points[points.length - i - 1][1]
      top = Math.min(top, y, base)
      bottom = Math.max(bottom, y, base)
    }
    path.moveTo(...points[first])
    for (let i = first + 1; i <= last; i++) path.lineTo(...points[i])
    for (let i = last; i >= first; i--) path.lineTo(...points[points.length - i - 1])
    path.closePath()
    return { ...item, box: { ...item.box, top, height: bottom - top }, path, style, bands: undefined }
  })
}

/** Give every mark the color the look asks for, and the style a rule gave any of its readings. */
function dress(drawn, look) {
  if (drawn.look === look) return
  drawn.look = look
  const settledFill = Object.keys(look.theme?.dataStates?.settled?.fill ?? {}).length > 0
  for (const item of drawn.items) {
    const { role } = item.mark
    item.style = item.bands = undefined
    if (role === "track" || role === "cost-ring") item.color = look.ink("neutral", item.plain)
    else if (role === "tile") item.color = look.ink(item.series ? "grid" : "surface", item.plain)
    else if (role === "region") item.color = look.heat(item.region, item.plain)
    else item.color = look.series(item.series, item.plain)
  }
  drawn.rows.forEach((row, index) => {
    const style = look.style(index)
    row.style = style
    // A reading at a point of a longer mark is restyled as its own dot.
    if (style && !row.point) row.item.style = style
    if ((style?.state || style?.tile || settledFill) && row.point && row.item.mark.role === "area") row.item.bands = true
  })
  for (const item of drawn.items) if (item.bands) item.bands = bands(item, drawn.rows)
}

/** The records a style rule may test: one for each reading, in the table's order. */
function records(drawn, sizes) {
  return drawn.rows.map(row => {
    const value = row.cells[1], point = row.point || row.item.mark.shape === "point"
    return { id: row.id, value: Number.isFinite(value) ? value : undefined, category: String(row.group),
      x: row.sourceX, y: row.sourceX !== undefined && Number.isFinite(value) ? value : undefined,
      mark: row.item.mark.role === "area" ? "fill" : point ? "point" : row.item.fill ? "fill" : "line", radius: row.point ? sizes.point : row.item.radius }
  })
}

/**
 * The sizes a solver accepts that the request left to it, fitted to the
 * plot. A size the request states is the author's and is sent as it is.
 * Nothing is sent at the usual size, so the solver's request is unchanged.
 */
function fittedData(chart, data, sizes) {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return data
  if ((chart === "dot" || chart === "swarm") && data.radius === undefined && sizes.point !== usualSizes.point)
    return { ...data, radius: sizes.point }
  if (chart === "gauge" && data.showNeedle == null) return { ...data, showNeedle: true }
  if (chart === "donut" && data.innerRatio === undefined && sizes.innerRatio !== usualSizes.innerRatio)
    return { ...data, innerRatio: sizes.innerRatio }
  return data
}

/** What the solver's own sizes are multiplied by. A symbol map's largest symbol is the plot's largest sized mark. */
function sizeScale(chart, plot, sizes) {
  if (chart !== "proportional-symbol-map") return 1
  const largest = Math.min(plot.width / 2, plot.height / 2, usualSizes.symbol)
  return largest > 0 ? Math.min(1, sizes.symbol / largest) : 1
}

/** The data with the hidden series taken out: a column of a matrix, or a part of a whole. */
function withoutSeries(data, hidden) {
  if (Array.isArray(data.series)) {
    const kept = data.series.map(name => !hidden.has(String(name)))
    return { ...data, series: data.series.filter((_, i) => kept[i]),
      rows: data.rows.map(row => ({ ...row, values: row.values.filter((_, i) => kept[i]) })) }
  }
  return { ...data, rows: data.rows.filter(row => !hidden.has(String(row.id))) }
}

function mount(chart, component, frameType) {
  return async (container, request, options = {}) => {
    const [shared, own] = splitFrameRequest(request)
    const { data, plot: stated, title = component, description, animation, fitWidth, ...rest } = own
    if (fitWidth !== undefined && (typeof fitWidth !== "boolean" || !canFitWidth(chart)))
      throw TypeError("fitWidth expects a boolean on a resizable chart with axes")
    const palette = chart === "likert" ? i => likertColor(i, current.series.length) : hasSeriesKey(chart) ? seriesColor : undefined
    const legendInteraction = legendInteractionOf(shared, true)
    const filtering = legendInteraction === "filter"
    if (legendInteraction !== undefined && !palette) throw TypeError("This chart's legend takes no interaction")
    // Its two series are one comparison. Either alone leaves nothing to compare.
    if (filtering && chart === "difference") throw TypeError("A difference chart needs both of its series")
    if (Object.keys(rest).length) throw TypeError("Unknown " + chart + " option " + Object.keys(rest)[0])
    const animate = selectAnimation(options.animation, animation, shared.styleRules)
    const moving = animate && await import("./solver-motion.mjs")
    const plot = framePlot(shared, stated, { width: 240, height: 160 })
    let width = plot.width
    const { height } = plot
    const initial = structuredClone(data)
    const doc = container.ownerDocument, win = doc.defaultView
    const ctx = chart === "word-cloud" ? doc.createElement("canvas").getContext("2d") : undefined
    const stack = solverStack(chart)
    const [frame, engine] = await openTogether(openChartFrame(chart, shared, options,
      { furnished: solverFurnished(chart), normalize: stack ? initial?.normalize : undefined, plot, interaction: legendInteraction }), loadChartSolvers(options.source))
    const fitted = frame.sizes(plot)
    const sizes = { corner: frame.theme?.marks.bar.cornerRadius, point: fitted.point, stroke: fitted.stroke, scale: sizeScale(chart, plot, fitted) }
    // A source update commits once. Only the geometry used to draw and pick
    // changes as the presentation clock runs between the two solved frames.
    let current, displayed, motion, presentedRevision, view, members, revision = 0, disposed = false
    // Nothing hidden: every frame of a chart whose legend does not filter.
    const none = new Set()
    let family = plainFamily
    function active() { if (disposed) throw Error("Chart is disposed") }
    let observer, available, pendingFit
    function solve(input, innerWidth = width) {
      const measured = chart === "word-cloud" ? wordBoxes(ctx, input, family) : input
      // A stated aim draws a stack as shares unless the data says how itself.
      const asked = stack && frame.settings.normalize && measured.normalize === undefined
        ? { ...measured, normalize: true } : measured
      const scene = engine.solve({ chart, plot: { width: innerWidth, height }, data: fittedData(chart, asked, fitted) })
      // A normalized axis speaks in shares, but the table reports the raw
      // measurement. A percent formatter must never turn 19 visits into 1900%.
      const format = stack && asked.normalize ? undefined : readingFormat(chart, frame.format)
      return prepare(chart, scene, input, win, ctx, family, sizes, format)
    }
    /**
     * Solve what is shown. The legend lists every series, so the names and
     * their colors come from the whole data, and the drawing from the rest.
     * What is hidden travels with the solved frame, so a refusal changes neither.
     */
    function shown(input, innerWidth = width, wanted = current?.hidden ?? none) {
      // A trace states each bar's share of its whole group. Hiding a series would change that whole.
      if (filtering && input?.barTraces) throw TypeError("A filtered legend cannot hide traced bars")
      const whole = solve(input, innerWidth)
      if (!filtering) return whole
      const names = whole.series.map(entry => entry.label)
      const hidden = settleHidden(wanted, names)
      if (!hidden.size) return whole
      const part = solve(withoutSeries(input, hidden), innerWidth)
      // Marks keep their place in the whole list, where a hidden series keeps its color.
      const at = part.series.map(entry => names.indexOf(entry.label))
      if (at.includes(-1)) throw Error("Filtered series changed names")
      for (const item of part.items) {
        const index = at[item.series]
        if (chart === "likert") item.color = item.plain = likertColor(index, names.length)
        else if (item.plain === seriesColor(item.series)) item.color = item.plain = seriesColor(index)
        item.series = index
      }
      return { ...part, data: input, series: whole.series, hidden }
    }
    const hidden = () => current.hidden ?? none
    const filter = filtering ? legendFilter({
      names: () => current.series.map(entry => entry.label), hidden, guard: active, say: text => view.say(text),
      turn(next) {
        current = shown(current.data, width, next)
        // What is drawn changed, so answers about the earlier drawing no longer stand.
        revision++
        members.changed(true)
        present()
      }
    }) : undefined
    const hiding = () => hiddenNote(hidden(), current.series.length)
    function snapshot() {
      active()
      return structuredClone({ ...current.scene, chart, data: current.data, sourceRevision: revision })
    }
    const columns = ["Observation", "Reading"]
    function semanticScene(offset, limit) {
      active()
      return structuredClone(current.read({ component, frameType, title, basis: "render", columns, width, height,
        ...members.place, presentation: motion && { geometry: "committed-target", presentedRevision, paused: motion.controller.paused },
        scope: "solver mark readings" + (hidden().size ? ", " + hiding() + " in the legend" : ""), revision }, offset, limit))
    }
    function dot(context, row, emphasis, look) {
      const style = row.style ?? {}
      context.fillStyle = emphasis ? look.ink(emphasis === "selected" ? "selection" : "cursor", "#182831")
        : style.fill ?? row.item.color
      context.beginPath()
      const radius = emphasis ? look.sizes.point : style.radius ?? look.sizes.point
      if (radius > 0) context.arc(...row.point, radius, 0, Math.PI * 2)
      context.fill()
    }
    function draw(context, cursor, { look, highlighted }) {
      dress(displayed, look)
      if (displayed.scene.gauge) {
        const [track, reading] = displayed.items
        reading.clip = reading.shortArc && track.mark.end - track.mark.start < 2 * Math.PI - 1e-10 ? track.path : undefined
      }
      const opacity = item => (item.opacity ?? 1) * (!highlighted || highlighted.has(item.series) ? 1 : look.selection.opacity)
      for (const item of displayed.exits ?? []) paintSolverMark(context, item, false, family, look, item.opacity)
      for (const item of displayed.items) {
        if (item.bands) for (const band of item.bands) paintSolverMark(context, band, false, family, look, opacity(item))
        else paintSolverMark(context, item, false, family, look, opacity(item))
      }
      motion?.flow?.(context, look)
      if (chart === "gauge" || chart === "funnel") guides(context, displayed, look, family)
      for (const row of displayed.rows) if (row.point && row.style && row.style.fill !== "none") {
        context.globalAlpha = opacity(row.item) * (row.style.opacity ?? 1) * (row.style.fillOpacity ?? 1)
        dot(context, row, false, look)
        context.globalAlpha = 1
      }
      if (displayed.rows[cursor]) emphasize(context, cursor, "cursor", look)
    }
    function emphasize(context, index, kind, look) {
      const row = displayed.rows[index]
      if (!row.item.bands) paintSolverMark(context, row.item, kind, family, look, row.item.opacity)
      if (row.point) {
        context.globalAlpha = row.item.opacity ?? 1
        dot(context, row, kind, look)
        context.globalAlpha = 1
      }
    }
    function pick(context, x, y) {
      context.save()
      try {
        context.resetTransform()
        context.lineWidth = 5
        for (let i = displayed.items.length - 1; i >= 0; i--) {
          const item = displayed.items[i]
          if (item.opacity === 0 || item.end <= item.first) continue
          if (item.mark.role === "area") {
            const index = nearest(displayed.rows, item, x)
            const row = displayed.rows[index]
            const [u, v] = row.point
            // A point on the boundary extends past the filled path. Keep it
            // reachable even when the pointer rounds to an adjacent pixel.
            if (Math.hypot(u - x, v - y) <= (row.style?.radius ?? sizes.point)) return index
            if (!inside(context, item, x, y)) continue
            // The reading at the right end owns the patterned interval.
            return item.bands && x > u && index + 1 < item.end ? index + 1 : index
          }
          if (inside(context, item, x, y))
            return item.end === item.first + 1 ? item.first : nearest(displayed.rows, item, x)
        }
        return -1
      } finally { context.restore() }
    }
    function present(reset = false) {
      if (motion?.controller.paused && displayed) {
        motion.controller.noteActivity()
        return
      }
      if (fitWidth && available > 0) {
        // Measure the actual tick text, including the host formatter. A toolbar
        // wraps outside the plot and needs no reservation in the SVG.
        const chrome = solverFurniture(chart, current.scene, current.data, current.series)
        if (legendInteraction) chrome.legend = false
        const outer = frame.place({ ...chrome, plot: { width, height } }).viewport.width
        const space = Math.floor(available - (outer - width))
        const next = space > 0 ? Math.min(plot.width, space) : plot.width
        if (next !== width) {
          current = shown(current.data, next)
          width = next
          reset = true
          view.resize(width, height)
        }
      }
      const furniture = solverFurniture(chart, current.scene, current.data, current.series)
      furniture.records = ruledRecords(frame, () => records(current, sizes))
      displayed = current
      presentedRevision = revision
      const summary = current.scene.gauge ? gaugeSummary(current)
        : current.items.length + (current.items.length === 1 ? " mark · " : " marks · ") + readingCount(current.rows.length) +
          (hidden().size ? " · " + hiding() : "")
      view.present(current.rows, summary, furniture, members.source)
      motion?.commit(current, reset, view)
    }
    /** Solve again in the look now in force. A word cloud is measured in the theme's font. */
    function refresh() {
      active()
      const next = frame.theme?.typography.fontFamily ?? plainFamily
      if (chart === "word-cloud" && next !== family) {
        family = next
        current = shown(current.data)
      }
      present(true)
    }
    function replace(input, whole) {
      active()
      current = shown(structuredClone(input))
      revision++
      members.changed(whole)
      present(whole)
      return snapshot()
    }
    try {
      family = frame.theme?.typography.fontFamily ?? plainFamily
      current = shown(initial)
      if (moving) {
        motion = moving.solverMotion(container, animate, options.animationSource, sizes, drawn => {
          displayed = drawn
          view.sample(drawn.rows)
        }, () => {
          if (!displayed) return
          present(true)
          frame.observations.geometryChanged()
        }, chart === "flow-map")
        await motion.controller.ready
      }
      view = networkCanvasView(container, { name: chart.replace(/-([a-z])/g, (_, c) => c.toUpperCase()),
        title, description, width, height, draw, emphasize, pick, palette, legendInteraction, semantics: semanticScene, columns, frame,
        cells: displayCells, tip: tooltip, filter: filter?.view })
      members = chartMembers(frame, view, () => revision, refresh)
      if (fitWidth) {
        const style = win.getComputedStyle(container)
        available = container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        if (win.ResizeObserver) {
          observer = observeSize(container, ([entry]) => {
            if (disposed || available === entry.contentRect.width) return
            available = entry.contentRect.width
            if (pendingFit === undefined) pendingFit = win.requestAnimationFrame(() => {
              pendingFit = undefined
              if (!disposed && available > 0) {
                const before = width
                present(true)
                if (width !== before) members.resized()
              }
            })
          })
        }
      }
      present()
    } catch (error) {
      observer?.disconnect()
      motion?.dispose()
      view?.dispose()
      engine.dispose()
      frame.dispose()
      throw error
    }
    const mounted = {
      snapshot, semanticScene,
      get animation() { return motion?.controller },
      get presentationError() { return motion?.controller.error ?? null },
      get contributorFrame() {
        if (disposed) return undefined
        const { rows, data: { barTraces, groups } } = current
        const sourceRevision = revision
        // XYZ tiles describe a viewport. Untraced totals describe categories.
        // Neither identifies the source observations behind a mark.
        if (chart === "tile-map") return undefined
        if (chart !== "grouped-bar" && chart !== "stacked-bar") {
          return () => {
            // The solver permits group-local IDs. Only globally identified
            // samples are safe to join across charts.
            const seen = new Set()
            for (const group of groups ?? []) for (const { id } of group.samples) {
              if (seen.has(id)) throw Error("Linking requires globally unique sample IDs or an explicit members mapping")
              seen.add(id)
            }
            return { sourceRevision, marks: rows.map(({ id, members }) => ({ id, members: [...members] })) }
          }
        }
        if (!barTraces) return undefined
        return () => ({ sourceRevision, marks: rows.map(({ id }, i) => ({
          id, members: barTraces[i].inputs.map(input => input.sourceId)
        })) })
      },
      /** Replace the frame with a newly solved one. */
      push(input) { return replace(input, false) },
      /** Replace the data whole. The view, its table and the reader's place in it are kept. */
      reset(input) { return replace(input, true) },
      dispose() {
        if (disposed) return
        disposed = true
        observer?.disconnect()
        if (pendingFit !== undefined) win.cancelAnimationFrame(pendingFit)
        motion?.dispose()
        view.dispose()
        engine.dispose()
        frame.dispose()
        current = displayed = undefined
      }
    }
    if (filter) Object.defineProperties(mounted, filter.members)
    return members.handle(mounted)
  }
}

/**
 * A map chart is drawn on a map when its request states one, and as the solver placed it when not.
 * Only these five reach the map code, so a page that mounts none of them does not carry it.
 */
function mountOnMap(chart, component) {
  const placed = mount(chart, component, "geo")
  return async (container, request, options = {}) => request.geo !== undefined
    ? mountGeoLayer(container, chart, component, request, options) : placed(container, request, options)
}

// Each mount is marked pure, so a bundler drops the ones a page does not import.
export const mountBump = /* @__PURE__ */ mount("bump", "BumpChart", "xy")
export const mountArea = /* @__PURE__ */ mount("area", "AreaChart", "xy")
export const mountDifference = /* @__PURE__ */ mount("difference", "DifferenceChart", "xy")
export const mountStackedArea = /* @__PURE__ */ mount("stacked-area", "StackedAreaChart", "xy")
export const mountMultiAxisLine = /* @__PURE__ */ mount("multi-axis-line", "MultiAxisLineChart", "xy")
export const mountGroupedBar = /* @__PURE__ */ mount("grouped-bar", "GroupedBarChart", "ordinal")
export const mountStackedBar = /* @__PURE__ */ mount("stacked-bar", "StackedBarChart", "ordinal")
export const mountLikert = /* @__PURE__ */ mount("likert", "LikertChart", "ordinal")
export const mountSwimlane = /* @__PURE__ */ mount("swimlane", "SwimlaneChart", "ordinal")
export const mountDot = /* @__PURE__ */ mount("dot", "DotPlot", "ordinal")
export const mountSwarm = /* @__PURE__ */ mount("swarm", "SwarmPlot", "ordinal")
export const mountBox = /* @__PURE__ */ mount("box", "BoxPlot", "ordinal")
export const mountViolin = /* @__PURE__ */ mount("violin", "ViolinPlot", "ordinal")
export const mountPie = /* @__PURE__ */ mount("pie", "PieChart", "ordinal")
export const mountDonut = /* @__PURE__ */ mount("donut", "DonutChart", "ordinal")
export const mountGauge = /* @__PURE__ */ mount("gauge", "GaugeChart", "ordinal")
export const mountFunnel = /* @__PURE__ */ mount("funnel", "FunnelChart", "ordinal")
export const mountChoropleth = /* @__PURE__ */ mountOnMap("choropleth", "ChoroplethMap")
export const mountProportionalSymbolMap = /* @__PURE__ */ mountOnMap("proportional-symbol-map", "ProportionalSymbolMap")
export const mountFlowMap = /* @__PURE__ */ mountOnMap("flow-map", "FlowMap")
export const mountTileMap = /* @__PURE__ */ mountOnMap("tile-map", "TileMap")
export const mountDistanceCartogram = /* @__PURE__ */ mountOnMap("distance-cartogram", "DistanceCartogram")
export const mountWordCloud = /* @__PURE__ */ mount("word-cloud", "WordCloud", "ordinal")
export const mountMotifBraid = /* @__PURE__ */ mount("motif-braid", "MotifBraidChart", "network")
export const mountDependencyForest = /* @__PURE__ */ mount("dependency-forest", "DependencyForestChart", "network")
export const mountResolutionAtlas = /* @__PURE__ */ mount("resolution-atlas", "ResolutionAtlasChart", "network")
export const mountBoundaryLoom = /* @__PURE__ */ mount("boundary-loom", "BoundaryLoomChart", "network")
