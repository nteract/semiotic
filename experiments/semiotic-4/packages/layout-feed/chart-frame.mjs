import { interior } from "@semiotic-experiment/host-core/core/interior.js"
import { canvasInk, plainJson } from "@semiotic-experiment/host-core/core/theme.js"
import { chartObservations } from "@semiotic-experiment/host-core/core/observations.js"
import { axisKeys, loadBrushes, readAxes, readLegend, readTitle, requestBrushes as openRequestBrushes } from "@semiotic-experiment/host-core/core/furniture-request.js"
import { loadFramePresentation } from "./frame-view.mjs"
import { chartAnswers } from "./chart-answers.mjs"

const members = ["axes", "legend", "theme", "styleRules", "intent", "mode", "inline"]
const formatKeys = ["x", "y", "value"]

/**
 * What a Canvas view draws in a plot of the usual size. The drawing module
 * decides every size and gives exactly these from `sizesSettle` up, so a
 * chart that has no other need of the module is drawn without it.
 */
export const usualSizes = Object.freeze({ point: 3, mark: 12, symbol: 16, stroke: 1.75, edge: 2, cursor: 2, outline: 3,
  selection: 3, innerRatio: 0.5 })
/** The short side from which a plot is drawn with `usualSizes`. Below it the drawing module fits them to the plot. */
export const sizesSettle = 96
/** The plot a sparkline is drawn in unless its request says another. */
export const sparklinePlot = Object.freeze({ width: 120, height: 24 })

/**
 * The plot a request is drawn in: the one it states, a sparkline's when its
 * mode is that, and otherwise the chart's usual one.
 */
export function framePlot(shared, plot, usual) {
  if (plot !== undefined) {
    if (plot === null || typeof plot !== "object" || Array.isArray(plot)) throw TypeError("Expected plot to be { width, height }")
    if (Object.keys(plot).some(key => key !== "width" && key !== "height")) throw TypeError("Unknown plot option")
    if (![plot.width, plot.height].every(side => Number.isFinite(side) && side > 0))
      throw RangeError("Expected a positive plot width and height")
    return { width: plot.width, height: plot.height }
  }
  return readMode(shared.mode) ? { ...sparklinePlot } : { ...usual }
}

/** Whether a request's mode is a sparkline's. Another mode is refused. */
function readMode(mode) {
  if (mode !== undefined && mode !== "sparkline") throw TypeError("Unknown mode " + String(mode))
  return mode === "sparkline"
}

/**
 * Take the members every mount shares out of a request: `axes`, `legend`,
 * `theme`, `styleRules`, `intent`, `mode` and `inline`. The mount
 * checks what is left, so an unknown key is still refused by the chart it
 * was sent to.
 */
export function splitFrameRequest(request) {
  const shared = {}, rest = {}
  for (const [key, value] of Object.entries(request)) (members.includes(key) ? shared : rest)[key] = value
  // These charts name themselves with their title and draw none, so only its text matters to them.
  if (rest.title !== undefined && typeof rest.title !== "string") {
    const { text } = readTitle(rest.title)
    if (text === undefined) delete rest.title
    else rest.title = text
  }
  return [shared, rest]
}

export { readAxes, readLegend, readTitle }

/**
 * The interaction a request's legend asks for, for a chart that offers one.
 * `filters` says the chart can also take a series out of its drawing.
 */
export function legendInteractionOf(shared, filters = false) {
  const { interaction } = readLegend(shared.legend)
  if (interaction === "filter" && !filters) throw TypeError("This chart's legend highlights and does not filter")
  return interaction
}

export { loadBrushes }

/** Open the brushes a request's axes asked for, and tell the chart's observations what is brushed. A mount has awaited `loadBrushes` with them. */
export function requestBrushes(asked, labels, format, ground, observations) {
  return openRequestBrushes(asked, labels, format, ground, (brushed, brushing) => { observations.update({ brushed, brushing }) })
}

export function readOptions({ tooltip, format, onChange, annotations }, keys = formatKeys) {
  if (tooltip !== undefined && tooltip !== false && typeof tooltip !== "function")
    throw TypeError("Expected tooltip to be false or a function")
  if (format !== undefined) {
    if (format === null || Array.isArray(format) || typeof format !== "object") throw TypeError("Expected format to be an object")
    for (const [key, value] of Object.entries(format)) {
      if (!keys.includes(key)) throw TypeError("Unknown format option " + key)
      if (value !== undefined && typeof value !== "function") throw TypeError("Expected format." + key + " to be a function")
    }
  }
  if (onChange !== undefined && typeof onChange !== "function") throw TypeError("Expected onChange to be a function")
  if (annotations !== undefined && typeof annotations !== "function") throw TypeError("Expected annotations to be a function")
  return { tooltip, format: format ?? {}, onChange, annotations }
}

const unplaced = plot => ({ width: plot.width, height: plot.height, plot: { x: 0, y: 0, width: plot.width, height: plot.height } })

/**
 * What a Canvas view paints with. Under a theme each role is the theme's
 * color; without one it is the color the view draws in today, which it passes
 * as the fallback. While the reader's system forces its colors, the ink a
 * chart draws for itself (text, outlines, the cursor) is the system's.
 */
function canvasLook(theme, packet, system, sizes) {
  const colors = theme?.colors
  const roles = colors && { series: colors.primary, text: colors.text, muted: colors.textSecondary, edge: colors.border,
    neutral: colors.neutral, cursor: colors.focus, rise: colors.success, fall: colors.danger, caution: colors.warning, note: colors.info, surface: colors.surface,
    grid: colors.grid, selection: theme.selection.color }
  const forced = system && { text: system.text, muted: system.text, edge: system.text, neutral: system.text,
    grid: system.text, cursor: system.highlight, selection: system.highlight, surface: system.background }
  const styles = new Map(), states = new Map(), patterns = []
  for (const style of packet?.styles ?? []) {
    if (style.state) states.set(style.id, style.state)
    if (style.tile) patterns.push(style)
    styles.set(style.index, { ...style, fill: style.fill && canvasInk(style.fill, undefined),
      stroke: style.stroke && canvasInk(style.stroke, undefined),
      // A Canvas takes a dash as lengths, not as the attribute an SVG takes.
      dash: style.dash ? style.dash.split(/[\s,]+/).filter(Boolean).map(Number) : undefined })
  }
  const series = (packet?.series ?? []).map(fill => fill === "currentColor" ? undefined : canvasInk(fill, undefined))
  return {
    themed: Boolean(theme),
    forced: Boolean(system),
    theme: theme ?? null,
    /** The color of a role: `series`, `text`, `muted`, `edge`, `neutral`, `grid`, `cursor`, `selection`, `rise`, `fall`, `caution`, `note` or `surface`. */
    ink(role, fallback) { return forced?.[role] ?? roles?.[role] ?? fallback },
    /** The color of the series at `index` in the order the mount named them. */
    series(index, fallback) { return series[index] ?? fallback },
    /** A ramp's color for the value at `index` in the order the mount listed them. */
    heat(index, fallback) { return packet?.ramp?.fills?.[index] ?? fallback },
    /** What the style rules ask of the record at `index`, or nothing. */
    style(index) { return styles.get(index) },
    states, patterns,
    font(fallback) { return theme?.typography.fontFamily ?? fallback },
    /** Every radius and stroke the view draws with, fitted to its plot. */
    sizes,
    selection: { opacity: theme?.selection.opacity ?? 0.35, strokeWidth: sizes.selection },
    marks: theme?.marks ?? null
  }
}

function create(chart, shared, options, normalize, takes = {}) {
  // A sparkline is a shorthand: each member it sets gives way to the one the request states.
  const sparkline = readMode(shared.mode)
  const axes = readAxes(shared.axes ?? (sparkline ? false : undefined))
  const { labels, ticks, extents, brushes } = axes
  if (!takes.extents && Object.keys(extents).length) throw TypeError("This chart sets the limits of its own axes")
  const asked = readLegend(shared.legend)
  // A chart says which interaction it took from the request. One that offers none refuses it.
  if (asked.interaction !== takes.interaction) throw TypeError("This chart's legend takes no interaction")
  const legend = asked.shown ?? !sparkline
  if (shared.inline !== undefined && typeof shared.inline !== "boolean") throw TypeError("Expected inline to be a boolean")
  const inline = shared.inline ?? sparkline
  const { tooltip, format, onChange, annotations } = readOptions(options)
  // A chart in a line of text is read, not explored, unless its host words a tooltip for it.
  const reading = !inline || typeof tooltip === "function"
  const leftOut = [!axes.x && !axes.y && "axes", !legend && "legend", inline && "summary", inline && "table",
    !reading && "reading"].filter(Boolean)
  let fitted
  const observations = chartObservations(onChange)
  let view, disposed = false
  let report = { theme: null, diagnostics: [], settings: {} }
  let authored = plainJson({ theme: shared.theme, styleRules: shared.styleRules })
  let queue = Promise.resolve()

  function active() { if (disposed) throw Error("Chart is disposed") }
  async function load(look) {
    const next = await loadFramePresentation(options.viewSource)
    try {
      if (disposed) throw Error("Chart is disposed")
      report = next.open(plainJson({ chart, theme: look.theme, styleRules: look.styleRules, intent: shared.intent, normalize }))
    } catch (error) {
      next.dispose()
      throw error
    }
    view = next
    authored = look
  }

  /** The axes of a drawn frame that the request left on. */
  const kept = furniture => (furniture.axes ?? []).filter(axis => axes[axisKeys.includes(axis.dimension) ? axis.dimension : "y"])

  /** Keep the axes the request left on, and give each its label. */
  function described(furniture) {
    return kept(furniture).map(({ dimension, format: _, ...described }) => {
      const title = labels[axisKeys.includes(dimension) ? dimension : "y"]
      // A band axis lists its own categories. Only a numeric one takes the ticks a request asks for.
      // The right-hand axis follows the left one's unless it asks for its own.
      const asked = described.scale === "linear" ? ticks[dimension === "x" ? "x" : dimension === "y2" ? "y2" : "y"] ?? (dimension === "y2" ? ticks.y : undefined) : undefined
      const axis = asked === undefined ? described : { ...described, ticks: asked }
      // A matrix repeats a dimension beside each panel; only an edge axis carries the label.
      return title && axis.offset === undefined ? { ...axis, title } : axis
    })
  }

  /** The sizes one plot is drawn with. The drawing module fits them; a chart without it is of the usual size. */
  function sizes(plot) {
    if (fitted && fitted.view === view && fitted.box[0] === plot.width && fitted.box[1] === plot.height) return fitted
    const packet = view ? view.sizes(plainJson({ plot: { width: plot.width, height: plot.height } }))
      : { box: [plot.width, plot.height], settles: sizesSettle, used: usualSizes, crowded: [] }
    fitted = { ...packet, view }
    return fitted
  }

  const frame = {
    chart, axes, legend, labels, tooltip, format, annotations, observations,
    /** The limits a request gave its axes, by axis, for a chart that lets a request choose them. */
    extents,
    /** The brush each axis asked for, by axis. */
    brushes,
    word(key, value) {
      return String(format[key] && typeof value === "number" ? format[key](value) : value)
    },
    /** The chart sits in a line of text: no summary line and no data table. */
    inline,
    /** A reader can point at the chart or move through it with a keyboard. */
    reading,
    /** The radius and stroke of everything drawn in a plot of this size. */
    sizes(plot) {
      active()
      return sizes(plot).used
    },
    /** What the handle reports of a plot: its sizes, the ones it was too small for, and what the request left out. */
    fit(plot) {
      active()
      const { box, used, crowded } = sizes(plot)
      return { box: [...box], used: { ...used }, crowded: [...crowded], leftOut: [...leftOut] }
    },
    get intent() { return report.intent },
    /** The settings intent chose, for the mount to solve with. */
    get settings() { return report.settings },
    /** The resolved theme, or null without one. */
    get theme() { return report.theme },
    get diagnostics() { return report.diagnostics },
    /** Whether the furniture module is loaded. A marks-only chart with no theme never loads it. */
    get furnished() { return Boolean(view) },
    /**
     * Place the furniture one drawn frame asks for. `system` holds the
     * system's colors while they are forced. Returns the plot's place in its
     * viewport, the chrome as SVG, and the look a Canvas paints with.
     */
    place(furniture, system) {
      active()
      const { plot } = furniture
      const fit = sizes(plot).used
      if (!view) {
        // A marks-only chart still keeps each surviving category's palette slot.
        const series = furniture.series?.map(entry => entry.paletteIndex === undefined ? "currentColor" : entry.fill)
        return { viewport: unplaced(plot), chrome: "", look: canvasLook(null, { series }, system, fit) }
      }
      const request = plainJson({ plot, axes: described(furniture), notes: axes.x || axes.y ? furniture.notes : undefined,
        series: furniture.series, legend: legend && Boolean(furniture.legend), swatch: furniture.swatch,
        ramp: furniture.ramp, records: furniture.records, forced: system ? true : undefined })
      let packet = view.present(request)
      // A host words the ticks; the engine still decides which of them fit.
      let worded = false
      kept(furniture).forEach((axis, index) => {
        const formatter = axis.scale === "linear" && format[axis.format]
        if (!formatter) return
        request.axes[index].labels = packet.axes[index].values.map(value => String(formatter(value)))
        worded = true
      })
      const word = furniture.ramp && format.value
      if (word) {
        request.ramp.labels = furniture.ramp.domain.map(value => String(word(value)))
        worded = true
      }
      if (worded) packet = view.present(request)
      return { viewport: packet.viewport, chrome: packet.chrome, axes: packet.axes,
        look: canvasLook(report.theme, packet, system, fit) }
    },
    /**
     * Replace the theme and style rules. The furniture module is loaded the
     * first time a chart that had no need of it is given a look. A refused
     * look leaves the one in force. Returns the theme's diagnostics.
     */
    restyle(patch) {
      active()
      const next = queue.then(async () => {
        active()
        // Resolve omitted fields only once preceding changes have settled.
        const look = { ...authored, ...patch }
        if (!view) {
          if (look.theme === undefined && look.styleRules === undefined) return []
          await load(look)
        } else {
          report = view.restyle(plainJson(look))
          authored = look
          // A theme says how wide its own selection ring is.
          fitted = undefined
        }
        return report.diagnostics
      })
      queue = next.catch(() => {})
      return next
    },
    /** The theme and style rules in force, as they were authored. */
    get authored() { return authored },
    dispose() {
      disposed = true
      observations.dispose()
      view?.dispose()
      view = undefined
    }
  }
  return { frame, load }
}

/**
 * Open the frame a mount draws in. `furnished` says the chart has axes or a
 * legend of its own: with either left on, or with a theme, style rules or an
 * intent, the drawing module is loaded. It is also loaded for a `plot` whose
 * short side is under `sizesSettle`, which it fits every size to. Otherwise
 * the chart loads only its own engine and is drawn exactly as it was before
 * it had a frame. `normalize` is the value a stack's request set itself.
 * `interaction` is what the chart took from `legend.interaction`, and
 * `extents` says it reads the limits a request gives its axes.
 */
export async function openChartFrame(chart, shared = {}, options = {}, { furnished = false, normalize, plot, interaction, extents = false } = {}) {
  const { frame, load } = create(chart, shared, options, normalize, { interaction, extents })
  const wanted = shared.theme !== undefined || shared.styleRules !== undefined || shared.intent !== undefined ||
    (furnished && (frame.axes.x || frame.axes.y || frame.legend)) ||
    (plot !== undefined && Math.min(plot.width, plot.height) < sizesSettle)
  try {
    // The code that draws a brush is fetched only for a request that asks for one.
    await Promise.all([loadBrushes(frame.brushes), wanted && load(frame.authored)])
  } catch (error) {
    frame.dispose()
    throw error
  }
  return frame
}

/**
 * Wait for a chart's frame and its engine, which load side by side. When
 * either fails the other is disposed and the failure is thrown.
 */
export async function openTogether(frame, engine) {
  const [first, second] = await Promise.allSettled([frame, engine])
  if (first.status === "fulfilled" && second.status === "fulfilled") return [first.value, second.value]
  for (const opened of [first, second]) if (opened.status === "fulfilled") opened.value.dispose()
  throw (first.status === "rejected" ? first : second).reason
}

/** A frame with nothing around the plot and no theme, for a view that was given none. */
export function plainChartFrame(chart) {
  return create(chart, {}, {}).frame
}

/** Validate the whole change before repainting. Keep explicit resets in
 * the patch and take a copy of the values before an asynchronous load. */
export function readUpdate(change, switches = {}) {
  if (change === null || typeof change !== "object" || Array.isArray(change)) throw TypeError("Expected what to update as an object")
  const patch = {}
  for (const key of Object.keys(change)) {
    if (key === "theme" || key === "styleRules") patch[key] = plainJson(change[key])
    else if (!Object.hasOwn(switches, key)) throw TypeError("This chart cannot change " + key + " in place")
    else if (typeof change[key] !== "boolean") throw TypeError("Expected a boolean " + key + " option")
  }
  return Object.keys(patch).length ? patch : undefined
}

/**
 * The part of a mount's handle every chart shares. `view` is the Canvas view
 * and `refresh` redraws the chart after its look changed. `settings` holds a
 * function for each setting of its own the chart can change in place.
 */
export function frameHandle(frame, view, refresh, resizes = () => 0) {
  let geometryRevision = 0
  const brushes = requestBrushes(frame.brushes, frame.labels, frame.format, second => view.brushSurface?.(second), frame.observations)
  return {
    get geometryRevision() { return geometryRevision + resizes() },
    /** What the reader is doing: the hovered, focused and selected marks, frozen. */
    state() { return frame.observations.state() },
    /** Hear every later change of `state()`. Returns the function that stops it. */
    subscribe(listener) { return frame.observations.subscribe(listener) },
    /** Select the mark with this id, or clear the selection with null. Returns whether the mark is drawn. */
    select(id) { return view.select(id) },
    highlightSurface() {
      return { ...view.highlightSurface(), subscribeGeometry: frame.observations.subscribeGeometry, brushRegions: () => brushes.regions() }
    },
    /**
     * Brush these spans, each under the key of its axis as `state().brushed`
     * reports them, or clear every brush with null. What is left out is cleared.
     */
    brush(next) { brushes.set(next) },
    /**
     * Change the chart in place: its `theme` and `styleRules`, and the settings
     * of its own that it names. A member left out stays as it is. Resolves with
     * the theme's diagnostics after the chart is redrawn.
     */
    async update(change) {
      const patch = readUpdate(change)
      if (patch) {
        await frame.restyle(patch)
        geometryRevision++
      }
      refresh()
      frame.observations.geometryChanged()
      return frame.diagnostics
    },
    /** What the chart did with the request's intent, when it had one. */
    get intent() { return frame.intent },
    /**
     * How the chart was fitted to its plot: `box` is the plot's size, `used`
     * every radius and stroke it is drawn with, `crowded` the ones the plot
     * was too small to give their floor, and `leftOut` what the request or
     * its mode left out.
     */
    get sizes() { return frame.fit(view.viewport.plot) }
  }
}

/**
 * What a mount's handle shares with every other chart, and the bookkeeping of
 * a change of data. `revision` reads the mount's source revision and
 * `refresh` redraws the chart in the look now in force.
 */
export function chartMembers(frame, view, revision, refresh) {
  let generation = 0, resizes = 0
  const answers = chartAnswers(view, revision, () => generation)
  return {
    /** For views where a reading is one authored row, never a generated index. */
    byId(rows) {
      return { sourceRevision: revision(), marks: rows.map(({ id }) => ({ id, members: [id] })) }
    },
    resized() {
      resizes++
      frame.observations.geometryChanged()
    },
    handle(extra) {
      let shared
      try {
        shared = Object.assign(frameHandle(frame, view, refresh, () => resizes), answers.members)
      } catch (error) {
        // A brush the chart has no axis for is refused once the chart is drawn. Take the drawing back down.
        extra.dispose?.()
        throw error
      }
      if (extra.semanticScene) {
        const read = extra.semanticScene
        extra.semanticScene = (...args) => {
          const scene = read(...args)
          const states = view.states
          if (!states.size) return scene
          return { ...scene, table: { ...scene.table, rows: scene.table.rows.map(row => {
            const state = states.get(row.id)
            return state ? { ...row, details: { ...row.details, dataState: state } } : row
          }) } }
        }
      }
      // Preserve live getters on both the shared handle and the chart-specific members.
      return Object.defineProperties(shared, Object.getOwnPropertyDescriptors(extra))
    },
    /** The data changed: call before the new frame is presented. `whole` says it was replaced, not extended. */
    changed(whole = false) {
      answers.sourceChanged()
      if (whole) generation++
    },
    /** Where the data stands, for `view.present` to announce with the frame it draws. */
    get source() { return { sourceRevision: revision(), generation } },
    /** Where the plot sits in the chart's outer box, as a reading page states it. */
    get place() {
      const { plot, width, height } = view.viewport
      return { origin: [plot.x, plot.y], outer: [width, height] }
    }
  }
}

/** Fill the context's current path as a mark, the way a style rule asks when one matched it. */
export function paintStyled(context, fill, style, box) {
  if (!style) {
    context.fillStyle = fill
    context.fill()
    return
  }
  const opacity = style.opacity ?? 1, ink = style.fill ?? fill
  if (ink !== "none") {
    interior(context, ink, style, opacity, 1, box)
    context.fill()
  }
  if (style.stroke && style.stroke !== "none") {
    context.globalAlpha = opacity * (style.strokeOpacity ?? 1)
    context.strokeStyle = style.strokeFromMark ? fill : style.stroke
    context.lineWidth = style.strokeWidth ?? 1
    if (style.dash) context.setLineDash(style.dash)
    context.stroke()
    if (style.dash) context.setLineDash([])
  }
  context.globalAlpha = 1
}

/** Stroke the context's current path as the cursor's ring, or as the selection's. */
export function strokeEmphasis(context, look, kind, fallback) {
  context.strokeStyle = look.ink(kind === "selected" ? "selection" : "cursor", fallback)
  context.lineWidth = kind === "selected" ? look.selection.strokeWidth : look.sizes.cursor
  context.stroke()
}

const turn = Math.PI * 2
/**
 * Add a disk to a path, or nothing when it has no radius. A Canvas throws
 * on a negative radius, so every disk a chart draws comes through here.
 */
export function traceDisk(path, x, y, radius) {
  if (!(radius > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return false
  path.arc(x, y, radius, 0, turn)
  return true
}

/**
 * Add a sector to a path: a wedge, or a piece of a ring when it has a hole.
 * It is drawn only where there is something to draw. An inner radius at or
 * beyond the outer one leaves no ring and is not drawn as one.
 */
export function traceSector(path, cx, cy, inner, outer, start, end) {
  if (!(outer > 0) || ![cx, cy, start, end].every(Number.isFinite)) return false
  const hole = inner > 0 ? inner : 0
  if (hole >= outer) return false
  path.arc(cx, cy, outer, start, end)
  if (hole > 0) path.arc(cx, cy, hole, end, start, true)
  else path.lineTo(cx, cy)
  path.closePath()
  return true
}

/** The records a view sends when style rules are in force, and nothing otherwise. */
export function ruledRecords(frame, records) {
  const settled = frame.theme?.dataStates?.settled
  return frame.authored.styleRules !== undefined || settled && Object.values(settled).some(look => Object.keys(look).length)
    ? records() : undefined
}
