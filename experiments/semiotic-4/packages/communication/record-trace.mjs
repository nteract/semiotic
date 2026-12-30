import { barSum } from "./bar-sum.mjs"

// A chart can say which of its rows a mark stands for. When each of those rows
// is itself a total, only the ledger knows the records behind it. A trace is
// that knowledge as plain JSON, in the shape prepareV3Bars already returns.

const identified = id => typeof id === "string" ? id.length > 0 : Number.isSafeInteger(id)
function identity(id, what) {
  if (!identified(id)) throw new TypeError("Expected a nonempty string or an integer for " + what)
  return id
}
const finite = (value, what) => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError("Expected a finite number for " + what)
  return value
}
function field(given, name) {
  if (typeof given === "function") return given
  if (typeof given !== "string" || !given) throw new TypeError("Name a field or supply a function for " + name)
  return (row, index) => {
    if (!Object.hasOwn(row, given)) throw new TypeError("Missing " + given + " in row " + index)
    return row[given]
  }
}
function known(given, names, what) {
  for (const name of Object.keys(given ?? {})) if (!names.has(name)) throw new TypeError("Unknown " + what + " option " + name)
}
function measure(unit, revision) {
  if (typeof unit !== "string" || !unit.trim()) throw new TypeError("Name the unit of the total")
  if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError("Expected a nonnegative integer revision")
}
/** Visit each record once, by a distinct ID. */
function visit(data, id, each) {
  if (!Array.isArray(data)) throw new TypeError("Expected an array of records")
  const readId = field(id, "id"), seen = new Set()
  for (const [index, row] of data.entries()) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected an object in row " + index)
    const sourceId = identity(readId(row, index), "id in row " + index)
    if (seen.has(sourceId)) throw new TypeError("Duplicate record " + sourceId)
    seen.add(sourceId)
    each(row, index, sourceId)
  }
}
const amount = (raw, index) => raw == null ? null : finite(raw, "value in row " + index)

/** One total, and for a median or an extreme the records that decide it. */
function reduce(aggregate, ids, values, what) {
  const total = value => ({ value: finite(value, "the total of " + what) })
  if (aggregate === "sum" || aggregate === "count") return total(barSum(values))
  if (aggregate === "mean") return { ...total(barSum(values) / ids.length), meanDivisor: ids.length }
  const sorted = [...values].sort((a, b) => a - b), at = (sorted.length - 1) / 2
  const low = aggregate === "max" ? sorted.at(-1) : aggregate === "min" ? sorted[0] : sorted[Math.floor(at)]
  const high = aggregate === "median" ? sorted[Math.ceil(at)] : low
  // Every record tied at a deciding value is a witness, as in a box plot.
  return { ...total(low + at % 1 * (high - low)), witnessIds: ids.filter((_, i) => values[i] === low || values[i] === high) }
}
const options = new Set(["id", "by", "value", "aggregate", "unit", "revision", "includeIds", "rows", "share"])

/**
 * Reduce a ledger to one row per group and keep which records each row came
 * from. `by` as a list of fields gives a compound ID such as `["Mill","Shop"]`,
 * which is the ID a network gives a link that has none of its own.
 */
export function traceRecords(data, given) {
  known(given, options, "trace")
  const { id = "id", by, value, aggregate = "sum", unit, revision, includeIds, rows, share = false } = given ?? {}
  if (!["sum", "mean", "count", "median", "min", "max"].includes(aggregate)) throw new TypeError("Choose sum, mean, count, median, min or max")
  measure(unit, revision)
  if (typeof share !== "boolean") throw new TypeError("Expected a boolean share option")
  const read = aggregate === "count" ? () => 1 : field(value, "value")
  const parts = Array.isArray(by) ? by.map(name => field(name, "by")) : undefined
  if (parts && !parts.length) throw new TypeError("Name at least one field for by")
  const single = parts ? undefined : field(by, "by")
  function distinct(ids, what) {
    if (!Array.isArray(ids)) throw new TypeError("Expected an array of " + what)
    const set = new Set(ids.map(id => identity(id, what)))
    if (set.size !== ids.length) throw new TypeError("Expected distinct " + what)
    return set
  }
  const pending = includeIds === undefined ? undefined : distinct(includeIds, "includeIds")
  const declared = rows === undefined ? undefined : distinct(rows, "rows")
  const found = new Map(), inputs = []
  visit(data, id, (row, index, sourceId) => {
    const keys = parts?.map(part => identity(part(row, index), "by in row " + index))
    const category = keys ? JSON.stringify(keys) : identity(single(row, index), "by in row " + index)
    const measured = amount(read(row, index), index)
    const omission = pending && !pending.delete(sourceId) ? "filtered" :
      declared && !declared.has(category) ? "unmatched" : measured === null ? "missingValue" : undefined
    inputs.push({ sourceId, category, value: measured, ...(omission ? { omission } : { markId: category }) })
    if (omission) return
    if (!found.has(category)) found.set(category, { keys, ids: [], values: [] })
    found.get(category).ids.push(sourceId)
    found.get(category).values.push(measured)
  })
  if (pending?.size) throw new TypeError("Unknown record in includeIds: " + pending.values().next().value)
  const groups = [...(declared ?? found.keys())].filter(id => found.has(id)).map(category => {
    const { keys, ids, values } = found.get(category)
    return { markId: category, category, ...(keys && { keys }), sourceIds: ids, ...reduce(aggregate, ids, values, category) }
  })
  if (share) {
    const denominator = finite(barSum(groups.map(group => Math.abs(group.value))), "the whole")
    for (const group of groups) group.denominator = denominator
  }
  const empty = declared ? [...declared].filter(id => !found.has(id)) : []
  return { revision, unit, aggregate, inputs, groups, ...(empty.length && { empty }) }
}

const windowOptions = new Set(["scene", "id", "series", "time", "value", "aggregate", "unit", "revision", "lateness"])

/**
 * Read which records a live line counted in each window it draws, and why it
 * left the others out. The chart names the records it counted. The ledger is
 * checked against that, so a stale one is refused and never explained away.
 */
export function traceWindows(data, given) {
  known(given, windowOptions, "window trace")
  const { scene, id = "id", time, value, aggregate = "mean", unit, revision, lateness } = given ?? {}
  if (!["sum", "mean", "count", "min", "max"].includes(aggregate)) throw new TypeError("Choose sum, mean, count, min or max")
  measure(unit, revision)
  if (lateness !== undefined && !(finite(lateness, "lateness") >= 0)) throw new TypeError("Expected a nonnegative lateness in milliseconds")
  if (scene?.chart !== "line" || !Array.isArray(scene.rows)) throw new TypeError("Expected the scene of a line chart")
  const readTime = field(time, "time"), read = field(value, "value")
  const named = scene.series?.length || scene.rows.some(row => row.series !== undefined)
  const seriesOf = named ? field(given.series ?? "series", "series") : () => undefined
  const windows = scene.rows.filter(row => !(named && row.y === null && !row.window)).map(({ id, y, window, series }) => {
    if (!Array.isArray(window?.sourceIds)) throw new TypeError("Set aggregate.contributors on the line to keep the records behind " + id)
    return { id, y, series, ...window }
  }).sort((a, b) => a.start - b.start)
  const marks = new Map()
  for (const window of windows) for (const sourceId of window.sourceIds) {
    if (!marks.has(sourceId)) marks.set(sourceId, [])
    marks.get(sourceId).push(window.id)
  }
  // Ends rise with starts, so the windows over one moment are neighbors.
  function covering(at, series) {
    let low = 0, high = windows.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (windows[middle].start <= at) low = middle + 1
      else high = middle
    }
    const found = []
    while (low-- && windows[low].end > at) if (windows[low].series === series) found.unshift(windows[low].id)
    return found
  }
  const { latestEventTime = null, releasedThrough = null, held = 0, lateCount = 0 } = scene.ingestion ?? {}
  if (latestEventTime !== null && lateness === undefined) throw new TypeError("Give the lateness of the line, in milliseconds")
  const disagree = why => new RangeError("The ledger disagrees with the chart: " + why)
  const inputs = [], values = new Map()
  let latest = null, late = 0, waiting = 0, maybe = 0
  visit(data, id, (row, index, sourceId) => {
    const moment = readTime(row, index)
    const at = moment == null ? null : finite(moment instanceof Date ? moment.getTime() : moment, "time in row " + index)
    const raw = amount(read(row, index), index), measured = aggregate === "count" && raw !== null ? 1 : raw
    if (at !== null && (latest === null || at > latest)) latest = at
    const series = seriesOf(row, index)
    if (named && (typeof series !== "string" || (scene.series && !scene.series.includes(series)))) throw disagree("unknown series in row " + index)
    const own = marks.get(sourceId), covers = at === null ? [] : covering(at, series)
    const input = { sourceId, category: null, value: measured }
    inputs.push(input)
    if (own) {
      if (measured === null || own.length !== covers.length || own.some((id, i) => id !== covers[i]))
        throw disagree("it counted " + sourceId + " in " + own.join(", "))
      values.set(sourceId, measured)
      Object.assign(input, own.length > 1 ? { markIds: [...own] } : { category: own[0], markId: own[0] })
      return
    }
    const open = at !== null && latestEventTime !== null && at > latestEventTime - lateness && (releasedThrough === null || at >= releasedThrough)
    // A flush may have already released a gap at the very moment it reached.
    if (open) measured === null && at === releasedThrough ? maybe++ : waiting++
    input.omission = measured === null ? "missingValue" : at === null ? "missingTime" : open ? "held" : covers.length ? "late" : "noWindow"
    if (input.omission === "late") late++
  })
  for (const sourceId of marks.keys()) if (!values.has(sourceId)) throw disagree("it has no record " + sourceId)
  if (latestEventTime !== null && latest !== latestEventTime) throw disagree("its last record is at " + latest + ", not " + latestEventTime)
  if (held < waiting || held > waiting + maybe) throw disagree(waiting + " of its records would still be held, not " + held)
  if (late > lateCount) throw disagree(late + " of its records are missing from a drawn window, and " + lateCount + " came late")
  const groups = windows.map(({ id, y, series, start, end, partial, sourceIds }) => {
    const own = sourceIds.map(id => values.get(id)), found = reduce(aggregate, sourceIds, own, id)
    // Sums and means may round in another order. Nothing else may differ.
    const slack = aggregate === "sum" || aggregate === "mean" ? 1e-9 * barSum(own.map(Math.abs)) / (found.meanDivisor ?? 1) : 0
    if (!(Math.abs(found.value - y) <= slack)) throw disagree("the " + aggregate + " of " + id + " is " + found.value + ", not " + y)
    return { markId: id, category: id, ...(named && { series }), sourceIds: [...sourceIds], ...found, window: { start, end, partial } }
  })
  return { revision, unit, aggregate, inputs, groups }
}

const marksOf = input => input.markIds ?? (input.markId === undefined ? [] : [input.markId])

/** Index a trace once, and refuse one whose groups and inputs disagree. */
function index(trace) {
  if (!trace || !Array.isArray(trace.inputs) || !Array.isArray(trace.groups) || typeof trace.unit !== "string" ||
      !Number.isSafeInteger(trace.revision)) throw new TypeError("Expected a record trace")
  const inputs = new Map(), groups = new Map(), counted = new Map()
  for (const input of trace.inputs) {
    if (!identified(input?.sourceId) || inputs.has(input.sourceId) || (input.markIds !== undefined &&
        (input.markId !== undefined || !Array.isArray(input.markIds) || new Set(input.markIds).size !== input.markIds.length)) ||
        (input.omission === undefined) === !marksOf(input).length)
      throw new TypeError("Expected distinct records that are either counted or omitted")
    inputs.set(input.sourceId, input)
    for (const id of marksOf(input)) counted.set(id, (counted.get(id) ?? 0) + 1)
  }
  for (const group of trace.groups) {
    if (!identified(group?.markId) || groups.has(group.markId) || !Array.isArray(group.sourceIds) ||
        new Set(group.sourceIds).size !== group.sourceIds.length || group.sourceIds.length !== (counted.get(group.markId) ?? 0) ||
        group.sourceIds.some(id => !inputs.has(id) || !marksOf(inputs.get(id)).includes(group.markId)))
      throw new TypeError("The records of a group disagree with the inputs")
    groups.set(group.markId, group)
    counted.delete(group.markId)
  }
  if (counted.size) throw new TypeError("Missing group " + counted.keys().next().value)
  const empty = new Set(trace.empty)
  if (trace.empty !== undefined && (!Array.isArray(trace.empty) || empty.size !== trace.empty.length ||
      trace.empty.some(id => !identified(id) || groups.has(id)))) throw new TypeError("Ambiguous empty row membership")
  return { inputs, groups, empty }
}

/** Look a trace up in either direction. */
export function readTrace(trace) {
  const { inputs, groups, empty } = index(structuredClone(trace))
  const { unit, aggregate, revision } = trace
  return {
    /** The records behind one row of a chart. Pass this to `linkCharts` as `records`. */
    recordsOf(rowId) {
      const group = groups.get(rowId)
      if (!group && !empty.has(rowId)) throw new RangeError("The trace at revision " + revision + " has no row " + rowId)
      return group ? [...group.sourceIds] : []
    },
    /** Where one record counts, with what it is part of, or why it does not. */
    follow(recordId) {
      const input = inputs.get(recordId)
      if (!input) return { status: "unknown", recordId, revision }
      const { value, category, omission, via } = input
      const about = { recordId, revision, value, category, ...(via && { via: [...via] }) }
      if (omission) return { status: "omitted", ...about, reason: omission }
      const found = marksOf(input).map(id => structuredClone(groups.get(id)))
      return { status: "counted", ...about, unit, aggregate, groups: found, ...(found.length === 1 && { group: found[0] }) }
    }
  }
}

/**
 * Join two traces of one ledger. `inner` groups records into rows and `outer`
 * groups those rows again. The result leads from each outer group straight to
 * the records, and keeps the reason for each one left out at either step.
 */
export function joinTraces(outer, inner) {
  const top = index(outer), base = index(inner)
  if (inner.inputs.some(input => input.markIds)) throw new TypeError("Rows that overlap would count a record twice")
  if (outer.revision !== inner.revision)
    throw new RangeError("Cannot join revision " + outer.revision + " to revision " + inner.revision)
  // Counting rows does not read their values, so it may count rows of any unit.
  const counts = (outer.through?.at(-1) ?? outer.aggregate) === "count"
  // A joined trace reads its rows in the unit of its last step, which a count above it may not share.
  const read = outer.rowUnit ?? outer.unit
  if (!counts && read !== inner.unit) throw new TypeError("Cannot join " + read + " to " + inner.unit)
  for (const [id, { value, omission }] of top.inputs) {
    const row = base.groups.get(id)
    if (!row && !base.empty.has(id)) throw new RangeError("The inner trace has no row " + id)
    const drawn = row ? row.value : null
    if (!counts && value !== drawn && !(drawn === null && (value === 0 || omission)))
      throw new RangeError("Row " + id + " is " + value + " in one trace and " + drawn + " in the other")
  }
  const inputs = inner.inputs.map(input => {
    const { sourceId, value } = input, id = input.markId ?? input.category
    // The rows between the record and its category, outermost first. A row that
    // nothing grouped again is the category itself.
    const above = top.inputs.get(id), via = [...(above ? [...(above.via ?? []), id] : []), ...(input.via ?? [])]
    const place = { category: above?.category ?? input.category, ...(above?.series !== undefined && { series: above.series }) }
    const omission = input.omission ?? (above ? above.omission : "unmatched")
    return { sourceId, ...place, value, ...(via.length && { via }), ...(omission ? { omission } : above.markIds ? { markIds: [...above.markIds] } : { markId: above.markId }) }
  })
  const groups = outer.groups.map(group => {
    // The rows that decide a group are its witnesses, or every row of a group that reads them all.
    const deciding = group.witnessIds ?? group.sourceIds
    const narrowed = group.witnessIds || deciding.some(id => base.groups.get(id)?.witnessIds)
    return { ...group, rowIds: [...(group.rowIds ?? group.sourceIds)],
      sourceIds: group.sourceIds.flatMap(id => base.groups.get(id)?.sourceIds ?? []),
      // A deciding row passes on the records that decide it, or all of its records. Either order of joining agrees.
      ...(narrowed && { witnessIds: deciding.flatMap(id => base.groups.get(id)?.witnessIds ?? base.groups.get(id)?.sourceIds ?? []) }) }
  })
  return { revision: outer.revision, unit: outer.unit, aggregate: outer.aggregate, rowUnit: inner.rowUnit ?? inner.unit,
    through: [...(outer.through ?? []), inner.aggregate, ...(inner.through ?? [])], inputs, groups, ...(outer.empty && { empty: [...outer.empty] }) }
}

const rankings = new Set(["value-asc", "value-desc", "magnitude-asc", "magnitude-desc"])
const rankOptions = new Set(["sort", "limit", "rest"])

/**
 * Order the rows of a trace as a sorted bar chart does and give each its rank.
 * `limit` keeps the first rows. The others become one row named by `rest`, or
 * without it their records are reported as below the cut.
 */
export function rankTrace(trace, given) {
  known(given, rankOptions, "ranking")
  const { sort = "value-desc", limit, rest } = given ?? {}
  if (!rankings.has(sort)) throw new TypeError("Choose value-asc, value-desc, magnitude-asc or magnitude-desc")
  if (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0)) throw new TypeError("Expected a positive integer limit")
  if (rest !== undefined && limit === undefined) throw new TypeError("Set a limit to have rows for " + identity(rest, "rest"))
  const { inputs, groups, empty } = index(trace)
  if (trace.groups.some(group => group.series !== undefined)) throw new TypeError("Rank a trace with one row per category")
  const size = sort.startsWith("magnitude") ? group => Math.abs(group.value) : group => group.value
  const sign = sort.endsWith("asc") ? 1 : -1
  // Ties keep their order and share the better rank.
  const ordered = [...trace.groups].sort((a, b) => sign * (size(a) - size(b)))
  const ranks = []
  for (const [i, group] of ordered.entries()) ranks.push(i && size(ordered[i - 1]) === size(group) ? ranks[i - 1] : i + 1)
  const kept = ordered.slice(0, limit).map((group, i) => ({ ...structuredClone(group), rank: ranks[i], of: ordered.length }))
  const below = ordered.slice(kept.length), cut = new Set(below.map(group => group.markId))
  if (rest !== undefined) {
    identity(rest, "rest")
    if (groups.has(rest) || empty.has(rest)) throw new TypeError("The trace already has a row " + rest)
    if (below.length) kept.push(remainder(trace, below, rest, inputs))
  }
  return { ...structuredClone(trace), groups: kept, inputs: trace.inputs.map(input => {
    // A record left out earlier keeps its reason, and follows its row into the rest.
    const marks = input.omission && rest !== undefined ? [input.category] : marksOf(input), left = marks.filter(id => !cut.has(id))
    if (left.length === marks.length) return structuredClone(input)
    const { markId: _, markIds: __, ...about } = structuredClone(input)
    if (left.length) return { ...about, ...(left.length > 1 ? { markIds: left } : { markId: left[0], category: left[0] }) }
    return rest === undefined ? { ...about, omission: "belowCut" } :
      { ...about, category: rest, ...(!input.omission && { markId: rest }), via: [marks[0], ...(input.via ?? [])] }
  }) }
}

function remainder({ aggregate, through }, below, rest, inputs) {
  const adds = aggregate === "sum" || aggregate === "count"
  if (aggregate === "identity" || (through?.length && !adds)) throw new TypeError("The " + aggregate + " of the remaining rows cannot be read from their records")
  const sourceIds = below.flatMap(group => group.sourceIds)
  if (new Set(sourceIds).size !== sourceIds.length || sourceIds.some(id => inputs.get(id).markIds))
    throw new TypeError("Rows that overlap would count a record twice")
  const whole = below[0].denominator
  if (whole !== undefined && !adds) throw new TypeError("The remaining rows have no share as one " + aggregate)
  const found = through?.length ? reduce(aggregate, [], below.map(group => group.value), rest) :
    reduce(aggregate, sourceIds, sourceIds.map(id => inputs.get(id).value), rest)
  return { markId: rest, category: rest, sourceIds, rowIds: below.map(group => group.markId), ...found, ...(whole !== undefined && { denominator: whole }) }
}
