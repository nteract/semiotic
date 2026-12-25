import { abs, compare, decimal, gcd, minus, points, ratio, root, sign, wholeUnits } from "./exact.mjs"
import { fail, measure, record, sequence, validText } from "./interop-profile.mjs"
import { planInsightViews } from "./insights.mjs"

// Each detector states a fact about the supplied rows, together with the rule
// that separates it from its look-alikes. None of them estimates, smooths or
// tests significance.
const bars = (id, ...shows) => ({ id, component: "BarChart", cost: 1, shows, skills: ["bars"] })
const view = (id, component, cost, skill, ...shows) => ({ id, component, cost, shows, skills: [skill] })
// Drawn in one color, these charts would hide the fact they are chosen for.
const colored = (by, view) => ({ ...view, colorBy: by })

// Every pair of distributions is compared, and a remembered finding names every correlated group.
const MAX_DISTRIBUTIONS = 100
const MAX_CORRELATIONS = 12
const MAX_ITEMS = 1000
const MAX_SERIES = 12
// Every period is tried. A day of the year is the longest that a reader is likely to name.
const MAX_PERIOD = 366

const order = (a, b) => a < b ? -1 : a > b ? 1 : 0
const total = values => values.reduce((sum, n) => sum + n, 0n)
const isRatio = value => value !== null && typeof value === "object" && typeof value.n === "bigint"

function read(rows, fields, roles, optional = []) {
  record(fields, "/fields", ["id", ...Object.keys(roles)])
  for (const role of ["id", ...Object.keys(roles)]) {
    if (Object.hasOwn(fields, role)) validText(fields[role], "/fields/" + role)
    else if (!optional.includes(role)) fail("MISSING_FIELD", "/fields/" + role, "Provide the column for " + role)
  }
  const columns = Object.values(fields)
  if (new Set(columns).size !== columns.length) fail("INVALID_BINDING", "/fields", "Use distinct columns")
  const ids = new Set()
  return sequence(rows, "/rows").map((row, i) => {
    const path = "/rows/" + i
    record(row, path)
    const get = role => Object.hasOwn(row, fields[role]) ? row[fields[role]] : undefined
    const id = validText(get("id"), path + "/id", true)
    if (ids.has(id)) fail("DUPLICATE_ID", path, "Use distinct source IDs")
    ids.add(id)
    const result = { id }
    for (const [role, kind] of Object.entries(roles)) {
      if (!Object.hasOwn(fields, role)) continue
      const value = get(role), at = path + "/" + role
      if (kind === "text") result[role] = validText(value, at)
      else if (kind === "parent") result[role] = value === null ? null : validText(value, at, true)
      else if (kind === "node") result[role] = validText(value, at, true)
      else if (kind === "reading") result[role] = measure(value, at)
      else if (kind === "names") {
        if (!Array.isArray(value)) fail("INVALID_NAMES", at, "Expected a list of names, empty for none")
        result[role] = new Set(value.map((name, j) => validText(name, at + "/" + j)))
      }
      // A missing amount could belong to the leader. Refuse, rather than
      // crown whichever row happens to be complete.
      else if (!Number.isFinite(value) || value < 0 || kind === "positive" && value === 0)
        fail("INVALID_AMOUNT", at, kind === "positive" ? "Expected an amount above zero" : "Expected an amount of zero or more")
      else result[role] = value
    }
    return result
  })
}

/** Leave out rows without a complete reading, and say which ones. */
function complete(rows, roles) {
  const kept = [], omitted = []
  for (const row of rows) {
    if (roles.some(role => row[role] === null)) omitted.push(row.id)
    else kept.push(row)
  }
  return { rows: kept, omitted }
}

function enough(rows, count) {
  if (rows.length < count) fail("TOO_FEW_READINGS", "/rows", `Provide at least ${count} complete rows`)
}

/** Exact amounts for one or more columns that share a unit. */
function amounts(rows, ...roles) {
  const read = wholeUnits(roles.flatMap(role => rows.map(row => row[role])), "/rows")
  roles.forEach((role, i) => rows.forEach((row, j) => { row[role] = read.values[i * rows.length + j] }))
  return read.amount
}

function grouped(rows, role, limit) {
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row[role])) groups.set(row[role], [])
    groups.get(row[role]).push(row)
  }
  if (groups.size > limit) fail("TOO_MANY_GROUPS", "/fields/" + role, `Compare up to ${limit} groups at a time`)
  return [...groups].sort((a, b) => order(a[0], b[0]))
}

// A shared first place has no leader. Report nothing instead of letting the
// order of the rows choose.
function leader(items, amount) {
  let first, second
  for (const item of items) {
    if (!first || compare(amount(item), amount(first)) > 0) [first, second] = [item, first]
    else if (!second || compare(amount(item), amount(second)) > 0) second = item
  }
  if (!second || !compare(amount(first), amount(second))) return null
  const gap = minus(amount(first), amount(second)), top = amount(first)
  return { item: first, second, gap, margin: points(gap.n * top.d, gap.d * top.n) }
}

// Two levels need an empty space wider than either level. At most one place
// in a sequence can pass, because each space would have to exceed the other.
function levels(values) {
  const after = values.map(n => ({ low: n, high: n }))
  for (let i = values.length - 2; i >= 0; i--) {
    if (after[i + 1].low < after[i].low) after[i].low = after[i + 1].low
    if (after[i + 1].high > after[i].high) after[i].high = after[i + 1].high
  }
  let low = values[0], high = values[0]
  for (let i = 1; i < values.length; i++) {
    const b = after[i]
    const gap = b.low > high ? b.low - high : low - b.high
    if (i > 2 && values.length - i > 2 && gap > high - low && gap > b.high - b.low)
      return { at: i, gap, before: { low, high }, after: b }
    if (values[i] < low) low = values[i]
    if (values[i] > high) high = values[i]
  }
  return null
}

// The top or bottom of a turn has to last for two readings in a row, so a
// single stray reading never bends the line. Whatever the readings move
// against the turn, down before a top and up after it, is taken off its size.
// A stray dip beside a level stretch, or the ripples of a noisy series, then
// leave nothing. The caller asks that what remains is more than half the range.
function turn(values) {
  let best = null
  for (const direction of [1n, -1n]) {
    const v = values.map(n => n * direction), last = v.length - 1
    const later = [...v], down = [0n], up = Array(v.length).fill(0n)
    for (let i = last - 1; i >= 0; i--) {
      if (later[i + 1] < later[i]) later[i] = later[i + 1]
      up[i] = up[i + 1] + (v[i + 1] > v[i] ? v[i + 1] - v[i] : 0n)
    }
    for (let i = 1; i <= last; i++) down[i] = down[i - 1] + (v[i] < v[i - 1] ? v[i - 1] - v[i] : 0n)
    let earlier = v[0]
    for (let i = 1; i < last - 1; i++) {
      const level = v[i] < v[i + 1] ? v[i] : v[i + 1]
      const size = level - (earlier > later[i + 2] ? earlier : later[i + 2]), clear = size - down[i] - up[i + 1]
      if (clear > 0n && (!best || clear > best.clear)) best = { size, clear, at: i, shape: direction > 0n ? "peak" : "valley" }
      if (v[i] < earlier) earlier = v[i]
    }
  }
  return best
}

/**
 * Fold a sequence into one period. `gap` is the space between the part of the
 * cycle that is always highest and the part that is always lowest. `spread` is
 * the most that any one part varies from cycle to cycle. Both allow for the
 * same steady change each cycle, and are `scale` times their amounts.
 */
function fold(values, places, period) {
  const number = typeof values[0] === "bigint" ? BigInt : Number
  let drift = number(0), pairs = 0
  for (let i = 0, j = 0; i < values.length; i++) {
    while (j < values.length && places[j] < places[i] + period) j++
    if (places[j] !== places[i] + period) continue
    drift += values[j] - values[i]
    pairs++
  }
  if (!pairs) return null
  const scale = number(pairs * period)
  const parts = Array.from({ length: period }, () => null)
  for (let i = 0; i < values.length; i++) {
    const value = values[i] * scale - number(places[i]) * drift
    const at = places[i] % period, part = parts[at]
    if (!part) parts[at] = { at, first: i, count: 1, low: value, high: value }
    else {
      part.count++
      if (value < part.low) part.low = value
      if (value > part.high) part.high = value
    }
  }
  let peak = parts[0], trough = parts[0], spread = number(0)
  for (const part of parts) {
    if (!part || part.count < 3) return null
    if (part.low > peak.low) peak = part
    if (part.high < trough.high) trough = part
    if (part.high - part.low > spread) spread = part.high - part.low
  }
  return { gap: peak.low - trough.high, spread, scale, drift, pairs, peak, trough,
    cycles: Math.min(...parts.map(part => part.count)) }
}

/** The shortest period whose high and low parts stay farther apart than any part varies. */
function cycle(rows, lowest, range) {
  const start = rows[0].time
  const step = rows.reduce((unit, row) => gcd(unit, row.time - start), 0n)
  // Times that don't fall on an even beat have no position in a cycle.
  if ((rows.at(-1).time - start) / step >= BigInt(2 * rows.length)) return null
  const places = rows.map(row => Number((row.time - start) / step))
  const values = rows.map(row => row.value), rough = values.map(n => Number(n - lowest))
  for (let period = 2; period <= MAX_PERIOD && period * 3 <= rows.length; period++) {
    // Rounding is far smaller than this margin, so only a clear failure is skipped.
    const quick = fold(rough, places, period)
    if (!quick || quick.gap - quick.spread < -1e-6 * Number(range) * quick.scale) continue
    const found = fold(values, places, period)
    if (found.gap > found.spread) return { ...found, period, every: BigInt(period) * step,
      ids: rows.filter((_, i) => [found.peak.at, found.trough.at].includes(places[i] % period)).map(row => row.id) }
  }
  return null
}

function trend({ rows: input, fields }) {
  const { rows, omitted } = complete(read(input, fields, { time: "reading", value: "reading" }), ["time", "value"])
  enough(rows, 3)
  const when = amounts(rows, "time"), amount = amounts(rows, "value")
  rows.sort((a, b) => sign(a.time - b.time))
  const repeated = rows.findIndex((row, i) => i && row.time === rows[i - 1].time)
  if (repeated > 0) fail("REPEATED_TIME", "/fields/time", "Combine readings that share a time, or choose one series")
  const values = rows.map(row => row.value)
  const sorted = [...rows].sort((a, b) => sign(a.value - b.value))
  const range = sorted.at(-1).value - sorted[0].value
  const point = row => ({ time: when(row.time), value: amount(row.value) })
  const first = rows[0], last = rows.at(-1)
  const claims = []
  if (first.value !== last.value) claims.push({ id: "change", strength: points(last.value - first.value, range),
    facts: { from: point(first), to: point(last), change: amount(last.value - first.value) }, ids: [first.id, last.id] })
  const bend = turn(values)
  if (bend && bend.clear * 2n > range) {
    const pair = rows.slice(bend.at, bend.at + 2)
    claims.push({ id: "turn", strength: points(bend.size, range),
      facts: { shape: bend.shape, from: point(first), at: pair.map(point), to: point(last), size: amount(bend.size) },
      ids: [first.id, ...pair.map(row => row.id), last.id] })
  }
  const step = levels(values)
  if (step) {
    const level = ({ low, high }) => ({ low: amount(low), high: amount(high) })
    claims.push({ id: "step", strength: points(step.gap, range),
      facts: { before: level(step.before), after: level(step.after), at: when(rows[step.at].time), gap: amount(step.gap) },
      ids: [rows[step.at - 1].id, rows[step.at].id] })
  }
  if (rows.length > 3) for (const [stray, near, far] of [
    [sorted[0], sorted[1], sorted.at(-1)], [sorted.at(-1), sorted.at(-2), sorted[0]]]) {
    const gap = abs(stray.value - near.value)
    if (gap > abs(far.value - near.value)) claims.push({ id: "spike", strength: points(gap, range),
      facts: { at: point(stray), nearest: amount(near.value), gap: amount(gap), latest: stray === last }, ids: [stray.id] })
  }
  const beat = cycle(rows, sorted[0].value, range)
  if (beat) claims.push({ id: "repeats", strength: Math.min(100, points(beat.gap, range * beat.scale)),
    facts: { every: when(beat.every), cycles: beat.cycles, peak: when(rows[beat.peak.first].time), trough: when(rows[beat.trough.first].time),
      gap: amount(beat.gap, beat.scale), varies: amount(beat.spread, beat.scale), drift: amount(beat.drift, BigInt(beat.pairs)) },
    ids: beat.ids })
  return { claims, omitted }
}
trend.requires = { change: ["endpoints"], turn: ["sequence"], step: ["sequence"], spike: ["sequence"], repeats: ["sequence"] }
trend.views = [bars("endpoint-bars", "endpoints"), view("line", "LineChart", 1, "lines", "endpoints", "sequence")]

/** 1 if every reading in the later half is above the whole earlier half, -1 if below, or 0. */
function heading(values) {
  const half = values.length >> 1
  let [low, high] = [values[0], values[0]], [laterLow, laterHigh] = [values.at(-1), values.at(-1)]
  for (let i = 0; i < half; i++) {
    const early = values[i], late = values[values.length - 1 - i]
    if (early < low) low = early
    if (early > high) high = early
    if (late < laterLow) laterLow = late
    if (late > laterHigh) laterHigh = late
  }
  return laterLow > high ? 1 : laterHigh < low ? -1 : 0
}

/** One change of order that lasts. Readings that are level can only sit between the two sides. */
function swap(a, b) {
  const first = sign(a[0] - b[0])
  if (!first) return null
  let until = 0
  while (until < a.length && sign(a[until] - b[until]) === first) until++
  let from = until
  while (from < a.length && a[from] === b[from]) from++
  if (until < 3 || a.length - from < 3) return null
  for (let i = from; i < a.length; i++) if (sign(a[i] - b[i]) !== -first) return null
  return { first, from }
}

function series({ rows: input, fields }) {
  const { rows, omitted } = complete(read(input, fields, { series: "text", time: "reading", value: "reading" }), ["time", "value"])
  enough(rows, 2)
  const when = amounts(rows, "time"), amount = amounts(rows, "value")
  const names = grouped(rows, "series", MAX_SERIES).map(([name]) => name)
  if (names.length < 2) fail("TOO_FEW_SERIES", "/fields/series", "Provide at least two series, or ask about a trend")
  const at = new Map()
  for (const row of rows) {
    if (!at.has(row.time)) at.set(row.time, new Map())
    if (at.get(row.time).has(row.series)) fail("REPEATED_TIME", "/fields/time", "Combine readings that share a series and a time")
    at.get(row.time).set(row.series, row)
  }
  // A series that skips a time could have led there. Compare the times they all share.
  const shared = [...at].filter(([, found]) => found.size === names.length).sort((a, b) => sign(a[0] - b[0]))
  for (const row of rows) if (at.get(row.time).size < names.length) omitted.push(row.id)
  // Each finding here compares an earlier stretch with a later one of three readings or more.
  if (shared.length < 6) fail("TOO_FEW_READINGS", "/rows", "Provide at least 6 times at which every series has a reading")
  const lines = names.map(name => {
    const readings = shared.map(([, found]) => found.get(name)), values = readings.map(row => row.value)
    return { name, readings, values, change: values.at(-1) - values[0] }
  })
  let low = lines[0].values[0], high = low
  for (const { values } of lines) for (const n of values) {
    if (n < low) low = n
    if (n > high) high = n
  }
  const range = high - low, claims = []
  const ends = line => [line.readings[0].id, line.readings.at(-1).id]

  // Among pairs that trade places by the same amount, the first by name is the one shown.
  let crossed = null
  for (const [i, a] of lines.entries()) for (const b of lines.slice(i + 1)) {
    const found = swap(a.values, b.values)
    if (!found) continue
    const [was, is] = found.first > 0 ? [a, b] : [b, a]
    const [before, after] = [was.values[0] - is.values[0], is.values.at(-1) - was.values.at(-1)]
    const size = before < after ? before : after
    if (!crossed || size > crossed.size) crossed = { size, was, is, before, after, from: found.from }
  }
  if (crossed) claims.push({ id: "trade-places", strength: points(crossed.size, range),
    facts: { was: crossed.was.name, is: crossed.is.name, from: when(shared[crossed.from][0]),
      before: amount(crossed.before), after: amount(crossed.after) }, ids: [...ends(crossed.was), ...ends(crossed.is)] })

  const gaps = shared.map(([time], i) => {
    const values = lines.map(line => line.values[i])
    const [low, high] = [values.reduce((a, b) => b < a ? b : a), values.reduce((a, b) => b > a ? b : a)]
    return { time, low, high, size: high - low, ids: lines.map(line => line.readings[i]).filter(({ value }) => value === low || value === high).map(row => row.id) }
  })
  const [start, end] = [gaps[0], gaps.at(-1)], course = heading(gaps.map(gap => gap.size))
  const [narrow, wide] = course > 0 ? [start, end] : [end, start]
  if (course && wide.size >= 2n * narrow.size) {
    const show = gap => ({ time: when(gap.time), low: amount(gap.low), high: amount(gap.high), gap: amount(gap.size) })
    claims.push({ id: "gap-changes", strength: points(wide.size - narrow.size, range),
      facts: { shape: course > 0 ? "widens" : "narrows", from: show(start), to: show(end) }, ids: [...start.ids, ...end.ids] })
  }

  const headings = lines.map(line => heading(line.values))
  for (const way of [1, -1]) {
    const odd = lines.filter((_, i) => headings[i] === way), others = lines.filter((_, i) => headings[i] === -way)
    if (odd.length !== 1 || others.length < 2 || others.length + 1 < lines.length) continue
    const smallest = lines.map(line => abs(line.change)).reduce((a, b) => b < a ? b : a)
    const show = line => ({ series: line.name, change: amount(line.change) })
    claims.push({ id: "against-the-rest", strength: points(smallest, range),
      facts: { ...show(odd[0]), others: others.map(show) }, ids: lines.flatMap(ends) })
  }

  const steps = lines.map(line => levels(line.values))
  if (steps.every(step => step && step.at === steps[0].at)) {
    const { at } = steps[0]
    claims.push({ id: "step-together",
      strength: Math.min(...lines.map(({ values }, i) => {
        const sorted = [...values].sort((a, b) => sign(a - b))
        return points(steps[i].gap, sorted.at(-1) - sorted[0])
      })),
      facts: { at: when(shared[at][0]), steps: lines.map((line, i) =>
        ({ series: line.name, direction: steps[i].after.low > steps[i].before.high ? "up" : "down", gap: amount(steps[i].gap) })) },
      ids: lines.flatMap(line => [line.readings[at - 1].id, line.readings[at].id]) })
  }
  return { claims, omitted }
}
series.requires = { "trade-places": ["sequences"], "gap-changes": ["gaps"], "against-the-rest": ["sequences"], "step-together": ["sequences"] }
series.views = [view("gap-line", "LineChart", 1, "lines", "gaps"),
  colored("series", view("series-lines", "LineChart", 2, "lines", "sequences", "gaps"))]

function distribution({ rows: input, fields }) {
  const { rows, omitted } = complete(read(input, fields, { group: "text", value: "reading" }), ["value"])
  enough(rows, 3)
  const amount = amounts(rows, "value")
  rows.sort((a, b) => sign(a.value - b.value))
  const range = rows.at(-1).value - rows[0].value
  const groups = grouped(rows, "group", MAX_DISTRIBUTIONS).map(([name, members]) => {
    const n = members.length, values = members.map(row => row.value)
    return { name, members, values, ids: members.map(row => row.id),
      median: ratio(values[(n - 1) >> 1] + values[n >> 1], 2n), mean: ratio(total(values), BigInt(n)) }
  })
  const show = ({ n, d }) => amount(n, d)
  const share = gap => points(gap.n, gap.d * range)
  const summary = g => ({ group: g.name, count: g.values.length, median: show(g.median), mean: show(g.mean) })
  const claims = []
  const byMedian = [...groups].sort((a, b) => compare(a.median, b.median))
  // The finding is that the medians differ. Where groups share an end, the first by name stands for it.
  const low = byMedian[0], high = byMedian.find(group => !compare(group.median, byMedian.at(-1).median))
  if (compare(low.median, high.median)) claims.push({ id: "typical", strength: share(minus(high.median, low.median)),
    facts: { lowest: summary(low), highest: summary(high) }, ids: [...low.ids, ...high.ids] })
  let reversed = null, split = null
  for (const [i, a] of groups.entries()) for (const b of groups.slice(i + 1)) {
    const middle = minus(a.median, b.median), average = minus(a.mean, b.mean)
    if (sign(middle.n) * sign(average.n) !== -1) continue
    const strength = Math.min(share(middle), share(average))
    if (!reversed || strength > reversed.strength) reversed = { strength, pair: [a, b] }
  }
  if (reversed) claims.push({ id: "average-misleads", strength: reversed.strength,
    facts: { groups: reversed.pair.map(summary) }, ids: reversed.pair.flatMap(g => g.ids) })
  for (const g of groups) {
    const found = levels(g.values)
    if (!found) continue
    const strength = points(found.gap, g.values.at(-1) - g.values[0])
    if (!split || strength > split.strength) split = { ...found, strength, group: g }
  }
  if (split) {
    const { group: g, at, gap, before, after } = split
    claims.push({ id: "clusters", strength: split.strength,
      facts: { group: g.name, counts: [at, g.values.length - at], below: amount(before.high), above: amount(after.low),
        gap: amount(gap), mean: show(g.mean) }, ids: g.ids })
  }
  return { claims, omitted }
}
distribution.requires = { typical: ["medians"], "average-misleads": ["means", "medians"], clusters: ["shape"] }
// A box can straddle an empty middle, so it never counts as showing the shape.
distribution.views = [bars("mean-bars", "means"), view("median-dots", "DotPlot", 1, "dots", "medians"),
  view("box-plot", "BoxPlot", 1, "boxes", "medians"), view("swarm", "SwarmPlot", 1, "dots", "shape")]

function comparison({ rows: input, fields }) {
  const rows = read(input, fields, { item: "text", before: "amount", after: "amount" })
  enough(rows, 2)
  const amount = amounts(rows, "before", "after")
  const items = grouped(rows, "item", MAX_ITEMS).map(([name, members]) => {
    const before = total(members.map(row => row.before)), after = total(members.map(row => row.after))
    return { name, before, after, change: after - before, ids: members.map(row => row.id) }
  })
  const by = role => leader(items, item => ratio(item[role]))
  const show = ({ name, before, after }) => ({ item: name, before: amount(before), after: amount(after) })
  const claims = []
  const then = by("before"), now = by("after")
  if (now) claims.push({ id: "largest", strength: now.margin,
    facts: { leader: show(now.item), next: show(now.second) }, ids: [...now.item.ids, ...now.second.ids] })
  if (then && now && then.item !== now.item) claims.push({ id: "overtake", strength: Math.min(then.margin, now.margin),
    facts: { was: show(then.item), is: show(now.item) }, ids: [...then.item.ids, ...now.item.ids] })
  const growing = items.filter(item => item.change > 0n)
  // Growth from nothing has no percentage, and leaving it out could crown
  // the wrong item. Neither ranking is offered in that case.
  if (growing.every(item => item.before)) {
    const most = leader(growing, item => ratio(item.change))
    const fastest = leader(growing, item => ratio(item.change, item.before))
    if (most && fastest && most.item !== fastest.item) {
      const grew = item => ({ ...show(item), change: amount(item.change), growth: ratio(item.change, item.before) })
      claims.push({ id: "growth-misleads", strength: Math.min(most.margin, fastest.margin),
        facts: { most: grew(most.item), fastest: grew(fastest.item) }, ids: [...most.item.ids, ...fastest.item.ids] })
    }
  }
  const before = total(items.map(item => item.before)), after = total(items.map(item => item.after))
  const against = items.filter(item => sign(item.change) === -sign(after - before))
  if (before && after !== before && against.length * 2 > items.length) claims.push({ id: "total-misleads",
    strength: Math.min(100, points(after - before, before), points(BigInt(against.length * 2 - items.length), BigInt(items.length))),
    facts: { before: amount(before), after: amount(after), items: items.length, against: against.length },
    ids: against.flatMap(item => item.ids) })
  return { claims, omitted: [] }
}
comparison.requires = { largest: ["after"], overtake: ["before", "after"],
  "growth-misleads": ["changes", "growth"], "total-misleads": ["totals", "changes"] }
comparison.views = [bars("after-bars", "after"), view("paired-bars", "GroupedBarChart", 1, "bars", "before", "after"),
  bars("change-bars", "changes"), bars("growth-bars", "growth"), bars("total-bars", "totals")]

function hierarchy({ rows: input, fields }) {
  const nodes = read(input, fields, { parent: "parent", value: "reading" })
  enough(nodes, 2)
  const byId = new Map(nodes.map(node => [node.id, node]))
  const inner = new Set()
  for (const node of nodes) if (node.parent !== null) {
    if (!byId.has(node.parent)) fail("MISSING_PARENT", "/rows", "Every parent needs its own row")
    inner.add(node.parent)
  }
  const roots = nodes.filter(node => node.parent === null)
  // Under a single root, every branch would be the whole tree.
  const top = roots.length === 1 ? roots[0].id : null
  const branchOf = new Map()
  for (const node of nodes) {
    const trail = []
    let at = node
    while (at.parent !== top && at.parent !== null && !branchOf.has(at.id)) {
      trail.push(at)
      if (trail.length > nodes.length) fail("CYCLE", "/rows", "A node cannot contain itself")
      at = byId.get(at.parent)
    }
    const branch = branchOf.get(at.id) ?? at.id
    for (const seen of [at, ...trail]) branchOf.set(seen.id, branch)
  }
  if (!roots.length) fail("CYCLE", "/rows", "A node cannot contain itself")
  const leaves = nodes.filter(node => !inner.has(node.id))
  for (const node of nodes) {
    if (inner.has(node.id) ? node.value !== null : node.value === null || node.value < 0)
      fail("INVALID_AMOUNT", "/rows", "Give each leaf an amount of zero or more, and leave its ancestors null")
  }
  const amount = amounts(leaves, "value")
  const whole = total(leaves.map(leaf => leaf.value))
  const branches = grouped(leaves.map(leaf => ({ ...leaf, branch: branchOf.get(leaf.id) })), "branch", MAX_ITEMS)
    .map(([name, members]) => ({ name, leaves: members, value: total(members.map(leaf => leaf.value)) }))
  const sized = item => ratio(item.value)
  const share = item => ({ value: amount(item.value), share: ratio(item.value, whole) })
  const claims = []
  const branch = leader(branches, sized)
  if (branch) {
    const ofWhole = found => points(found.item.value - found.second.value, whole)
    const { item } = branch
    claims.push({ id: "largest-branch", strength: ofWhole(branch),
      facts: { branch: item.name, ...share(item), next: branch.second.name }, ids: item.leaves.map(leaf => leaf.id) })
    const leaf = leader(leaves, sized)
    const home = leaf && branchOf.get(leaf.item.id)
    if (leaf && home !== item.name) claims.push({ id: "largest-leaf-elsewhere",
      strength: Math.min(ofWhole(branch), ofWhole(leaf)),
      facts: { branch: item.name, ...share(item), leaf: { id: leaf.item.id, branch: home, ...share(leaf.item) } },
      ids: [leaf.item.id, ...item.leaves.map(leaf => leaf.id)] })
    const inside = leader(item.leaves, sized)
    if (inside && item.leaves.length > 2 && inside.item.value * 2n > item.value) claims.push({ id: "one-leaf-carries",
      strength: points(inside.item.value * 2n - item.value, item.value),
      facts: { branch: item.name, leaf: inside.item.id, leaves: item.leaves.length, share: ratio(inside.item.value, item.value) },
      ids: item.leaves.map(leaf => leaf.id) })
  }
  return { claims, omitted: [] }
}
hierarchy.requires = { "largest-branch": ["branches"], "largest-leaf-elsewhere": ["branches", "leaves", "membership"],
  "one-leaf-carries": ["leaves", "membership"] }
hierarchy.views = [bars("branch-bars", "branches"), bars("leaf-bars", "leaves"),
  view("tree", "TreeDiagram", 1, "trees", "membership"),
  colored("branch", view("treemap", "Treemap", 2, "treemaps", "branches", "leaves", "membership"))]

/** Pairs that lose their only route when each node is removed. One linear pass. */
function separations(names, neighbors) {
  const seen = new Map(), low = new Map(), size = new Map(), apart = new Map()
  const result = new Map()
  for (const start of names) {
    if (seen.has(start)) continue
    const stack = [[start, null, neighbors.get(start).values()]], part = []
    const enter = node => { seen.set(node, seen.size); low.set(node, seen.get(node)); size.set(node, 1); apart.set(node, []); part.push(node) }
    enter(start)
    while (stack.length) {
      const [node, parent, rest] = stack.at(-1)
      const { value: next, done } = rest.next()
      if (!done) {
        if (next === parent) continue
        if (seen.has(next)) low.set(node, Math.min(low.get(node), seen.get(next)))
        else {
          enter(next)
          stack.push([next, node, neighbors.get(next).values()])
        }
        continue
      }
      stack.pop()
      if (parent === null) continue
      size.set(parent, size.get(parent) + size.get(node))
      low.set(parent, Math.min(low.get(parent), low.get(node)))
      if (low.get(node) >= seen.get(parent)) apart.get(parent).push(size.get(node))
    }
    const others = part.length - 1
    for (const node of part) {
      const pieces = [...apart.get(node)]
      const left = others - pieces.reduce((sum, n) => sum + n, 0)
      if (left) pieces.push(left)
      const pairs = n => n * (n - 1) / 2
      result.set(node, { pieces: pieces.sort((a, b) => b - a), pairs: pairs(others),
        lost: pairs(others) - pieces.reduce((sum, n) => sum + pairs(n), 0) })
    }
  }
  return result
}

function network({ rows: input, fields }) {
  const links = read(input, fields, { source: "node", target: "node", value: "amount" }, ["value"])
  enough(links, 2)
  for (const link of links) link.value ??= 1
  const amount = amounts(links, "value")
  const nodes = new Map(), neighbors = new Map()
  for (const { id, source, target, value } of links) for (const [name, other] of
    source === target ? [[source, null]] : [[source, target], [target, source]]) {
    if (!nodes.has(name)) {
      nodes.set(name, { name, volume: 0n, ids: [] })
      neighbors.set(name, new Set())
    }
    const node = nodes.get(name)
    node.volume += value
    node.ids.push(id)
    if (other !== null) neighbors.get(name).add(other)
  }
  const all = [...nodes.values()].sort((a, b) => order(a.name, b.name))
  const partners = node => BigInt(neighbors.get(node.name).size)
  const show = node => ({ node: node.name, volume: amount(node.volume), partners: ratio(partners(node)) })
  const claims = []
  const busiest = leader(all, node => ratio(node.volume)), widest = leader(all, node => ratio(partners(node)))
  if (busiest) claims.push({ id: "busiest", strength: busiest.margin,
    facts: { busiest: show(busiest.item), next: show(busiest.second) }, ids: busiest.item.ids })
  if (busiest && widest && busiest.item !== widest.item) claims.push({ id: "busiest-not-best-connected",
    strength: Math.min(busiest.margin, widest.margin),
    facts: { busiest: show(busiest.item), bestConnected: show(widest.item) },
    ids: [...new Set([...busiest.item.ids, ...widest.item.ids])] })
  const cuts = separations(all.map(node => node.name), neighbors)
  // Both ends of a bridge can separate as many pairs. The first by name is shown, whatever order the links came in.
  let connector = null
  for (const node of all) {
    const cut = cuts.get(node.name)
    if (cut.lost && (!connector || cut.lost > connector.lost)) connector = { ...cut, node }
  }
  // Rank by pairs, not by share. A chain of three always loses every pair.
  if (connector) claims.push({ id: "only-connector", strength: points(BigInt(connector.lost), BigInt(connector.pairs)),
    facts: { node: connector.node.name, pairsLost: connector.lost, pairs: connector.pairs, largestPart: connector.pieces[0],
      parts: connector.pieces.length }, ids: connector.node.ids })
  return { claims, omitted: [] }
}
network.requires = { busiest: ["volumes"], "busiest-not-best-connected": ["volumes", "partners"], "only-connector": ["links"] }
// A chord's arcs measure what leaves each node, which is not its volume here.
network.views = [bars("volume-bars", "volumes"), bars("partner-bars", "partners"),
  view("node-link", "ForceDirectedGraph", 1, "networks", "links")]

function map({ rows: input, fields }) {
  const rows = read(input, fields, { region: "text", count: "amount", base: "positive", area: "positive", neighbors: "names" }, ["area", "neighbors"])
  enough(rows, 2)
  if (new Set(rows.map(row => row.region)).size !== rows.length)
    fail("REPEATED_REGION", "/fields/region", "Add up each region before comparing")
  const count = amounts(rows, "count"), base = amounts(rows, "base")
  const hasArea = Object.hasOwn(fields, "area")
  if (hasArea) amounts(rows, "area")
  // Undo each column's unit, so a rate is events per one unit of its base.
  const rate = row => {
    const a = count(row.count), b = base(row.base)
    return ratio(a.n * b.d, a.d * b.n)
  }
  const show = row => ({ region: row.region, count: count(row.count), base: base(row.base), rate: rate(row) })
  const claims = []
  // In name order, so that the rows' order never chooses which of two equal runners-up is shown.
  const named = [...rows].sort((a, b) => order(a.region, b.region))
  const most = leader(named, row => ratio(row.count)), highest = leader(named, rate)
  if (most) claims.push({ id: "most", strength: most.margin,
    facts: { most: show(most.item), next: show(most.second) }, ids: [most.item.id, most.second.id] })
  if (highest) claims.push({ id: "highest-rate", strength: highest.margin,
    facts: { highest: show(highest.item), next: show(highest.second) }, ids: [highest.item.id, highest.second.id] })
  if (most && highest && most.item !== highest.item) claims.push({ id: "count-misleads",
    strength: Math.min(most.margin, highest.margin),
    facts: { most: show(most.item), highest: show(highest.item) }, ids: [most.item.id, highest.item.id] })
  if (hasArea) {
    const sums = Object.fromEntries(["count", "base", "area"].map(role => [role, total(rows.map(row => row[role]))]))
    const sides = { above: [], below: [] }
    for (const row of rows) {
      const side = sign(row.count * sums.base - sums.count * row.base)
      if (side) sides[side > 0 ? "above" : "below"].push(row)
    }
    const part = (members, role) => total(members.map(row => row[role]))
    // Most of the ink on one side of the overall rate, most of the base on
    // the other. Regions exactly at the overall rate count for neither.
    for (const [side, other] of [["above", "below"], ["below", "above"]]) {
      const area = part(sides[side], "area"), people = part(sides[other], "base")
      if (area * 2n <= sums.area || people * 2n <= sums.base) continue
      claims.push({ id: "area-misleads",
        strength: Math.min(points(area * 2n - sums.area, sums.area), points(people * 2n - sums.base, sums.base)),
        facts: { mostArea: side, areaShare: ratio(area, sums.area), mostBase: other, baseShare: ratio(people, sums.base) },
        ids: rows.map(row => row.id) })
    }
  }
  if (Object.hasOwn(fields, "neighbors")) claims.push(...bordering(rows, rate, show))
  return { claims, omitted: [] }
}

/** Findings that depend on which regions touch. A ranking can't show them. */
function bordering(rows, rate, show) {
  const byName = new Map(rows.map(row => [row.region, row]))
  for (const { region, neighbors } of rows) for (const name of neighbors) {
    if (name === region) fail("SELF_BORDER", "/fields/neighbors", "A region can't border itself")
    if (!byName.has(name)) fail("MISSING_REGION", "/fields/neighbors", "Every neighbor needs its own row")
    // A border listed once is a border forgotten once, and could join or split a block.
    if (!byName.get(name).neighbors.has(region)) fail("ONE_WAY_BORDER", "/fields/neighbors", "List each border on both of its regions")
  }
  const rates = new Map(rows.map(row => [row, rate(row)])), claims = []
  const ranked = [...rows].sort((a, b) => compare(rates.get(a), rates.get(b)) || order(a.region, b.region))
  const range = minus(rates.get(ranked.at(-1)), rates.get(ranked[0]))
  if (!range.n) return claims
  const share = part => points(abs(part.n) * range.d, part.d * range.n)
  const touching = row => [...row.neighbors].map(name => byName.get(name))
  const apart = (a, b) => { const gap = minus(rates.get(a), rates.get(b)); return ratio(abs(gap.n), gap.d) }

  const breaks = ranked.slice(1).map((row, i) => ({ at: i + 1, gap: apart(row, ranked[i]) }))
  const widest = breaks.length > 1 && leader(breaks, item => item.gap)
  if (widest) {
    const { at, gap } = widest.item, below = ranked.slice(0, at), above = ranked.slice(at)
    const joined = members => {
      const left = new Set(members), queue = [members[0]]
      left.delete(members[0])
      for (const row of queue) for (const next of touching(row)) if (left.delete(next)) queue.push(next)
      return !left.size
    }
    const level = members => ({ low: rates.get(members[0]), high: rates.get(members.at(-1)) })
    for (const [side, members, rest] of [["high", above, below], ["low", below, above]]) {
      if (members.length < 3 || members.length > rest.length || !joined(members)) continue
      claims.push({ id: "one-block", strength: share(gap),
        // Naming the block keeps a block that moved from passing for the one already seen.
        facts: { side, regions: members.length, names: members.map(row => row.region).sort(order), others: rest.length,
          inside: level(members), outside: level(rest), gap },
        ids: members.map(row => row.id) })
      break
    }
  }

  const borders = rows.flatMap(row => touching(row).filter(other => order(row.region, other.region) < 0)
    .map(other => ({ pair: [row, other], gap: apart(row, other) }))).sort((a, b) => compare(b.gap, a.gap))
  // On a patchwork every region is unlike its neighbors. Each border of this
  // one has to be sharper than all the others, so at most one region passes.
  for (const row of borders[0]?.pair ?? []) {
    const around = touching(row), nearest = borders[around.length - 1], next = borders[around.length]
    if (around.length < 3 || !next || !borders.slice(0, around.length).every(({ pair }) => pair.includes(row)) ||
      !compare(nearest.gap, next.gap)) continue
    const own = rates.get(row), way = compare(own, rates.get(around[0]))
    // The ranking already shows the highest and the lowest.
    if (!compare(own, rates.get(ranked[0])) || !compare(own, rates.get(ranked.at(-1))) ||
      around.some(other => compare(own, rates.get(other)) !== way)) continue
    claims.push({ id: "unlike-neighbors", strength: share(nearest.gap),
      facts: { region: show(row), direction: way > 0 ? "above" : "below", neighbors: around.length, gap: nearest.gap, elsewhere: next.gap },
      ids: [row.id, ...around.map(other => other.id)] })
  }
  const sharpest = borders.length > 1 && leader(borders, item => item.gap)
  if (sharpest) {
    const { pair, gap } = sharpest.item
    const [higher, lower] = compare(rates.get(pair[0]), rates.get(pair[1])) > 0 ? pair : [pair[1], pair[0]]
    claims.push({ id: "sharpest-border", strength: share(gap), facts: { higher: show(higher), lower: show(lower), gap }, ids: [higher.id, lower.id] })
  }
  return claims
}
map.requires = { most: ["counts"], "highest-rate": ["rates"], "count-misleads": ["counts", "rates"],
  "area-misleads": ["rates", "areas", "bases"], "one-block": ["rates", "borders"], "unlike-neighbors": ["rates", "borders"],
  "sharpest-border": ["rates", "borders"] }
map.views = [bars("count-bars", "counts"), bars("rate-bars", "rates"), bars("base-bars", "bases"),
  view("symbol-map", "ProportionalSymbolMap", 1, "maps", "counts"),
  view("choropleth", "ChoroplethMap", 1, "maps", "rates", "areas", "borders")]

// Integer sums decide the direction of a correlation, so rounding can't.
const moments = rows => {
  const sums = { n: 0n, x: 0n, y: 0n, xx: 0n, yy: 0n, xy: 0n }
  for (const { x, y } of rows) {
    sums.n++; sums.x += x; sums.y += y
    sums.xx += x * x; sums.yy += y * y; sums.xy += x * y
  }
  return sums
}
function correlation({ n, x, y, xx, yy, xy }) {
  const together = n * xy - x * y, spread = (n * xx - x * x) * (n * yy - y * y)
  const direction = spread ? sign(together) : 0
  const square = { n: together * together, d: spread }
  return { direction, square, points: direction ? Number(root(10_000n * square.n / spread)) : 0 }
}
const direction = r => r.direction > 0 ? "positive" : "negative"

function relationship({ rows: input, fields }) {
  const { rows, omitted } = complete(read(input, fields, { x: "reading", y: "reading", group: "text" }, ["group"]), ["x", "y"])
  enough(rows, 3)
  amounts(rows, "x")
  amounts(rows, "y")
  const sums = moments(rows), overall = correlation(sums)
  const show = (r, count) => ({ direction: direction(r), count: Number(count), rSquared: ratio(r.square.n, r.square.d) })
  const claims = []
  if (!overall.direction) return { claims, omitted }
  claims.push({ id: "association", strength: overall.points, facts: show(overall, sums.n), ids: rows.map(row => row.id) })
  if (Object.hasOwn(fields, "group")) {
    const groups = grouped(rows, "group", MAX_CORRELATIONS).map(([name, members]) =>
      ({ name, count: members.length, r: correlation(moments(members)) }))
    // Any two points make a perfect line. Ask for three before believing one.
    if (groups.length > 1 && groups.every(g => g.count > 2 && g.r.direction === -overall.direction))
      claims.push({ id: "groups-reverse", strength: Math.min(overall.points, ...groups.map(g => g.r.points)),
        facts: { overall: show(overall, sums.n), groups: groups.map(g => ({ group: g.name, ...show(g.r, g.count) })) },
        ids: rows.map(row => row.id) })
  }
  let pivotal = null
  if (rows.length > 3) for (const row of rows) {
    const { id, x, y } = row
    const rest = correlation({ n: sums.n - 1n, x: sums.x - x, y: sums.y - y,
      xx: sums.xx - x * x, yy: sums.yy - y * y, xy: sums.xy - x * y })
    if (rest.direction !== -overall.direction) continue
    const strength = Math.min(overall.points, rest.points)
    if (!pivotal || strength > pivotal.strength || strength === pivotal.strength && id < pivotal.id) pivotal = { id, rest, strength }
  }
  if (pivotal) claims.push({ id: "one-record-decides", strength: pivotal.strength,
    facts: { record: pivotal.id, overall: show(overall, sums.n), without: show(pivotal.rest, sums.n - 1n) }, ids: [pivotal.id] })
  return { claims, omitted }
}
relationship.requires = { association: ["pairs"], "groups-reverse": ["pairs", "groups"], "one-record-decides": ["pairs"] }
// A plot's legend names the groups. The live scatterplot's legend can't.
relationship.views = [view("scatter", "Scatterplot", 1, "scatterplots", "pairs"),
  colored("group", view("colored-scatter", "Plot", 2, "scatterplots", "pairs", "groups"))]

const detectors = { trend, series, distribution, comparison, hierarchy, network, map, relationship }

// The key keeps the exact ratio. The public facts carry the nearest number.
const convert = (value, number) => isRatio(value) ? number(value)
  : Array.isArray(value) ? value.map(item => convert(item, number))
  : value !== null && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, convert(item, number)])) : value

export function patternSuggestions(options) {
  record(options, "", ["rows", "fields", "insight"])
  const { kind, source, visits } = record(options.insight, "/insight", ["kind", "source", "visits"])
  if (typeof kind !== "string" || !Object.hasOwn(detectors, kind))
    fail("UNKNOWN_INSIGHT", "/insight/kind", "Choose " + Object.keys(detectors).join(", "))
  validText(source, "/insight/source")
  const detect = detectors[kind]
  const { claims: found, omitted } = detect(options)
  const held = new Map(found.map(({ id, strength, facts, ids }) => [id, {
    id, strength, requires: detect.requires[id], facts: convert(facts, decimal), ids,
    key: JSON.stringify([source, kind, id, convert(facts, ({ n, d }) => d === 1n ? `${n}` : `${n}/${d}`)])
  }]))
  // Questions that don't hold stay valid interests. They earn nothing, are
  // never suggested and never justify teaching a chart.
  const asked = Object.entries(detect.requires).map(([id, requires]) =>
    held.get(id) ?? { id, requires, strength: 0, key: JSON.stringify([source, kind, id, null]) })
  const useful = new Set([...held.values()].flatMap(claim => claim.requires))
  const views = detect.views.filter(v => !held.size || v.shows.some(atom => useful.has(atom)))
  const history = planInsightViews({ claims: asked.map(({ id, key, strength, requires }) => ({ id, key, strength, requires })), views, visits })
  for (const visit of history) visit.suggestions = visit.suggestions.filter(s => held.has(s.id))
  return { diagnostics: [], kind, claims: asked.filter(claim => held.has(claim.id)), omitted,
    views: (held.size ? views : []).map(v => ({ ...v, shows: [...v.shows], skills: [...v.skills] })),
    history, suggestions: history.at(-1).suggestions }
}
