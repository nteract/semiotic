import { chartObservations } from "@semiotic-experiment/host-core/core/observations.js"
import { plainJson } from "@semiotic-experiment/host-core/core/theme.js"
import { chartAnswers } from "./chart-answers.mjs"
import { readAxes, readLegend, requestBrushes, readUpdate } from "./chart-frame.mjs"

/**
 * What a rect presentation opens with besides its chart: the request's
 * `axes` and `legend`, checked, with only what differs from a chart that was
 * given none. The engine decides the margins they need. `asked` holds what
 * the mount itself answers: the brush each axis asked for and its label.
 */
export function rectFurniture({ axes, legend }, scaled = false) {
  const drawn = readAxes(axes)
  if (Object.keys(drawn.ticks).length) throw TypeError("A chart whose ticks stand at its bins takes no ticks")
  if (Object.keys(drawn.extents).length) throw TypeError("This chart sets the limits of its own axes")
  const key = readLegend(legend)
  if (key.interaction !== undefined) throw TypeError("This chart's legend takes no interaction")
  const { x: xLabel, y: yLabel } = drawn.labels
  if (drawn.labels.y2 !== undefined || drawn.brushes.y2) throw TypeError("A chart with one value axis has no y2 axis")
  return {
    furniture: {
      // A heatmap has no legend unless it is asked for one. Then it lists its color scale.
      ...((key.shown === false || (key.shown === true && scaled)) && { legend: key.shown }),
      ...(!(drawn.x && drawn.y) && { axes: { x: drawn.x, y: drawn.y } }),
      ...((xLabel !== undefined || yLabel !== undefined) && {
        labels: { ...(xLabel !== undefined && { xLabel }), ...(yLabel !== undefined && { yLabel }) } })
    },
    asked: { brushes: drawn.brushes, labels: drawn.labels }
  }
}

/** The plot a sparkline is drawn in unless its request says another. */
export const sparklineBox = Object.freeze({ width: 120, height: 24 })

/**
 * What a rect chart's `mode` and `inline` ask of it. `"sparkline"` is a
 * shorthand for no axes, no legend, `inline` and a 120 by 24 plot; each
 * member the request states wins over it. An inline chart is read only when
 * its host words a tooltip for it.
 */
export function rectSetting({ mode, inline, axes, legend }, { tooltip }) {
  if (mode !== undefined && mode !== "sparkline") throw TypeError("Unknown mode " + String(mode))
  const sparkline = mode === "sparkline"
  if (inline !== undefined && typeof inline !== "boolean") throw TypeError("Expected inline to be a boolean")
  const placed = inline ?? sparkline
  const drawn = { axes: axes ?? (sparkline ? false : undefined), legend: legend ?? (sparkline ? false : undefined) }
  const reading = !placed || typeof tooltip === "function"
  const shown = readAxes(drawn.axes)
  return { sparkline, ...drawn, inline: placed, reading,
    leftOut: [!shown.x && !shown.y && "axes", drawn.legend === false && "legend", placed && "summary", placed && "table",
      !reading && "reading"].filter(Boolean) }
}

/** What a rect chart reports of its plot. Its marks are rectangles the engine sizes, so it names no radius or stroke. */
export function rectFit(view, setting) {
  const { plot } = view.viewport
  return { box: [plot.width, plot.height], used: {}, crowded: [], leftOut: [...setting.leftOut] }
}

/**
 * Check the options every mount shares, and open the store a rect view
 * reports its hovered, focused and selected mark to.
 */
export function rectObservations({ tooltip, onChange, annotations }) {
  if (tooltip !== undefined && tooltip !== false && typeof tooltip !== "function")
    throw TypeError("Expected tooltip to be false or a function")
  if (onChange !== undefined && typeof onChange !== "function") throw TypeError("Expected onChange to be a function")
  if (annotations !== undefined && typeof annotations !== "function") throw TypeError("Expected annotations to be a function")
  return chartObservations(onChange)
}

/**
 * The part of a handle a rect chart shares with every other mount, and the
 * bookkeeping of a change of data. `revision` reads the source revision the
 * chart is drawing, and `restyle(theme, styleRules)` repaints it in a new
 * look and resolves with the theme's diagnostics. `own` holds the look the
 * chart was mounted with, what its axes asked for (`asked`, from
 * `rectFurniture`), `ground()` for what a brush is drawn on, the mount's
 * `format`, and a function for each setting it can change in place.
 */
export function rectMembers(view, observations, revision, restyle, setting, own = {}) {
  let generation = 0, geometryRevision = 0, look = plainJson(own.look ?? {}), diagnostics = []
  const answers = chartAnswers(view, revision, () => generation)
  return {
    handle(extra) {
      let brushes
      try {
        brushes = requestBrushes(own.asked?.brushes ?? {}, own.asked?.labels ?? {}, own.format ?? {},
          second => second ? undefined : own.ground?.(), observations)
      } catch (error) {
        // A brush the chart has no axis for is refused once the chart is drawn. Take the drawing back down.
        extra.dispose?.()
        throw error
      }
      return Object.defineProperties({
        /** How the chart was fitted to its plot, and what the request or its mode left out. */
        get sizes() { return rectFit(view, setting) },
        /** What the reader is doing: the hovered, focused and selected marks, frozen. */
        state() { return observations.state() },
        /** Hear every later change of `state()`. Returns the function that stops it. */
        subscribe(listener) { return observations.subscribe(listener) },
        /** Select the mark with this id, or clear the selection with null. Returns whether the mark is drawn. */
        select(id) { return view.select(id) },
        highlightSurface() {
          return { ...view.highlightSurface(), subscribeGeometry: observations.subscribeGeometry, brushRegions: () => brushes.regions() }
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
          const patch = readUpdate(change, own.settings)
          if (patch) {
            const next = { ...look, ...patch }
            diagnostics = restyle(next.theme, next.styleRules)
            look = next
            geometryRevision++
          }
          for (const key of Object.keys(own.settings ?? {})) if (Object.hasOwn(change, key)) own.settings[key](change[key])
          if (patch) observations.geometryChanged()
          return diagnostics
        },
        get geometryRevision() { return geometryRevision },
        ...answers.members
      }, Object.getOwnPropertyDescriptors(extra))
    },
    /** The data changed: call before the new frame is presented. `whole` says it was replaced, not extended. */
    changed(whole = false) {
      answers.sourceChanged()
      if (whole) generation++
    },
    /** Where the data stands, for `view.present` to announce with the frame it draws. */
    get source() { return { sourceRevision: revision(), generation } }
  }
}
