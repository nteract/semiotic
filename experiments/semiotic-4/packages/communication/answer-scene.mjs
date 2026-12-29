import { barSum } from "./bar-sum.mjs"

const integer = value => Number.isSafeInteger(value) && value >= 0
const record = value => value !== null && typeof value === "object" && !Array.isArray(value)
export const validId = value => typeof value === "string" || integer(value)

function check(condition, label) {
  if (!condition) throw new TypeError("Invalid semantic scene: " + label)
}

function readShape(shape) {
  if (shape === null) return null
  check(record(shape) && Number.isFinite(shape.x) && Number.isFinite(shape.y), "mark position")
  const { kind, x, y } = shape
  if (kind === "point") {
    check(Number.isFinite(shape.radius) && shape.radius >= 0, "point radius")
    return { kind, x, y, radius: shape.radius }
  }
  check(kind === "rect" && Number.isFinite(shape.width) && shape.width >= 0 &&
    Number.isFinite(shape.height) && shape.height >= 0, "rectangle dimensions")
  return { kind, x, y, width: shape.width, height: shape.height }
}

// Validate references by identity. A label is not an endpoint, and multiple
// distinct edges between the same nodes must survive a lookup.
function readRelationships(value, id) {
  const name = v => typeof v === "string" && v.trim().length > 0
  check(record(value) && name(id), "relationship owner")
  if (value.kind === "hierarchy") {
    check(Array.isArray(value.ancestors) && Array.isArray(value.children), "hierarchy")
    const names = [id, ...value.ancestors, ...value.children]
    check(names.every(name) && new Set(names).size === names.length, "hierarchy references")
    return { kind: value.kind, ancestors: [...value.ancestors], children: [...value.children] }
  }
  const edges = new Set()
  function readLink(edge) {
    check(record(edge) && name(edge.id) && !edges.has(edge.id) && name(edge.source) &&
      name(edge.target) && Number.isFinite(edge.value), "edge")
    edges.add(edge.id)
    const { id, source, target, value, startTime, endTime } = edge
    if (startTime === undefined && endTime === undefined) return { id, source, target, value }
    check(Number.isFinite(startTime) && Number.isFinite(endTime) && startTime < endTime, "flow interval")
    return { id, source, target, value, startTime, endTime }
  }
  if (value.kind === "link") {
    const link = readLink(value.link)
    check(id === "link:" + link.id, "link identity")
    return { kind: value.kind, link }
  }
  check(value.kind === "node" && name(value.id) && (value.id === id || id === "node:" + value.id)
    && Array.isArray(value.links), "node identity")
  const links = Array.from(value.links, readLink)
  check(links.every(link => link.source === value.id || link.target === value.id), "incident links")
  return { kind: value.kind, id: value.id, links }
}

const printable = value => typeof value === "string" && /\P{White_Space}/u.test(value) &&
  !/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(value)
const utf8 = new TextEncoder()

function readBarTrace(trace, row, component) {
  const matrix = component === "GroupedBarChart" || component === "StackedBarChart"
  const value = row.cells[1]
  check(record(trace) && integer(trace.revision) && printable(trace.unit) && [...trace.unit].length <= 120 &&
    (["count", "sum", "mean"].includes(trace.aggregate) || matrix && trace.aggregate === "identity") &&
    Array.isArray(trace.inputs) && (matrix || trace.inputs.length > 0) && trace.inputs.length <= 50000, "bar trace")
  const { revision, unit, aggregate } = trace
  const inputs = Array.from(trace.inputs, input => {
    check(record(input) && printable(input.sourceId) && utf8.encode(input.sourceId).length <= 256 &&
      Number.isFinite(input.value) && (aggregate !== "count" || input.value === 1), "bar contributor")
    return { sourceId: input.sourceId, value: input.value }
  })
  const sum = barSum(inputs.map(input => input.value))
  check(value === sum / (aggregate === "mean" && inputs.length ? inputs.length : 1), "bar total")
  const result = { revision, unit, aggregate, inputs }
  if (matrix) {
    const { category, series, denominator } = trace
    check([category, series].every(key => printable(key) && utf8.encode(key).length <= 256) &&
      row.id === JSON.stringify(["bar", [category, series]]) && row.cells[0] === category + " · " + series &&
      (aggregate !== "identity" || inputs.length <= 1), "bar cell")
    Object.assign(result, { category, series })
    if (denominator !== undefined) {
      check(component === "StackedBarChart" && Number.isFinite(denominator) &&
        denominator >= Math.abs(value), "bar denominator")
      result.denominator = denominator
    }
  }
  return result
}

// The answer may span several pages. Each record must belong to one bar.
export function checkBarContributors(rows, complete) {
  const first = rows[0]?.details?.barTrace
  const totals = new Map()
  const ids = new Set()
  for (const row of rows) {
    const trace = row.details?.barTrace
    if (!first && !trace) continue
    check(first && trace && first.revision === trace.revision && first.unit === trace.unit &&
      first.aggregate === trace.aggregate && ids.size + trace.inputs.length <= 50000, "bar snapshot")
    check((trace.denominator === undefined) === (first.denominator === undefined), "bar normalization")
    if (trace.denominator !== undefined) {
      const entry = totals.get(trace.category) ?? { denominator: trace.denominator, magnitude: 0 }
      entry.magnitude += Math.abs(row.cells[1])
      check(entry.denominator === trace.denominator && entry.magnitude <= entry.denominator, "bar denominator")
      totals.set(trace.category, entry)
    }
    for (const { sourceId } of trace.inputs) {
      check(!ids.has(sourceId), "duplicate bar contributor")
      ids.add(sourceId)
    }
  }
  if (complete) for (const { denominator, magnitude } of totals.values())
    check(denominator === magnitude, "bar denominator")
}

export function readPage(input) {
  check(record(input) && input.version === 1 &&
    (input.sourceRevision === null || integer(input.sourceRevision)), "version or revision")
  check(input.sourceGeneration === undefined || integer(input.sourceGeneration), "source generation")
  const { table, evidence } = input
  check(record(table) && record(evidence), "table or evidence")
  const { component, ariaLabel, sourceRowCount, drawnRowCount, omittedRowCount, markCount } = evidence
  const basis = evidence.basis ?? "render"
  check(["render", "layout", "aggregate", "projection"].includes(basis) &&
    typeof component === "string" && component.length > 0 && typeof ariaLabel === "string", "source")
  check([sourceRowCount, drawnRowCount, omittedRowCount, markCount].every(integer) &&
    drawnRowCount + omittedRowCount === sourceRowCount, "evidence counts")
  const scope = evidence.scope ?? "retained rows"
  check(typeof scope === "string" && scope.trim().length > 0, "row scope")
  let observations
  if (evidence.observations !== undefined) {
    check(record(evidence.observations), "aggregate observations")
    const { retained, counted, omitted } = evidence.observations
    check([retained, counted, omitted].every(integer) && counted + omitted === retained, "aggregate observation counts")
    observations = { retained, counted, omitted }
  }
  let presentation
  if (evidence.presentation !== undefined) {
    check(record(evidence.presentation), "presentation")
    const { geometry, presentedRevision, paused } = evidence.presentation
    check(geometry === "committed-target" && integer(presentedRevision) && integer(input.sourceRevision) &&
      presentedRevision <= input.sourceRevision && typeof paused === "boolean", "presentation revision")
    presentation = { geometry, presentedRevision, paused }
  }
  const { columns, offset, nextOffset, totalRows } = table
  check(integer(offset) && totalRows === sourceRowCount && offset <= totalRows &&
    Array.isArray(table.rows) && table.rows.length <= 512, "page bounds")
  const end = offset + table.rows.length
  check(end <= totalRows && (end === totalRows ? nextOffset === null :
    (table.rows.length > 0 && nextOffset === end)), "continuation")
  check(Array.isArray(columns) && columns.length === 2 &&
    Array.from(columns).every(label => typeof label === "string"), "column labels")
  let measure
  if (evidence.measure !== undefined) {
    check(basis === "projection" && record(evidence.measure), "measure basis")
    const { id, label, origin } = evidence.measure
    check(typeof id === "string" && id.trim().length > 0 && label === columns[1] && label.trim().length > 0 &&
      scope === evidence.measure.scope && (origin === "network-report" || origin === "physics-projection"), "measure descriptor")
    measure = { id, label, scope, origin }
  }
  const ids = new Set()
  const rows = Array.from(table.rows, (row, i) => {
    check(record(row) && row.rowIndex === offset + i && validId(row.id) && !ids.has(row.id), "source identity")
    ids.add(row.id)
    check(Array.isArray(row.cells) && row.cells.length === 2 &&
      Array.from(row.cells).every(v => v === null || typeof v === "string" || Number.isFinite(v)), "cells")
    check(Array.isArray(row.missing) && Array.from(row.missing).every(field => typeof field === "string"), "omissions")
    const shape = readShape(row.shape)
    const result = { id: row.id, rowIndex: row.rowIndex, cells: [...row.cells], missing: [...row.missing],
      plotted: shape !== null, shape }
    if (row.details?.barTrace !== undefined) {
      check(["BarChart", "StackedBarChart", "GroupedBarChart"].includes(component) && shape?.kind === "rect", "bar mark")
      result.details = { barTrace: readBarTrace(row.details.barTrace, row, component) }
    } else if (row.details?.relationships !== undefined) {
      check(basis === "layout" || measure?.origin === "network-report", "relationship basis")
      result.details = { relationships: readRelationships(row.details.relationships, row.id) }
    } else if (row.details?.window !== undefined) {
      const window = row.details.window
      check(record(window) && Number.isFinite(window.start) && Number.isFinite(window.end) &&
        window.start <= window.end && integer(window.count) && typeof window.partial === "boolean", "aggregate window")
      result.details = { window: { start: window.start, end: window.end, count: window.count, partial: window.partial } }
      if (Object.hasOwn(window, "sampleRange")) {
        const range = window.sampleRange
        check(record(range) && window.count > 0 && window.start < window.end &&
          Number.isFinite(range.minimum) && Number.isFinite(range.maximum) && range.minimum <= range.maximum &&
          (window.count !== 1 || range.minimum === range.maximum), "window sample range")
        result.details.window.sampleRange = { minimum: range.minimum, maximum: range.maximum }
      }
    } else if (row.details?.size !== undefined || row.details?.sizeLabel !== undefined ||
      row.details?.coincident !== undefined) {
      const { category, size, sizeLabel, coincident } = row.details
      check((category === undefined || typeof category === "string") &&
        typeof sizeLabel === "string" && /[^ ]/u.test(sizeLabel) &&
        (size === null || (Number.isFinite(size) && size >= 0)) &&
        (size === null) === row.missing.includes("size") &&
        (shape === null ? coincident === null :
          shape.kind === "point" && size !== null && integer(coincident) && coincident < drawnRowCount), "scatter size")
      result.details = { ...(category !== undefined && { category }), size, sizeLabel, coincident }
    } else if (row.details?.category !== undefined) {
      check(typeof row.details.category === "string", "category")
      result.details = { category: row.details.category }
    } else if (row.details?.bin !== undefined) {
      const bin = row.details.bin
      check(record(bin) && integer(bin.count) && ["count", "sum", "mean"].includes(bin.aggregation) &&
        Array.isArray(bin.dimensions) && bin.dimensions.length > 0 && bin.dimensions.length <= 2, "bin")
      const dimensions = Array.from(bin.dimensions, dimension => {
        check(record(dimension) && typeof dimension.field === "string" && typeof dimension.label === "string", "bin dimension")
        return { field: dimension.field, label: dimension.label }
      })
      result.details = { bin: { dimensions, count: bin.count, aggregation: bin.aggregation } }
    } else if (row.details?.change !== undefined) {
      const change = row.details.change
      check(record(change) && Number.isFinite(change.before) && Number.isFinite(change.after), "waterfall balance")
      result.details = { change: { before: change.before, after: change.after } }
    }
    const state = row.details?.dataState
    if (state !== undefined) {
      check(state === "pending" || state === "projected", "data state")
      result.details = { ...result.details, dataState: state }
    }
    return result
  })
  const drawn = rows.reduce((sum, row) => sum + Number(row.plotted), 0)
  check(drawn <= drawnRowCount && rows.length - drawn <= omittedRowCount, "observed counts")
  return { revision: input.sourceRevision, generation: input.sourceGeneration, basis, component, scope, observations,
    presentation, measure, title: ariaLabel, columns: [...columns],
    offset, nextOffset, totalRows, drawnRowCount, omittedRowCount, markCount, rows }
}

export function sameDescription(first, next) {
  return first.revision === next.revision && first.generation === next.generation &&
    first.component === next.component && first.basis === next.basis &&
    first.scope === next.scope && first.observations?.retained === next.observations?.retained &&
    first.measure?.id === next.measure?.id && first.measure?.origin === next.measure?.origin &&
    first.presentation?.presentedRevision === next.presentation?.presentedRevision && first.presentation?.paused === next.presentation?.paused &&
    first.observations?.counted === next.observations?.counted && first.observations?.omitted === next.observations?.omitted &&
    first.title === next.title && first.totalRows === next.totalRows && first.drawnRowCount === next.drawnRowCount &&
    first.omittedRowCount === next.omittedRowCount && first.markCount === next.markCount &&
    first.columns.every((label, i) => label === next.columns[i])
}
