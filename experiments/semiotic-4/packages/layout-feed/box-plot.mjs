// Match the ordinal solver's inclusive Tukey fences and linear interpolation.
// The table needs the values alone. A trace also needs the ranks behind them.
export function boxStatistics(samples) {
  const values = samples.map(row => row.value).sort((a, b) => a - b)
  function quantile(p) {
    const at = (values.length - 1) * p, lo = Math.floor(at)
    const a = values[lo], b = values[Math.ceil(at)]
    return { value: a + (at - lo) * (b - a), a, b }
  }
  const q1 = quantile(.25), q3 = quantile(.75), fence = 1.5 * (q3.value - q1.value)
  const lower = values.find(v => v >= q1.value - fence)
  const upper = values.findLast(v => v <= q3.value + fence)
  return { q1, median: quantile(.5), q3, lower, upper, min: values[0], max: values.at(-1) }
}

// Report every observation tied at a contributing rank, in source order.
export function rankIds(samples, { value, a = value, b = value }) {
  return samples.filter(row => row.value === a || row.value === b).map(row => row.id)
}

function traceGroup({ id, samples }) {
  const { q1, median, q3, lower, upper } = boxStatistics(samples)
  const key = role => JSON.stringify([role, [id]])
  const rank = point => ({ value: point.value, sourceIds: rankIds(samples, point) })
  const outliers = samples.filter(row => row.value < lower || row.value > upper)
    .map(row => ({ markId: JSON.stringify(["outlier", [id, row.id]]), sourceId: row.id, value: row.value }))
  return {
    category: id, count: samples.length, sourceIds: samples.map(row => row.id),
    median: { markId: key("median"), ...rank(median) },
    quartiles: { markId: key("quartiles"), q1: rank(q1), q3: rank(q3) },
    whisker: { markId: key("whisker"),
      lower: { markId: key("lower"), ...rank({ value: lower }) },
      upper: { markId: key("upper"), ...rank({ value: upper }) } },
    outliers,
  }
}

const utf8 = new TextEncoder()
function text(value, path) {
  if (typeof value !== "string" || !value.trim() || /[\uD800-\uDFFF]/u.test(value))
    throw new TypeError(path + " must be a nonempty Unicode string")
  return value
}
function identifier(value, path) {
  if (utf8.encode(text(value, path)).length > 256) throw new RangeError(path + " exceeds 256 UTF-8 bytes")
  return value
}

/** Prepare one revision of flat observations for mountBox or the native box solver. */
export function prepareBoxPlot({ data, idField = "id", categoryField, valueField, revision, unit, includeIds, inset }) {
  if (!Array.isArray(data)) throw new TypeError("data must be an array")
  text(idField, "idField")
  text(categoryField, "categoryField")
  text(valueField, "valueField")
  text(unit, "unit")
  if (inset !== undefined && (!Number.isFinite(inset) || inset < 0)) throw new RangeError("inset must be finite and nonnegative")
  if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError("revision must be a nonnegative safe integer")
  const pending = includeIds === undefined ? undefined : new Set()
  if (pending) {
    if (!Array.isArray(includeIds)) throw new TypeError("includeIds must be an array")
    for (const [i, id] of includeIds.entries()) {
      identifier(id, "includeIds[" + i + "]")
      if (pending.has(id)) throw new TypeError("includeIds contains a duplicate ID " + id)
      pending.add(id)
    }
  }
  const inputs = [], seen = new Set(), grouped = new Map()
  let count = 0
  for (const [i, row] of data.entries()) {
    const path = "data[" + i + "]."
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("data[" + i + "] must be a record")
    const own = field => Object.hasOwn(row, field) ? row[field] : undefined
    const sourceId = identifier(own(idField), path + idField)
    if (seen.has(sourceId)) throw new TypeError(path + idField + " duplicates source ID " + sourceId)
    seen.add(sourceId)
    const category = identifier(own(categoryField), path + categoryField)
    const value = own(valueField) ?? null
    if (value !== null && (!Number.isFinite(value) || Math.abs(value) > 1e100))
      throw new TypeError(path + valueField + " must be missing or a finite number of magnitude at most 1e100")
    const input = { sourceId, category, value }
    inputs.push(input)
    // Preserve category order when a filter removes a group's first row.
    if (!grouped.has(category)) grouped.set(category, { id: category, samples: [] })
    if (pending && !pending.delete(sourceId)) input.omission = "filtered"
    else if (value === null) input.omission = "missingValue"
    else {
      if (++count > 4096) throw new RangeError("box plots accept at most 4096 included samples")
      grouped.get(category).samples.push({ id: sourceId, value })
    }
  }
  if (pending?.size) throw new TypeError("includeIds contains unknown source ID " + pending.values().next().value)
  const groups = [...grouped.values()].filter(group => group.samples.length)
  return {
    data: inset === undefined ? { groups } : { groups, inset },
    trace: { revision, unit, inputs, groups: groups.map(traceGroup) },
  }
}
