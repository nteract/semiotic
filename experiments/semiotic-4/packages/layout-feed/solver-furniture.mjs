// What sits around each solver chart's plot. A mount knows its data, so it
// names which scales are axes and which names are legend entries. The engine
// decides every tick, label, margin and color from these descriptors.

const rowsAcross = new Set(["bump", "area", "difference", "stacked-area", "multi-axis-line"])
const valueUp = new Set(["grouped-bar", "stacked-bar", "dot", "swarm", "box", "violin"])
const valueAcross = new Set(["likert", "swimlane"])
// A swarm may legitimately refuse a narrower band when samples collide.
export const canFitWidth = chart => chart !== "swarm" && (rowsAcross.has(chart) || valueUp.has(chart) || valueAcross.has(chart))
export const readingFormat = (chart, format) => {
  if (rowsAcross.has(chart)) return format.y
  if (valueUp.has(chart) || valueAcross.has(chart) ||
      ["pie", "donut", "funnel", "gauge", "choropleth", "proportional-symbol-map", "word-cloud"].includes(chart)) return format.value
}
const listed = new Set([...rowsAcross, "grouped-bar", "stacked-bar", "likert", "swimlane", "pie", "donut", "funnel", "choropleth"])
export const hasSeriesKey = chart => listed.has(chart) && chart !== "choropleth"
const swatches = { bump: "line", "multi-axis-line": "line", dot: "circle", swarm: "circle" }

/** Whether a chart has axes or a legend of its own, so that it needs the furniture module by default. */
export function solverFurnished(chart) {
  return rowsAcross.has(chart) || valueUp.has(chart) || valueAcross.has(chart) || listed.has(chart)
}

/** Whether a chart is a stack, which a stated `parts` aim may draw as shares. */
export function solverStack(chart) {
  return chart === "stacked-area" || chart === "stacked-bar" || chart === "likert"
}

function extent(mark, axis) {
  const at = axis === "x" ? 0 : 1
  switch (mark.shape) {
    case "rect": return [mark[axis], mark[axis] + mark[axis === "x" ? "width" : "height"]]
    case "point": return [mark[axis] - mark.radius, mark[axis] + mark.radius]
    case "path": {
      let low = Infinity, high = -Infinity
      for (const point of mark.points) {
        low = Math.min(low, point[at])
        high = Math.max(high, point[at])
      }
      return [low, high]
    }
    default: return undefined
  }
}

/** The middle of the marks that share a first key, along one axis, in the order `ids` gives. */
function bands(scene, ids, axis, reserveEmpty) {
  const spans = new Map()
  for (const mark of scene.marks) {
    const span = extent(mark, axis)
    if (!span) continue
    const held = spans.get(mark.key[0])
    if (held) {
      held[0] = Math.min(held[0], span[0])
      held[1] = Math.max(held[1], span[1])
    } else spans.set(mark.key[0], span)
  }
  // A packed swarm can be asymmetric. Only an empty sample group
  // needs the nominal midpoint of its reserved slot.
  const length = axis === "x" ? scene.width : scene.height
  return ids.flatMap((label, i) => {
    const span = spans.get(label)
    if (span) return [{ label, at: (span[0] + span[1]) / 2 }]
    return reserveEmpty ? [{ label, at: length * (i + 0.5) / ids.length }] : []
  })
}

const scaleOf = (scene, id) => scene.scales.find(scale => scale.id === id)
const linear = (scale, side, dimension, format, grid) =>
  ({ side, scale: "linear", domain: scale.domain, range: scale.range, dimension, format, grid })

export function regionColor(value, low, high) {
  const t = low === high ? .5 : (value - low) / (high - low)
  return "hsl(190, 55%, " + (82 - t * 53) + "%)"
}

// The built-in ramp a map without a theme is drawn in, as the colors its legend shows.
function builtInRamp(steps) {
  const channel = (lightness, n) => {
    const k = (n + 190 / 30) % 12, a = .55 * Math.min(lightness, 1 - lightness)
    const value = lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(value * 255).toString(16).padStart(2, "0")
  }
  return Array.from({ length: steps }, (_, step) => {
    const lightness = (82 - step / (steps - 1) * 53) / 100
    return "#" + channel(lightness, 0) + channel(lightness, 8) + channel(lightness, 4)
  })
}

// Use the solver's per-row fallback for both labels and stacked-area readings.
export function matrixRowX({ domain: [lo, hi], range: [a, b] }, row, index) {
  return lo === hi ? (a + b) / 2 : a + ((row.x ?? index) - lo) / (hi - lo) * (b - a)
}

/**
 * The furniture of one solved frame: `{ axes, series, legend, swatch, ramp }`.
 * `groups` are the series the mount colors, in the order it met them, each
 * with the fill it draws that series in when no theme applies.
 */
export function solverFurniture(chart, scene, data, groups) {
  const axes = []
  if (rowsAcross.has(chart)) {
    const x = scaleOf(scene, "x")
    if (x && data.rows.every(row => Number.isFinite(row.x))) axes.push(linear(x, "bottom", "x", "x"))
    else if (x) {
      axes.push({ side: "bottom", scale: "band", dimension: "x", ticks: data.rows.map((row, i) =>
        ({ at: matrixRowX(x, row, i), label: row.id })) })
    }
    if (chart === "bump") {
      // Every series has the same rank scale: first at the top, last at the bottom.
      const rank = scene.scales.find(scale => scale.id.startsWith("series:"))
      if (rank) {
        const [first, last] = rank.domain, [from, to] = rank.range
        const ticks = []
        for (let place = first; place <= last; place++) {
          ticks.push({ at: first === last ? (from + to) / 2 : from + (place - first) / (last - first) * (to - from), label: String(place) })
        }
        axes.push({ side: "left", scale: "band", dimension: "y", ticks })
      }
    } else if (chart === "multi-axis-line") {
      // Each series has its own scale. The first two are the two axes a reader can tell apart.
      const [first, second] = scene.scales.filter(scale => scale.id.startsWith("series:"))
      if (first) axes.push(linear(first, "left", "y", "y", true))
      if (second) axes.push(linear(second, "right", "y2", "y"))
    } else {
      const y = scaleOf(scene, "y")
      if (y) axes.push(linear(y, "left", "y", "y", true))
    }
  } else if ((valueUp.has(chart) || valueAcross.has(chart)) && data.orientation !== "radial") {
    const value = scaleOf(scene, "value")
    const ids = (data.rows ?? data.groups).map(row => row.id)
    const ticks = axis => bands(scene, ids, axis, Boolean(data.groups))
    if (valueUp.has(chart) && data.orientation !== "horizontal") {
      if (value) axes.push(linear(value, "left", "y", "value", true))
      axes.push({ side: "bottom", scale: "band", dimension: "x", ticks: ticks("x") })
    } else {
      if (value) axes.push(linear(value, "bottom", "x", "value", true))
      axes.push({ side: "left", scale: "band", dimension: "y", ticks: ticks("y") })
    }
  }
  // A difference chart colors each span by the series that leads in it.
  const series = chart === "difference" ? groups.map(group => ({ ...group, label: group.label + " higher" })) : groups
  const furniture = { axes, series, legend: hasSeriesKey(chart) || data.orientation === "radial", swatch: swatches[chart] }
  if (chart === "choropleth" && data.length) {
    const values = data.map(region => region.value)
    let low = Infinity, high = -Infinity
    for (const value of values) {
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
    furniture.ramp = { domain: [low, high], values, stops: builtInRamp(9) }
    furniture.legend = true
    // A map's regions take the ramp's colors; its legend lists the ramp, not the regions.
    furniture.series = []
  }
  return furniture
}

const finite = scale => scale && [...scale.domain, ...scale.range].every(Number.isFinite)

/** The two numeric axes of a chart whose solved scene has an `x` and a `y` scale. */
export function xyAxes(scales) {
  const axes = []
  const x = scales.find(scale => scale.id === "x"), y = scales.find(scale => scale.id === "y")
  if (finite(x)) axes.push(linear(x, "bottom", "x", "x"))
  if (finite(y)) axes.push(linear(y, "left", "y", "y", true))
  return axes
}
