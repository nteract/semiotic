import { defaultPlot, fail, measure, pointer, record, sequence, staticProfile, validText } from "./interop-profile.mjs"

const schema = "https://vega.github.io/schema/vega-lite/v6.json"

function pairedDomain(rows, axis) {
  let lo = Infinity, hi = -Infinity
  for (const row of rows) {
    if (row.x == null || row.y == null) continue
    lo = Math.min(lo, row[axis])
    hi = Math.max(hi, row[axis])
  }
  return lo === Infinity ? undefined : [lo, hi]
}

export function exportVega(request) {
  const line = request.chart === "line"
  const labels = request.labels ?? {}
  const rows = request.rows.map((row, position) => line ? { ...row, rowIndex: position } : row)
  const xDomain = line && pairedDomain(rows, "x")
  const yDomain = line && pairedDomain(rows, "y")
  const numericScale = { nice: false, zero: false, ...(xDomain && { domain: xDomain }) }
  const x = line
    ? { field: "x", type: "quantitative", scale: numericScale }
    : { field: "category", type: "nominal", sort: null, scale: { domain: rows.map(row => row.category) } }
  const y = { field: line ? "y" : "value", type: "quantitative", scale: { nice: false, zero: !line, ...(yDomain && { domain: yDomain }) } }
  const encoding = { x: { ...x, title: labels.xLabel ?? (line ? "X" : "Category") },
    y: { ...y, title: labels.yLabel ?? (line ? "Y" : "Value") } }
  if (line) encoding.order = { field: "rowIndex", type: "quantitative", sort: "ascending" }
  return { $schema: schema, width: request.plot.width, height: request.plot.height,
    title: labels.title ?? (line ? "Line chart" : "Bar chart"), data: { values: rows },
    mark: line ? { type: "line", point: true, invalid: "break-paths-filter-domains" } : "bar", encoding,
    ...(labels.seriesLabel !== undefined && { usermeta: { semiotic: { seriesLabel: labels.seriesLabel } } }) }
}

function literalField(value, path) {
  validText(value, path)
  if (/[.\[\]\\]/u.test(value)) fail("FIELD_PATH", path, "Only literal top-level field names are supported")
  return value
}

function channel(input, path, type, categorical = false) {
  record(input, path, ["field", "type", "title", "axis", "scale", ...(categorical ? ["sort"] : [])])
  if (input.type !== type) fail("ENCODING_TYPE", path + "/type", "Expected a " + type + " field")
  const field = literalField(input.field, path + "/field")
  if (Object.hasOwn(input, "axis")) {
    record(input.axis, path + "/axis", ["title"])
    if (input.title !== undefined && input.axis.title !== undefined && input.axis.title !== input.title) {
      fail("CONFLICTING_TITLE", path + "/axis/title", "Conflicting axis titles")
    }
  }
  const title = Object.hasOwn(input.axis ?? {}, "title") ? input.axis.title : Object.hasOwn(input, "title") ? input.title : field
  validText(title, path + "/title")
  if (Object.hasOwn(input, "scale")) {
    record(input.scale, path + "/scale", categorical ? ["domain"] : ["nice", "zero", "domain"])
    for (const key of categorical ? [] : ["nice", "zero"]) {
      if (Object.hasOwn(input.scale, key) && typeof input.scale[key] !== "boolean") {
        fail("UNSUPPORTED_SCALE", path + "/scale/" + key, "Expected a boolean continuous-scale option")
      }
    }
  }
  return { field, title }
}

export function importVega(input, idField, losses, diagnostics) {
  record(input, "", ["$schema", "title", "width", "height", "mark", "data", "encoding", "usermeta"])
  if (Object.hasOwn(input, "$schema") && ![schema, "https://vega.github.io/schema/vega-lite/v5.json"].includes(input.$schema)) {
    fail("UNSUPPORTED_SCHEMA", "/$schema", "Expected a Vega-Lite v5 or v6 unit specification")
  }
  const mark = typeof input.mark === "string" ? { type: input.mark } : record(input.mark, "/mark", ["type", "point", "invalid"])
  const line = mark.type === "line"
  if (!line && mark.type !== "bar") fail("UNSUPPORTED_MARK", "/mark", "Expected a line or vertical bar mark")
  if (Object.hasOwn(mark, "point") && (!line || typeof mark.point !== "boolean")) {
    fail("UNSUPPORTED_MARK", "/mark/point", "Only boolean line point overlays are supported")
  }
  if (Object.hasOwn(mark, "invalid") && (!line || mark.invalid !== "break-paths-filter-domains")) {
    fail("INVALID_DATA_POLICY", "/mark/invalid", "The native line breaks at missing measurements")
  }
  record(input.data, "/data", ["values"])
  const source = sequence(input.data.values, "/data/values")
  record(input.encoding, "/encoding", line ? ["x", "y", "order"] : ["x", "y"])
  const x = channel(input.encoding.x, "/encoding/x", line ? "quantitative" : "nominal", !line)
  const y = channel(input.encoding.y, "/encoding/y", "quantitative")
  const labels = { xLabel: x.title, yLabel: y.title }
  if (Object.hasOwn(input, "title")) labels.title = validText(input.title, "/title")
  if (Object.hasOwn(input, "usermeta")) {
    record(input.usermeta, "/usermeta", ["semiotic"])
    record(input.usermeta.semiotic, "/usermeta/semiotic", ["seriesLabel"])
    labels.seriesLabel = validText(input.usermeta.semiotic.seriesLabel, "/usermeta/semiotic/seriesLabel")
  }

  const order = input.encoding.order
  if (Object.hasOwn(input.encoding, "order")) {
    record(order, "/encoding/order", ["field", "type", "sort"])
    if (order.type !== "quantitative" || (order.sort !== undefined && !["ascending", "descending"].includes(order.sort))) {
      fail("UNSUPPORTED_ORDER", "/encoding/order", "Expected a numeric ascending or descending order")
    }
    literalField(order.field, "/encoding/order/field")
  }
  if (idField !== undefined) literalField(idField, "/idField")
  const unused = new Set()
  const ids = new Set()
  const sourceId = idField ?? "id"
  const encoded = new Set([sourceId, x.field, y.field, order?.field])
  let generated = 0
  const ranked = source.map((row, i) => {
    const path = "/data/values/" + i
    record(row, path)
    for (const k of Object.keys(row)) if (!encoded.has(k)) unused.add(k)
    const own = name => Object.hasOwn(row, name) ? row[name] : null
    const id = own(sourceId)
    if (idField !== undefined || Object.hasOwn(row, sourceId)) validText(id, path + "/" + pointer(sourceId), true)
    else generated++
    if (id !== null && ids.has(id)) fail("DUPLICATE_ID", path, "The input contains repeated source IDs")
    if (id !== null) ids.add(id)
    const a = own(x.field), b = own(y.field)
    let key = a
    if (order) {
      key = own(order.field)
      if (!Number.isFinite(key)) fail("INVALID_ORDER", path + "/" + pointer(order.field), "Each order value must be finite")
    }
    if (line && !order && a === null) fail("AMBIGUOUS_ORDER", path, "A line with missing x needs an explicit order")
    const projected = { id }
    if (!line) projected.category = validText(a, path + "/" + pointer(x.field))
    else if (Object.hasOwn(row, x.field)) projected.x = measure(a, path + "/" + pointer(x.field))
    if (Object.hasOwn(row, y.field)) projected[line ? "y" : "value"] = measure(b, path + "/" + pointer(y.field))
    return { i, key, row: projected }
  })
  if (generated) {
    for (const entry of ranked) {
      if (entry.row.id !== null) continue
      const base = "row:" + entry.i
      let id = base, suffix = 0
      while (ids.has(id)) id = base + "#" + ++suffix
      entry.row.id = id
      ids.add(id)
    }
    diagnostics.push({ code: "GENERATED_IDS", path: "/data/values", severity: "warning", message: generated + " IDs identify positions in this import only" })
  }
  if (unused.size) losses.push({ code: "UNENCODED_FIELDS", path: "/data/values", message: "Unbound source columns are omitted", fields: [...unused].sort() })
  const sort = input.encoding.x.sort
  if (!line && sort !== undefined && sort !== null && sort !== "ascending" && sort !== "descending") {
    fail("UNSUPPORTED_ORDER", "/encoding/x/sort", "Expected categorical source, ascending or descending order")
  }
  const rows = ranked.map(entry => entry.row)
  for (const axis of line ? ["x", "y"] : ["y"]) {
    const scale = input.encoding[axis].scale
    if (scale?.nice === true || (scale?.zero !== undefined && scale.zero !== !line)) {
      fail("UNSUPPORTED_SCALE", "/encoding/" + axis + "/scale", "The explicit scale differs from the native measured domain")
    }
    if (!scale || !Object.hasOwn(scale, "domain")) continue
    const expected = line && pairedDomain(rows, axis)
    const domain = sequence(scale.domain, "/encoding/" + axis + "/scale/domain")
    if (!expected || domain.length !== 2 || !expected.every((v, i) => domain[i] === v)) {
      fail("UNSUPPORTED_DOMAIN", "/encoding/" + axis + "/scale/domain", "This profile accepts numeric domains derived from complete native line coordinates")
    }
  }
  const domain = !line ? input.encoding.x.scale?.domain : undefined
  if (domain !== undefined) {
    sequence(domain, "/encoding/x/scale/domain")
    if (sort !== null || domain.length !== ranked.length || !domain.every((v, i) => ranked[i].row.category === v)) {
      fail("UNSUPPORTED_DOMAIN", "/encoding/x/scale/domain", "An explicit category domain must list every category in source order with sort null")
    }
  }
  if (line || sort !== null) {
    const direction = (order?.sort ?? sort) === "descending" ? -1 : 1
    ranked.sort((a, b) => a.key < b.key ? -direction : a.key > b.key ? direction : 0)
    if (ranked.some((v, i) => v.i !== i)) {
      losses.push({ code: "READING_ORDER", path: "/encoding", message: "The native table follows the encoded mark order instead of the source array order" })
    }
  }
  if (line && ranked.some((v, i) => i > 0 && v.key === ranked[i - 1].key)) {
    fail("AMBIGUOUS_ORDER", "/encoding/order", "Tied path positions need a distinct explicit order")
  }
  return staticProfile({ version: 3, chart: mark.type, plot: {
    width: Object.hasOwn(input, "width") ? input.width : defaultPlot.width,
    height: Object.hasOwn(input, "height") ? input.height : defaultPlot.height
  }, labels, rows: ranked.map(entry => entry.row) })
}
