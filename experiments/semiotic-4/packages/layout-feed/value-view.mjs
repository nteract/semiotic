// One number is read with its unit, what it is compared with and how far it
// is from its goal. Which direction is better is the author's to say: a
// change is colored only when the request states it.
import { formatValue } from "./value-format.mjs"
import { spanFraction } from "@semiotic-experiment/host-core/core/span.js"

/** The most threshold zones one value is read against. */
const MAX_THRESHOLDS = 32
const known = ["animation", "value", "label", "caption", "format", "locale", "currency", "precision", "prefix", "suffix", "unit",
  "comparison", "delta", "deltaFormat", "showDeltaPercent", "direction", "target", "meter", "thresholds", "align", "description"]
const formats = ["number", "currency", "percent", "compact", "duration"]
const directions = ["higher-is-better", "lower-is-better", "neutral"]
const levels = { success: "rise", warning: "caution", danger: "fall", info: "note", neutral: "text" }
const anchors = { start: "start", center: "middle", end: "end" }

function only(record, allowed, name) {
  if (!record || typeof record !== "object" || Array.isArray(record)) throw TypeError("Expected " + name + " as an object")
  for (const key of Object.keys(record)) if (!allowed.includes(key)) throw TypeError("Unknown " + name + " option " + key)
  return record
}
function finite(n, name) {
  if (typeof n !== "number" || !Number.isFinite(n)) throw TypeError("Expected a finite " + name)
  return n
}
function words(text, name) {
  if (text !== undefined && (typeof text !== "string" || !text.trim())) throw TypeError("Expected " + name + " as text")
  return text
}

/** A duration in milliseconds, rounded before it is split so that 59,999 reads 1m and never 60s. */
function duration(ms) {
  const sign = ms < 0 ? "-" : "", v = Math.abs(ms), pair = (major, a, minor, b) => major + a + (minor ? " " + minor + b : "")
  if (Math.round(v) < 1000) return sign + Math.round(v) + "ms"
  if (Math.round(v / 10) / 100 < 60) return sign + Math.round(v / 10) / 100 + "s"
  const s = Math.round(v / 1000)
  if (s < 3600) return sign + pair(Math.floor(s / 60), "m", s % 60, "s")
  const m = Math.round(v / 60000)
  if (m < 1440) return sign + pair(Math.floor(m / 60), "h", m % 60, "m")
  const h = Math.round(v / 3600000)
  return sign + pair(Math.floor(h / 24), "d", h % 24, "h")
}

function formatter(format = "number", { locale, currency, precision }, name) {
  if (typeof format !== "function" && !formats.includes(format)) throw TypeError("Expected " + name + " as " + formats.join(", ") + " or a function")
  const money = format === "currency", digits = precision ?? (money ? 2 : format === "percent" || format === "compact" ? 1 : 0)
  const write = typeof format === "function" ? format : format === "duration" ? duration : new Intl.NumberFormat(locale, {
    maximumFractionDigits: digits, minimumFractionDigits: money ? digits : 0,
    ...(money ? { style: "currency", currency } : format === "percent" ? { style: "percent" } : format === "compact" && { notation: "compact" })
  }).format
  return n => {
    const text = write(n)
    if (typeof text !== "string" || !text.trim()) throw TypeError("Expected " + name + " to return text")
    return text
  }
}

// Text is fitted without measuring it, so that a server and a browser draw
// the same sizes. The widths are generous: a line may end short of the edge.
const narrow = new Set(" .,:;'|!()[]ijl"), wide = new Set("MW@%mw▲▼—…")
function em(text) {
  let total = 0
  for (const ch of text) total += narrow.has(ch) ? 0.34 : wide.has(ch) ? 0.92 : ch >= "A" && ch <= "Z" ? 0.72 : 0.62
  return total
}
const smallest = 6
function fit(text, most, room) {
  const size = Math.min(most, room / em(text))
  if (size >= smallest) return { text, size }
  const cut = [...text]
  while (cut.length > 1 && em(cut.join("") + "…") * smallest > room) cut.pop()
  return { text: cut.join("").trimEnd() + "…", size: smallest }
}

const base = { label: 13, caption: 11, value: 44, change: 13, target: 12 }
const lead = 1.3, gap = 4, bar = 4, barGap = 8
/** The width at which the lines are drawn at the sizes above. */
const usual = 280
/** The lines one plot holds, top to bottom: each a size, a place and the room a pointer has. */
function stack(rows, plot, heading) {
  const held = Object.fromEntries(rows.map(row => [row.id, row])), listed = []
  const line = (key, text, paint) => { if (text) listed.push({ key, text, paint, most: base[key] }) }
  line("label", heading.label, "muted")
  line("caption", heading.caption, "muted")
  if (held.value) line("value", held.value.text, held.value.paint)
  else listed.push({ key: "value", text: "—", paint: "muted", most: base.value })
  const change = held.comparison ?? held.value?.change
  line("change", change?.text, change?.paint)
  line("target", held.target?.text, "muted")
  const meter = held.target?.meter ?? held.value?.meter
  const tall = listed.reduce((sum, { most }, i) => sum + most * lead + (i ? gap : 0), 0) + (meter ? barGap + bar : 0)
  const pad = Math.min(16, Math.min(plot.width, plot.height) * 0.08), room = plot.width - 2 * pad
  // Type follows the width, so tiles of one size agree whatever each holds. Height only makes it smaller.
  const scale = Math.min(3, plot.width / usual, (plot.height - 2 * pad) / tall)
  if (!(scale > 0 && room > 0)) throw RangeError("The plot is too small for a value")
  const align = heading.align, x = align === "start" ? pad : align === "end" ? plot.width - pad : plot.width / 2
  const placed = { pad, room, scale, tall, x, anchor: anchors[align] }
  // Lines start at the top, where a row of tiles lines up. A centered reading is centered both ways.
  let y = align === "center" ? (plot.height - tall * scale) / 2 : pad
  listed.forEach(({ key, text, paint, most }, i) => {
    if (i) y += gap * scale
    const height = most * lead * scale
    placed[key] = { ...fit(text, most * scale, room), paint, top: y, height, mid: y + height / 2 }
    y += height
  })
  if (meter) placed.meter = { ...meter, top: y + barGap * scale, height: bar * scale }
  return placed
}

/**
 * A mounted reading of one number: the value with its unit, the change from a
 * comparison, the share of a target reached, and a meter. Returns the mount's
 * name, its framework kind, its request, and the reading in words.
 */
export function valueView(options) {
  only(options, known, "value")
  const { value, label, caption, unit, comparison, target, thresholds = [], align = "start", description,
    locale = "en-US", currency = "USD", precision, prefix = "", suffix = "", direction = "neutral", showDeltaPercent } = options
  for (const [name, text] of [["label", label], ["caption", caption], ["unit", unit], ["description", description]]) words(text, name)
  if (typeof prefix !== "string" || typeof suffix !== "string") throw TypeError("Expected prefix and suffix as text")
  if (!Object.hasOwn(anchors, align)) throw TypeError("Expected align as start, center or end")
  if (!directions.includes(direction)) throw TypeError("Expected direction as " + directions.join(", "))
  if (precision !== undefined && !(Number.isInteger(precision) && precision >= 0 && precision <= 20)) throw RangeError("Expected precision from 0 to 20")
  if (showDeltaPercent !== undefined && typeof showDeltaPercent !== "boolean") throw TypeError("Expected showDeltaPercent as true or false")
  const context = { locale, currency, precision }
  const write = formatter(options.format, context, "format")
  const percent = (digits, sign = "auto") => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: digits, signDisplay: sign }).format
  // A share is never rounded onto the whole: 99.93% of a goal has not reached it.
  function share(part) {
    for (let digits = 0; digits <= 2; digits++) if (part === 1 || percent(digits)(part) !== percent(digits)(1)) return percent(digits)(part)
    return (part < 1 ? "under " : "over ") + percent(0)(1)
  }
  const shown = (n, write) => prefix + write(n) + suffix + (unit ? " " + unit : "")

  if (comparison !== undefined) {
    only(comparison, ["value", "label", "format", "direction"], "comparison")
    finite(comparison.value, "comparison value")
    words(comparison.label, "comparison label")
    if (comparison.direction !== undefined && !directions.includes(comparison.direction)) throw TypeError("Expected comparison direction as " + directions.join(", "))
  }
  if (target !== undefined) {
    only(target, ["value", "label", "format"], "target")
    finite(target.value, "target value")
    words(target.label, "target label")
  }
  if (options.delta !== undefined) finite(options.delta, "delta")
  if (!Array.isArray(thresholds)) throw TypeError("Expected thresholds as a list")
  if (thresholds.length > MAX_THRESHOLDS) throw RangeError("Value threshold limit exceeded")
  thresholds.forEach((zone, i) => {
    only(zone, ["at", "level", "color", "label"], "threshold")
    if (typeof zone.at !== "number" || Number.isNaN(zone.at) || zone.at === Infinity || i && !(zone.at > thresholds[i - 1].at))
      throw RangeError("Expected thresholds in increasing order of at")
    if (!Object.hasOwn(levels, zone.level)) throw TypeError("Expected a threshold level of " + Object.keys(levels).join(", "))
    if (zone.color !== undefined && !/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(zone.color)) throw TypeError("Expected a threshold color as a hex color")
    words(zone.label, "threshold label")
  })
  const gauge = options.meter === true ? {} : options.meter || undefined
  if (options.meter !== undefined && typeof options.meter !== "boolean") only(options.meter, ["max", "min"], "meter")
  let span
  if (gauge) {
    const min = gauge.min ?? 0, max = gauge.max ?? target?.value
    if (max === undefined) throw TypeError("A meter needs a target or a max")
    if (!(finite(max, "meter max") > finite(min, "meter min"))) throw RangeError("Expected the meter max above its min")
    span = { min, max }
  }
  const heading = { label, caption, align }
  function request(rows) {
    const result = makePlot(rows)
    result.mark[formatValue] = n => shown(n, write)
    return result
  }
  const makePlot = rows => ({
    ...(options.animation !== undefined && { animation: options.animation }),
    title: label ?? "Value",
    ...(description && { description }),
    plot: { width: usual, height: Math.max(72, Math.ceil(stack(rows, { width: usual, height: 1e4 }, heading).tall) + 32) },
    data: rows, x: "words", y: "value", label: "label",
    axes: { x: { label: "In words", draw: false }, y: { label: unit ?? "Value", draw: false } },
    layout({ rows: placed, plot }) {
      const at = stack(placed.map(row => row.datum), plot, heading)
      return placed.map(({ id }) => ({ id, x: plot.width / 2, y: at[id === "comparison" ? "change" : id].mid }))
    },
    mark(row, { rows: placed, plot }) {
      const at = stack(placed.map(row => row.datum), plot, heading)
      const text = ({ text, size, mid, paint }) => ({ shape: "text", text, x: at.x, y: mid, anchor: at.anchor, fontSize: size, fill: paint })
      const band = ({ top, height }, reach = 0) => ({ shape: "rect", x: at.pad, y: top - reach, width: at.room, height: height + 2 * reach })
      if (row.id === "comparison") return { drawing: text(at.change), hitArea: band(at.change) }
      const line = at[row.id], drawing = [text(line)], hitArea = [band(line)]
      if (row.change) { drawing.push(text(at.change)); hitArea.push(band(at.change)) }
      if (row.meter) {
        const { top, height, filled, over, paint, goal } = at.meter, part = (x, width, look) => ({ shape: "rect", x, y: top, width, height, ...look })
        drawing.push(part(at.pad, at.room, { fill: "muted", opacity: 0.25 }))
        if (filled > 0) drawing.push(part(at.pad, at.room * filled, { fill: paint }))
        // Past its max a meter is full, and its last eighth says so.
        if (over) drawing.push(part(at.pad + at.room * 0.88, at.room * 0.12, { fill: "fall" }))
        if (goal) drawing.push({ shape: "rect", x: at.pad + at.room * goal - at.scale, y: top - 2 * at.scale, width: 2 * at.scale, height: height + 4 * at.scale, fill: "text" })
        hitArea.push(band(at.meter, 2 * at.scale))
      }
      return { drawing, hitArea }
    },
    background({ rows: placed, plot }) {
      const at = stack(placed.map(row => row.datum), plot, heading)
      return ["label", "caption", ...placed.length ? [] : ["value"]].filter(key => at[key]).map(key =>
        ({ shape: "text", text: at[key].text, x: at.x, y: at[key].mid, anchor: at.anchor, fontSize: at[key].size, fill: at[key].paint }))
    }
  })
  // No value is no reading. A number that is not finite is a mistake, and is refused.
  if (value === null || value === undefined) return { mount: "mountPlot", kind: "plot", reading: null, request: request([]) }
  finite(value, "value, or null for no reading")

  const zone = thresholds.findLast(zone => zone.at <= value)
  const level = zone?.level ?? "neutral", paint = zone?.color ?? levels[level]
  const said = [shown(value, write)]
  const rows = [{ id: "value", label: label ?? "Value", value, text: said[0], paint }]

  const delta = options.delta ?? (comparison && value - comparison.value)
  let sentiment = "neutral", deltaShown = null, deltaPercent = null
  if (delta !== undefined) {
    if (!Number.isFinite(delta)) throw RangeError("The change from the comparison overflows")
    const writeDelta = formatter(options.deltaFormat ?? options.format, context, "deltaFormat")
    const flat = delta === 0 || writeDelta(Math.abs(delta)) === writeDelta(0)
    const better = comparison?.direction ?? direction
    if (!flat && better !== "neutral") sentiment = (better === "lower-is-better" ? delta < 0 : delta > 0) ? "positive" : "negative"
    const amount = shown(Math.abs(delta), writeDelta), from = comparison?.label ? " from " + comparison.label : ""
    const ratio = comparison && comparison.value !== 0 && (showDeltaPercent ?? true) ? delta / Math.abs(comparison.value) : undefined
    // A change too small to show as a share is said to be small, not to be nothing.
    const small = ratio !== undefined && percent(1)(Math.abs(ratio)) === percent(1)(0)
    const part = small ? "<" + percent(1)(0.001) : ratio !== undefined && percent(1, "never")(ratio)
    deltaShown = flat ? shown(0, writeDelta) : (delta > 0 ? "+" : "−") + amount
    deltaPercent = ratio === undefined || flat ? null : small ? part : percent(1, "exceptZero")(ratio).replace("-", "−")
    const judged = sentiment === "positive" ? ", better" : sentiment === "negative" ? ", worse" : ""
    said.push(flat ? "no change" + from : (delta > 0 ? "up " : "down ") + amount + (deltaPercent ? " (" + part + ")" : "") + from + judged)
    const change = {
      text: flat ? "No change" + from : (delta > 0 ? "▲ " : "▼ ") + deltaShown + (deltaPercent ? " (" + deltaPercent + ")" : "") + from,
      paint: sentiment === "positive" ? "rise" : sentiment === "negative" ? "fall" : "muted"
    }
    if (comparison) {
      const wrote = shown(comparison.value, formatter(comparison.format ?? options.format, context, "comparison format"))
      rows.push({ id: "comparison", label: comparison.label ?? "Comparison", words: wrote, value: comparison.value, ...change })
    } else rows[0].change = change
  }

  let progress = null
  if (target) {
    const wrote = shown(target.value, formatter(target.format ?? options.format, context, "target format"))
    const amount = target.label ? target.label + " (" + wrote + ")" : wrote
    if (target.value !== 0) progress = value / target.value
    const text = progress === null ? "target " + amount : share(progress) + " of " + amount
    said.push(text)
    rows.push({ id: "target", label: target.label ?? "Target", words: wrote, value: target.value, text: text[0].toUpperCase() + text.slice(1) })
  }
  if (span) {
    const reached = spanFraction(value, span.min, span.max), filled = Math.min(1, Math.max(0, reached))
    // The share of a span that starts above zero is not a share of its max.
    if (!target) said.push(share(reached) + (span.min ? " of the way from " + shown(span.min, write) + " to " : " of ") + shown(span.max, write))
    // A goal inside the meter's span is ticked on it.
    const goal = target && spanFraction(target.value, span.min, span.max)
    rows.at(target ? -1 : 0).meter = { filled, over: value > span.max, paint: paint === "text" ? "series" : paint, ...(goal > 0 && goal < 1 && { goal }) }
  }
  if (zone?.label) said.push(zone.label)
  rows[0].words = said.join(", ")
  return { mount: "mountPlot", kind: "plot", request: request(rows), reading: {
    value, shown: said[0], level, paint, delta: delta ?? null, deltaShown, deltaPercent, sentiment, progress,
    sentence: (label ? label + ": " : "") + rows[0].words
  } }
}
