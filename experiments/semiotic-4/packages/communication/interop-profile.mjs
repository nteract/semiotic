const bytes = new TextEncoder()
export const maxBytes = 4 * 1024 * 1024
export const maxRows = 50_000
export const defaultPlot = { width: 540, height: 240 }

export class ProfileError extends Error {
  constructor(code, path, message) {
    super(message)
    this.diagnostic = { code, path, message, severity: "error" }
  }
}

export function fail(code, path, message) {
  throw new ProfileError(code, path, message)
}

export function record(value, path, allowed) {
  if (value === null || typeof value !== "object" || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) {
    fail("INVALID_OBJECT", path, "Expected a plain data object")
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (typeof key !== "string" || !descriptor.enumerable || !("value" in descriptor)) {
      fail("INVALID_PROPERTY", path, "Expected named JSON data properties")
    }
    if (allowed && !allowed.includes(key)) {
      fail("UNSUPPORTED_FIELD", path + "/" + pointer(key), "This field is outside the supported transfer profile")
    }
  }
  return value
}

export function pointer(key) {
  return key.replaceAll("~", "~0").replaceAll("/", "~1")
}

export function sequence(rows, path) {
  if (!Array.isArray(rows) || Object.getPrototypeOf(rows) !== Array.prototype || rows.length > maxRows) {
    fail("INVALID_ROWS", path, "Expected an array of at most 50000 rows")
  }
  if (Reflect.ownKeys(rows).length !== rows.length + 1) fail("INVALID_ROW", path, "Expected a dense array of data rows")
  for (let i = 0; i < rows.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(rows, i)
    if (!descriptor || !("value" in descriptor)) fail("INVALID_ROW", path + "/" + i, "Expected a data row")
  }
  return rows
}

export function validText(value, path, id = false) {
  if (typeof value !== "string" || !/\P{White_Space}/u.test(value) ||
      /[\u0000-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff]/u.test(value) ||
      (id ? bytes.encode(value).length > 256 : Array.from(value).length > 120)) {
    fail("INVALID_TEXT", path, id ? "Expected a nonblank source ID of up to 256 UTF-8 bytes" : "Expected a chart label of up to 120 characters")
  }
  return value
}

export function plotSize(plot) {
  record(plot, "/plot", ["width", "height"])
  for (const axis of ["width", "height"]) {
    if (!Number.isFinite(plot[axis]) || plot[axis] <= 0 || plot[axis] > 16384) {
      fail("INVALID_DIMENSION", "/plot/" + axis, "Expected a positive plot dimension at most 16384")
    }
  }
  return { width: plot.width, height: plot.height }
}

export function chartRoles(chart) {
  if (chart === "line") return ["x", "y"]
  if (chart === "bar") return ["category", "value"]
  fail("UNSUPPORTED_CHART", "/chart", "The static authoring profile supports line and bar")
}

export function measure(value, path) {
  if (value === null || Number.isFinite(value)) return value
  fail("INVALID_NUMBER", path, "Expected a finite number or null")
}

export function checkBytes(value) {
  if (value.length > maxBytes || bytes.encode(value).length > maxBytes) {
    fail("INPUT_LIMIT", "", "The static transfer profile has a four MiB input limit")
  }
  return value
}

function wireJSON(value) {
  if (Array.isArray(value)) return "[" + value.map(wireJSON).join(",") + "]"
  if (value !== null && typeof value === "object")
    return "{" + Object.entries(value).map(([key, item]) => JSON.stringify(key) + ":" + wireJSON(item)).join(",") + "}"
  return Object.is(value, -0) ? "-0" : JSON.stringify(value)
}

export function serializeProfile(profile) {
  return checkBytes(wireJSON(profile))
}

export function staticProfile(input) {
  record(input, "", ["version", "chart", "plot", "title", "axes", "seriesLabel", "rows"])
  if (input.version !== 4) fail("UNSUPPORTED_VERSION", "/version", "Expected static wire version 4")
  const roles = chartRoles(input.chart)
  const output = { version: 4, chart: input.chart, plot: plotSize(input.plot) }
  if (Object.hasOwn(input, "title")) output.title = validText(input.title, "/title")
  if (Object.hasOwn(input, "axes")) {
    record(input.axes, "/axes", ["x", "y"])
    output.axes = Object.fromEntries(Object.entries(input.axes).map(([axis, value]) => {
      const path = "/axes/" + axis
      record(value, path, ["label"])
      return [axis, { label: validText(value.label, path + "/label") }]
    }))
  }
  if (Object.hasOwn(input, "seriesLabel")) output.seriesLabel = validText(input.seriesLabel, "/seriesLabel")
  const ids = new Set()
  const categories = new Set()
  output.rows = sequence(input.rows, "/rows").map((row, i) => {
    const path = "/rows/" + i
    record(row, path, ["id", ...roles])
    const id = validText(row.id, path + "/id", true)
    if (ids.has(id)) fail("DUPLICATE_ID", path + "/id", "A source ID must name exactly one row")
    ids.add(id)
    const result = { id }
    for (const role of roles) {
      if (role === "category") {
        const category = validText(row.category, path + "/category")
        if (categories.has(category)) fail("REPEATED_CATEGORY", path + "/category", "This bar profile needs one row per category")
        categories.add(category)
        result.category = category
      } else if (Object.hasOwn(row, role)) {
        result[role] = measure(row[role], path + "/" + role)
      }
    }
    return result
  })
  serializeProfile(output)
  return output
}

export function parseWire(text) {
  if (typeof text !== "string") fail("INVALID_JSON", "", "Expected a JSON text")
  checkBytes(text)
  let result
  try { result = JSON.parse(text) }
  catch { fail("INVALID_JSON", "", "Malformed JSON") }
  // JSON.parse resolves duplicate names before a reviver sees them. The Rust wire rejects duplicates.
  const objects = []
  const versionToken = /\s*4\s*[,}]/y
  let validVersionToken = true
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/gu)) {
    const item = token[0]
    if (item === "{") objects.push(new Set())
    else if (item === "}") objects.pop()
    else if (item.endsWith(":")) {
      const name = JSON.parse(item.slice(0, -1))
      if (objects.at(-1).has(name)) fail("DUPLICATE_FIELD", "", "JSON object names must be unique")
      objects.at(-1).add(name)
      if (objects.length === 1 && name === "version") {
        versionToken.lastIndex = token.index + item.length
        validVersionToken = versionToken.test(text)
      }
    }
  }
  if (!validVersionToken) fail("UNSUPPORTED_VERSION", "/version", "Expected static wire integer token 4")
  return result
}

export function result(from, to, action, allowLoss = false) {
  const provenance = { adapter: "semiotic4/communication", sourceFormat: from, targetFormat: to }
  const lossReport = []
  const diagnostics = []
  try {
    const artifact = action(lossReport, diagnostics)
    if (lossReport.length && !allowLoss) {
      fail("LOSS_REQUIRES_OPT_IN", "/allowLoss", "Set allowLoss to true to accept the listed changes")
    }
    return { status: lossReport.length ? "lossy" : "success", artifact, diagnostics, lossReport, provenance }
  } catch (error) {
    if (!(error instanceof ProfileError)) throw error
    return { status: "refused", diagnostics: [...diagnostics, error.diagnostic], lossReport, provenance }
  }
}
