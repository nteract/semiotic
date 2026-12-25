// A calendar places each day by its week and weekday. Which day an instant
// falls on depends on where it is read, and a day without a reading is not a
// day that measured zero. Both are stated here rather than guessed.
import { spanFraction } from "@semiotic-experiment/host-core/core/span.js"

/** The most days one calendar covers: three years, one of them a leap year. */
const MAX_DAYS = 1096
const DAY = 86400000
const reductions = {
  sum: values => values.reduce((total, value) => total + value, 0),
  // The day limit bounds the number of days, not the number of readings on a day.
  mean(values) {
    let total = 0, low = Infinity, high = -Infinity
    for (const value of values) {
      total += value
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
    if (low === high) return low
    if (Number.isFinite(total)) return Math.min(high, Math.max(low, total / values.length))
    const scale = Math.max(Math.abs(low), Math.abs(high))
    const mean = values.reduce((sum, value) => sum + value / scale, 0) / values.length
    return Math.min(high, Math.max(low, mean * scale))
  },
  count: values => values.length
}
const known = ["data", "date", "value", "id", "aggregate", "timeZone", "weekStart", "from", "to", "extent", "locale"]

const iso = day => new Date(day * DAY).toISOString().slice(0, 10)
/** The day number of a calendar date, or undefined for text that names none. */
function civil(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return
  const at = Date.parse(text + "T00:00:00Z")
  if (Number.isNaN(at) || iso(at / DAY) !== text) throw RangeError(text + " is not a date")
  return at / DAY
}
function bound(text, name) {
  const day = civil(text)
  if (day === undefined) throw TypeError("Expected " + name + " as YYYY-MM-DD")
  return day
}
/** Reads the day an instant falls on in one zone. */
function dayReader(timeZone) {
  let parts
  return value => {
    const day = civil(value)
    if (day !== undefined) return day
    // Text without an offset names no instant: each machine would read it in its own zone.
    if (typeof value === "string" && !/T.*(Z|[+-]\d{2}:?\d{2})$/i.test(value)) throw TypeError("Expected " + value + " to state a date or an instant with its offset")
    // Date.parse normalizes some impossible dates into the following month.
    if (typeof value === "string") civil(value.slice(0, 10))
    const at = value instanceof Date ? value.getTime() : typeof value === "string" ? Date.parse(value) : value
    if (typeof at !== "number" || !Number.isFinite(at)) throw TypeError("Expected a date, an instant or milliseconds")
    if (timeZone === undefined) throw TypeError("An instant needs a timeZone to fall on a day")
    parts ??= new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", { timeZone, era: "short", year: "numeric", month: "2-digit", day: "2-digit" })
    const held = Object.fromEntries(parts.formatToParts(at).map(({ type, value }) => [type, value]))
    if (held.era !== "AD" || held.year.length > 4) throw RangeError("Expected a date from year 1 through 9999")
    return civil(held.year.padStart(4, "0") + "-" + held.month + "-" + held.day)
  }
}

/**
 * A mounted calendar of daily readings. Days with no reading are outlined and
 * listed in `missing`. Returns the mount's name, its framework kind and request.
 */
export function calendarView(options) {
  for (const key of Object.keys(options ?? {})) if (!known.includes(key)) throw TypeError("Unknown calendar option " + key)
  const { data, date, value, id, aggregate, timeZone, weekStart = 0, locale = "en" } = options ?? {}
  if (!Array.isArray(data)) throw TypeError("Expected data as a list")
  for (const [name, field] of [["date", date], ["value", value], ["id", id]]) {
    if (typeof field !== "string" && !(name === "id" && field === undefined)) throw TypeError("Expected the name of the " + name + " field")
  }
  if (aggregate !== undefined && !Object.hasOwn(reductions, aggregate)) throw TypeError("Expected aggregate as sum, mean or count")
  if (!Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) throw RangeError("Expected weekStart from 0, Sunday, to 6")
  const readDay = dayReader(timeZone), days = new Map(), sources = new Set()
  let first = Infinity, last = -Infinity
  data.forEach((row, index) => {
    const day = readDay(row[date]), n = row[value], source = id === undefined ? undefined : row[id]
    if (n !== null && n !== undefined && !Number.isFinite(n)) throw TypeError("Expected a finite " + value + " in row " + index)
    if (id !== undefined) {
      if (typeof source !== "string" || !source || sources.has(source)) throw TypeError("Expected a distinct string id in row " + index)
      sources.add(source)
    }
    // A row with no measurement still says the calendar reaches this day.
    first = Math.min(first, day)
    last = Math.max(last, day)
    if (n === null || n === undefined) return
    if (!days.has(day)) days.set(day, { values: [], members: [] })
    const held = days.get(day)
    if (held.values.length && aggregate === undefined) throw RangeError(iso(day) + " has several readings. Choose an aggregate")
    held.values.push(n)
    held.members.push(source ?? iso(day))
  })
  const from = options.from === undefined ? first : bound(options.from, "from")
  const to = options.to === undefined ? last : bound(options.to, "to")
  const bounded = Number.isFinite(from) && Number.isFinite(to), covers = bounded ? to - from + 1 : 0
  if (bounded && from > to || first < from || last > to) throw RangeError("Expected from and to to cover every reading")
  if (covers > MAX_DAYS) throw RangeError("Calendar day limit exceeded")

  const words = options => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options })
  const full = words({ weekday: "short", day: "numeric", month: "short", year: "numeric" })
  const month = words({ month: "short" }), weekday = words({ weekday: "short" })
  const rows = [], missing = []
  for (let day = from; day < from + covers; day++) {
    const held = days.get(day)
    if (!held) { missing.push(iso(day)); continue }
    const n = reductions[aggregate ?? "sum"](held.values)
    if (!Number.isFinite(n)) throw RangeError("The readings of " + iso(day) + " overflow")
    rows.push({ id: iso(day), label: full.format(day * DAY), day: iso(day), value: n, members: [...new Set(held.members)] })
  }
  const values = rows.map(row => row.value)
  const [low, high] = options.extent ?? (values.length ? [Math.min(...values), Math.max(...values)] : [0, 1])
  if (!Number.isFinite(low) || !Number.isFinite(high) || low > high || options.extent && low === high || values.some(n => n < low || n > high))
    throw RangeError("Expected an increasing extent that covers every day")
  // 1 January 1970 was a Thursday.
  const slot = day => ((day + 4 - weekStart) % 7 + 7) % 7
  const head = covers ? from - slot(from) : 0
  const weeks = covers ? Math.floor((to - head) / 7) + 1 : 1
  const dayOf = text => Date.parse(text + "T00:00:00Z") / DAY
  const left = 34, top = 18, foot = 30
  function grid({ width, height }) {
    const step = Math.min((width - left) / weeks, (height - top - foot) / 7)
    if (!(step > 0)) throw RangeError("The plot is too small for a calendar")
    const cell = step - Math.min(2, step / 4)
    return { step, cell, corner: day => [left + Math.floor((day - head) / 7) * step, top + slot(day) * step] }
  }
  // The lightest day still stands out from a day without a reading.
  const shade = fraction => 0.15 + 0.85 * fraction
  const square = ([x, y], size, look) => ({ shape: "rect", x, y, width: size, height: size, ...look })
  const absent = { fill: "none", stroke: "muted", strokeWidth: 0.75, dash: [1.5, 1.5] }
  return { mount: "mountPlot", kind: "plot", missing, request: {
    title: "Readings by day",
    ...(missing.length && { description: missing.length + " of " + covers + (missing.length === 1 ? " days has" : " days have") + " no reading." }),
    plot: { width: Math.max(300, left + weeks * 14), height: top + 7 * 14 + foot },
    data: rows, x: "day", y: "value", label: "label", members: "members",
    axes: { x: { label: "Day", draw: false }, y: { label: aggregate ? value + ", " + aggregate : value, draw: false } },
    layout({ rows: placed, plot }) {
      const { cell, corner } = grid(plot)
      return placed.map(({ id }) => {
        const [x, y] = corner(dayOf(id))
        return { id, x: x + cell / 2, y: y + cell / 2 }
      })
    },
    mark(row, { x, y, plot }) {
      const { cell } = grid(plot)
      const opacity = high === low ? 1 : shade(spanFraction(row.value, low, high))
      return square([x - cell / 2, y - cell / 2], cell, { fill: "series", opacity })
    },
    background({ plot }) {
      if (!covers) return []
      const { step, cell, corner } = grid(plot), drawn = missing.map(day => square(corner(dayOf(day)), cell, absent))
      const text = (words, x, y, anchor = "start") => ({ shape: "text", text: words, x, y, anchor, fontSize: 10, fill: "muted" })
      // Name every other weekday, so that names never touch.
      for (let row = 0; row < 7; row++) if (row % 2 || step >= 24) drawn.push(text(weekday.format((head + row) * DAY), left - 6, top + row * step + cell / 2 + 3.5, "end"))
      // A month is named over the first week that holds its first day.
      let clear = -Infinity
      for (let day = from; day <= to; day++) {
        if (day !== from && iso(day).slice(8) !== "01") continue
        const [x] = corner(day)
        if (x < clear) continue
        const start = iso(day).slice(5) === "01-01" || day === from ? " " + iso(day).slice(0, 4) : ""
        drawn.push(text(month.format(day * DAY) + start, x, top - 6))
        clear = x + (start ? 56 : 28)
      }
      // The key names both ends of the ramp and what an outline means.
      const size = Math.min(cell, 10), y = top + 7 * step + 12, line = y + size / 2 + 3.5
      const stops = high === low ? [1] : [0, 0.25, 0.5, 0.75, 1]
      const number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 4 })
      let x = left
      const say = words => { drawn.push(text(words, x, line)); x += words.length * 6 + 6 }
      if (values.length) {
        if (high !== low) say(number.format(low))
        for (const stop of stops) { drawn.push(square([x, y], size, { fill: "series", opacity: shade(stop) })); x += size + 2 }
        x += 4
        say(number.format(high))
        x += 10
      }
      if (missing.length) {
        drawn.push(square([x, y], size, absent))
        x += size + 6
        say("No reading")
      }
      return drawn
    }
  } }
}
