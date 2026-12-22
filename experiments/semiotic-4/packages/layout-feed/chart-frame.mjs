import { canvasInk, plainJson } from "./dist/theme.js"
import { chartObservations } from "./dist/observations.js"
import { loadFramePresentation } from "./frame-view.mjs"
import { chartAnswers } from "./chart-answers.mjs"

const members = ["axes", "legend", "labels", "theme", "styleRules", "intent", "mode", "inline"]
const labelKeys = ["xLabel", "yLabel", "y2Label"]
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
 * `labels`, `theme`, `styleRules`, `intent`, `mode` and `inline`. The mount
 * checks what is left, so an unknown key is still refused by the chart it
 * was sent to.
 */
export function splitFrameRequest(request) {
  const shared = {}, rest = {}
  for (const [key, value] of Object.entries(request)) (members.includes(key) ? shared : rest)[key] = value
  return [shared, rest]
}

/** The most tick values a request names for one axis, and the highest count it asks for. The engine holds the same cap. */
const MAX_TICKS = 256

function checkTicks(key, ticks) {
  const name = "axes." + key + ".ticks"
  const count = Array.isArray(ticks) ? ticks.length : ticks
  if (Number.isInteger(count) && count > MAX_TICKS) {
    throw RangeError("Expected " + name + " to ask for at most " + MAX_TICKS)
  }
  if (Array.isArray(ticks)) {
    if (!ticks.length) throw TypeError("Expected " + name + " to list finite numbers")
    for (const tick of ticks) if (!Number.isFinite(tick)) throw TypeError("Expected " + name + " to list finite numbers")
  } else if (!Number.isInteger(ticks) || ticks < 1) throw TypeError("Expected " + name + " to be a count from 1 or a list of numbers")
}

/**
 * Which axes a request leaves on: both, unless `axes` says otherwise. An
 * axis given as `{ ticks }` is on; `readTicks` gives what it asks for.
 */
export function readAxes(axes) {
  if (axes === undefined || axes === true) return { x: true, y: true }
  if (axes === false) return { x: false, y: false }
  if (axes === null || typeof axes !== "object" || Array.isArray(axes)) throw TypeError("Expected axes to be a boolean or { x, y }")
  for (const key of Object.keys(axes)) {
    if (key !== "x" && key !== "y") throw TypeError("Unknown axes option " + key)
    const axis = axes[key]
    if (axis === undefined || typeof axis === "boolean") continue
    if (axis === null || typeof axis !== "object" || Array.isArray(axis)) throw TypeError("Expected axes." + key + " to be a boolean or { ticks }")
    for (const option of Object.keys(axis)) if (option !== "ticks") throw TypeError("Unknown axes." + key + " option " + option)
    if (axis.ticks !== undefined) checkTicks(key, axis.ticks)
  }
  return { x: axes.x !== false, y: axes.y !== false }
}

/**
 * The ticks a request asks of its numeric axes, by dimension: the values it
 * names, or a count of round ones. `readAxes` checks them. An axis that asks
 * for none keeps its two ends and its middle.
 */
export function readTicks(axes) {
  const ticks = {}
  if (axes === null || typeof axes !== "object") return ticks
  for (const key of ["x", "y"]) {
    const asked = axes[key]?.ticks
    if (asked !== undefined) ticks[key] = Array.isArray(asked) ? [...asked] : asked
  }
  return ticks
}

/** The axis titles a request gives, checked. */
export function readLabels(labels) {
  if (labels === undefined) return {}
  if (labels === null || typeof labels !== "object" || Array.isArray(labels)) throw TypeError("Expected labels to be an object")
  for (const [key, value] of Object.entries(labels)) {
    if (!labelKeys.includes(key)) throw TypeError("Unknown labels option " + key)
    if (value !== undefined && typeof value !== "string") throw TypeError("Expected labels." + key + " to be a string")
  }
  return { ...labels }
}

function readOptions({ tooltip, format, onChange, annotations }) {
  if (tooltip !== undefined && tooltip !== false && typeof tooltip !== "function")
    throw TypeError("Expected tooltip to be false or a function")
  if (format !== undefined) {
    if (format === null || typeof format !== "object") throw TypeError("Expected format to be an object")
    for (const [key, value] of Object.entries(format)) {
      if (!formatKeys.includes(key)) throw TypeError("Unknown format option " + key)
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
    neutral: colors.neutral, cursor: colors.focus, rise: colors.success, fall: colors.danger, surface: colors.surface,
    grid: colors.grid, selection: theme.selection.color }
  const forced = system && { text: system.text, muted: system.text, edge: system.text, neutral: system.text,
    grid: system.text, cursor: system.highlight, selection: system.highlight, surface: system.background }
  const styles = new Map()
  for (const style of packet?.styles ?? []) {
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
    /** The color of a role: `series`, `text`, `muted`, `edge`, `neutral`, `grid`, `cursor`, `selection`, `rise`, `fall` or `surface`. */
    ink(role, fallback) { return forced?.[role] ?? roles?.[role] ?? fallback },
    /** The color of the series at `index` in the order the mount named them. */
    series(index, fallback) { return series[index] ?? fallback },
    /** A ramp's color for the value at `index` in the order the mount listed them. */
    heat(index, fallback) { return packet?.ramp?.fills?.[index] ?? fallback },
    /** What the style rules ask of the record at `index`, or nothing. */
    style(index) { return styles.get(index) },
    font(fallback) { return theme?.typography.fontFamily ?? fallback },
    /** Every radius and stroke the view draws with, fitted to its plot. */
    sizes,
    selection: { opacity: theme?.selection.opacity ?? 0.35, strokeWidth: sizes.selection },
    marks: theme?.marks ?? null
  }
}

function create(chart, shared, options, normalize) {
  // A sparkline is a shorthand: each member it sets gives way to the one the request states.
  const sparkline = readMode(shared.mode)
  const axes = readAxes(shared.axes ?? (sparkline ? false : undefined))
  const ticks = readTicks(shared.axes)
  if (shared.legend !== undefined && typeof shared.legend !== "boolean") throw TypeError("Expected legend to be a boolean")
  const legend = shared.legend ?? !sparkline
  if (shared.inline !== undefined && typeof shared.inline !== "boolean") throw TypeError("Expected inline to be a boolean")
  const inline = shared.inline ?? sparkline
  const labels = readLabels(shared.labels)
  const { tooltip, format, onChange, annotations } = readOptions(options)
  // A chart in a line of text is read, not explored, unless its host words a tooltip for it.
  const reading = !inline || typeof tooltip === "function"
  const leftOut = [!axes.x && !axes.y && "axes", !legend && "legend", inline && "summary", inline && "table",
    !reading && "reading"].filter(Boolean)
  let fitted
  const observations = chartObservations(onChange)
  let view, disposed = false
  let report = { theme: null, diagnostics: [], settings: {} }
  let authored = { theme: shared.theme, styleRules: shared.styleRules }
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

  /** Keep the axes the request left on, and give each its label. */
  function described(furniture) {
    const kept = (furniture.axes ?? []).filter(axis => axes[axis.dimension === "x" ? "x" : "y"])
    return kept.map(({ dimension, format: _, ...described }) => {
      const title = labels[dimension === "x" ? "xLabel" : dimension === "y2" ? "y2Label" : "yLabel"]
      // A band axis lists its own categories. Only a numeric one takes the ticks a request asks for.
      const asked = described.scale === "linear" ? ticks[dimension === "x" ? "x" : "y"] : undefined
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
      const kept = (furniture.axes ?? []).filter(axis => axes[axis.dimension === "x" ? "x" : "y"])
      const request = plainJson({ plot, axes: described(furniture), notes: axes.x || axes.y ? furniture.notes : undefined,
        series: furniture.series, legend: legend && Boolean(furniture.legend), swatch: furniture.swatch,
        ramp: furniture.ramp, records: furniture.records, forced: system ? true : undefined })
      let packet = view.present(request)
      // A host words the ticks; the engine still decides which of them fit.
      let worded = false
      kept.forEach((axis, index) => {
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
    restyle(theme, styleRules) {
      active()
      const look = { theme, styleRules }
      const next = queue.then(async () => {
        active()
        if (!view) {
          if (theme === undefined && styleRules === undefined) return []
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
 */
export async function openChartFrame(chart, shared = {}, options = {}, { furnished = false, normalize, plot } = {}) {
  const { frame, load } = create(chart, shared, options, normalize)
  const wanted = shared.theme !== undefined || shared.styleRules !== undefined || shared.intent !== undefined ||
    (furnished && (frame.axes.x || frame.axes.y || frame.legend)) ||
    (plot !== undefined && Math.min(plot.width, plot.height) < sizesSettle)
  try {
    if (wanted) await load({ theme: shared.theme, styleRules: shared.styleRules })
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

/**
 * The part of a mount's handle every chart shares. `view` is the Canvas view
 * and `refresh` redraws the chart after its look changed.
 */
export function frameHandle(frame, view, refresh, resizes = () => 0) {
  let geometryRevision = 0
  return {
    get geometryRevision() { return geometryRevision + resizes() },
    /** What the reader is doing: the hovered, focused and selected marks, frozen. */
    state() { return frame.observations.state() },
    /** Hear every later change of `state()`. Returns the function that stops it. */
    subscribe(listener) { return frame.observations.subscribe(listener) },
    /** Select the mark with this id, or clear the selection with null. Returns whether the mark is drawn. */
    select(id) { return view.select(id) },
    highlightSurface() { return { ...view.highlightSurface(), subscribeGeometry: frame.observations.subscribeGeometry } },
    /** Replace the theme and style rules. Resolves with the theme's diagnostics after the chart is redrawn. */
    async setTheme(theme, styleRules) {
      const diagnostics = await frame.restyle(theme, styleRules)
      geometryRevision++
      refresh()
      frame.observations.geometryChanged()
      return diagnostics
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
      const shared = Object.assign(frameHandle(frame, view, refresh, () => resizes), answers.members)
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
export function paintStyled(context, fill, style) {
  if (!style) {
    context.fillStyle = fill
    context.fill()
    return
  }
  const opacity = style.opacity ?? 1, ink = style.fill ?? fill
  if (ink !== "none") {
    context.globalAlpha = opacity * (style.fillOpacity ?? 1)
    context.fillStyle = ink
    context.fill()
  }
  if (style.stroke && style.stroke !== "none") {
    context.globalAlpha = opacity * (style.strokeOpacity ?? 1)
    context.strokeStyle = style.stroke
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
  return frame.authored.styleRules === undefined ? undefined : records()
}
