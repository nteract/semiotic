import { barSum } from "./bar-sum.mjs"

// A sum trace records both the bars a reader saw and the input rows behind them.
// Match rows by source ID, never by position, category, or the size of a bar.
function name(value) {
  return typeof value === "string" && value.trim().length > 0
}
const omissions = new Set(["filtered", "unmatched", "missingValue", "missingTime", "held", "late", "noWindow", "belowCut"])
const identified = value => name(value) || Number.isSafeInteger(value)

function finite(value) {
  if (!Number.isFinite(value)) throw new RangeError("Total change exceeds the finite number range")
  return value
}

const sum = values => finite(barSum(values))

function read(trace, left, right) {
  if (trace?.aggregate !== "sum" || !name(trace.unit) || !Number.isSafeInteger(trace.revision) ||
      trace.revision < 0 || !Array.isArray(trace.inputs) || !Array.isArray(trace.groups))
    throw new TypeError("Expected a revisioned bar sum trace with a unit")
  const { through = [] } = trace
  if (!Array.isArray(through) || through.some(aggregate => aggregate !== "sum"))
    throw new TypeError("Only sums of sums can be divided among their records")
  const rows = new Map(), groups = new Map()
  for (const row of trace.inputs) {
    if (!identified(row?.sourceId) || rows.has(row.sourceId) || !(identified(row.category) || (row.category === null && row.omission)) || row.series !== undefined ||
        !(row.value === null || Number.isFinite(row.value)))
      throw new TypeError("Expected distinct source IDs and single-series bar inputs")
    const { category, sourceId, value, omission } = row
    rows.set(sourceId, { category, value, ...(omission && { omission }) })
    if (omission !== undefined) {
      if (row.markId !== undefined || row.markIds !== undefined || !omissions.has(omission) || (omission === "missingValue" && value !== null))
        throw new TypeError("Invalid omitted bar input")
      continue
    }
    if (row.markId !== category || value === null) throw new TypeError("Invalid bar contribution")
    if (!groups.has(category)) groups.set(category, new Map())
    groups.get(category).set(sourceId, value)
  }
  const totals = new Map()
  let counted = 0
  for (const group of trace.groups) {
    // A bar that every record left out is drawn at zero and has no contributors.
    const empty = Array.isArray(group?.sourceIds) && !group.sourceIds.length && !groups.has(group.category)
    const members = empty ? new Map() : groups.get(group?.category)
    if (!empty) counted++
    // A sum of rounded subtotals can miss the sum of the records by a rounding
    // per level. A direct sum has to be exact.
    const slack = members ? through.length * Number.EPSILON * sum([...members.values()].map(Math.abs)) : 0
    if (!members || group.markId !== group.category || group.series !== undefined ||
        group.denominator !== undefined || group.meanDivisor !== undefined || totals.has(group.category) ||
        !Array.isArray(group.sourceIds) || members.size !== group.sourceIds.length ||
        !(Math.abs(sum(members.values()) - group.value) <= slack))
      throw new TypeError("Bar contributors or totals disagree with the input rows")
    // Deleting each ID once catches missing, duplicated and foreign references.
    for (const id of group.sourceIds) {
      if (!members.delete(id)) throw new TypeError("Bar contributors disagree with the input rows")
    }
    totals.set(group.category, group.value)
  }
  if (groups.size !== counted) throw new TypeError("Missing bar total")
  const a = totals.get(left) ?? null, b = totals.get(right) ?? null
  const margin = a === null || b === null ? null : finite(a - b)
  const leader = margin === null || margin === 0 ? null : margin > 0 ? left : right
  return { rows, reading: { revision: trace.revision, left: a, right: b, margin, leader } }
}

const contribution = (row, category) => row?.category === category && !row.omission ? row.value : 0

/** Explain the difference between two signed gaps using the records that changed. */
export function explainTotalChange({ before, after, left, right }) {
  if (!identified(left) || !identified(right) || left === right) throw new TypeError("Choose two distinct bar categories")
  const first = read(before, left, right), last = read(after, left, right)
  if (before.unit !== after.unit) throw new TypeError("Cannot compare different units")
  const pair = { left, right, unit: before.unit, before: first.reading, after: last.reading }
  if (first.reading.margin === null || last.reading.margin === null)
    return { ...pair, status: "unavailable", reason: "missing-category" }

  const changes = []
  for (const sourceId of new Set([...first.rows.keys(), ...last.rows.keys()])) {
    const a = first.rows.get(sourceId) ?? null, b = last.rows.get(sourceId) ?? null
    const leftDelta = finite(contribution(b, left) - contribution(a, left))
    const rightDelta = finite(contribution(b, right) - contribution(a, right))
    if (leftDelta !== 0 || rightDelta !== 0)
      changes.push({ sourceId, before: a, after: b, leftDelta, rightDelta, shift: finite(leftDelta - rightDelta) })
  }
  const shift = finite(last.reading.margin - first.reading.margin)
  // Subtracting rounded totals can differ from adding the individual effects.
  const residual = finite(shift - sum(changes.map(row => row.shift)))
  return { ...pair, status: "answered", shift, residual, changes }
}
