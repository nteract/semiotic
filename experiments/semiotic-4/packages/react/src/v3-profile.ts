import type { StaticRequest } from "@semiotic-experiment/static-host"

interface CommonProps {
  data: readonly object[]
  title?: string
}
export interface V3LineProps extends CommonProps {
  xAccessor?: string
  yAccessor?: string
  xExtent?: [number, number]
  yExtent?: [number, number]
  xLabel?: string
  yLabel?: string
  curve?: "linear"
  gapStrategy?: "break"
}
export interface V3BarProps extends CommonProps {
  categoryAccessor?: string
  valueAccessor?: string
  valueExtent?: [number, number]
  categoryLabel?: string
  valueLabel?: string
  sort?: false
}
export interface ProfileOptions {
  plot: { width: number, height: number }
  idField?: string
}

export class V3ProfileError extends Error {
  constructor(readonly field: string, detail: string) {
    super(`Unsupported v3 profile input at ${field}: ${detail}`)
    this.name = "V3ProfileError"
  }
}

function fail(field: string, message: string): never {
  throw new V3ProfileError(field, message)
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(field, "expected an object")
  return value as Record<string, unknown>
}

function admittedKeys(obj: object, fields: string[], path: string) {
  for (const key of Object.keys(obj)) {
    if (!fields.includes(key)) fail(path + key, "outside the supported profile")
  }
}

function name(value: unknown, fallback: string, key: string): string {
  if (value === undefined) return fallback
  if (typeof value !== "string" || !value.length) fail(key, "expected a nonempty field name")
  return value
}

function own(row: Record<string, unknown>, key: string) {
  return Object.hasOwn(row, key) ? row[key] : undefined
}

function number(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(field, "expected a finite number")
  return value
}

const utf8 = new TextEncoder()
function text(value: unknown, field: string, id = false): string {
  if (typeof value !== "string" || !/\P{White_Space}/u.test(value) ||
      /[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(value)) fail(field, "expected nonblank printable text")
  if (id ? utf8.encode(value).length > 256 : [...value].length > 120) fail(field, "text exceeds the native limit")
  return value
}

function labels(props: Record<string, unknown>, x: string, y: string) {
  const labels: { title?: string, xLabel?: string, yLabel?: string } = {}
  for (const [from, to] of [["title", "title"], [x, "xLabel"], [y, "yLabel"]] as const) {
    const value = props[from]
    if (value === undefined) continue
    labels[to] = text(value, from)
  }
  return labels
}

// The native scale expands to keep all observations in view. Reject a
// clipping v3 range instead of silently producing a different comparison.
function extent<T>(value: unknown, field: string, rows: readonly T[], read: (row: T) => number | null): [number, number] | undefined {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length !== 2) fail(field, "expected two finite bounds")
  const low = number(value[0], field + "[0]")
  const high = number(value[1], field + "[1]")
  if (low >= high) fail(field, "expected increasing bounds")
  if (field === "valueExtent" && (low > 0 || high < 0)) fail(field, "a bar scale must include zero")
  let seen = false
  for (const row of rows) {
    const v = read(row)
    if (v === null) continue
    if (v < low || v > high) fail(field, "the extent would clip an observation")
    seen = true
  }
  if (!seen) fail(field, "an extent needs a drawable observation")
  return [low, high]
}

/** Convert one flat, single-series v3 chart into a portable static request. */
export function fromV3Chart(component: "LineChart", props: V3LineProps, options: ProfileOptions): StaticRequest
export function fromV3Chart(component: "BarChart", props: V3BarProps, options: ProfileOptions): StaticRequest
export function fromV3Chart(component: string, props: CommonProps, options: ProfileOptions): StaticRequest {
  if (component !== "LineChart" && component !== "BarChart") fail("component", String(component))
  const p = record(props, "props")
  const line = component === "LineChart"
  admittedKeys(p, ["data", "title", ...(line
    ? ["xAccessor", "yAccessor", "xLabel", "yLabel", "curve", "gapStrategy", "xExtent", "yExtent"]
    : ["categoryAccessor", "valueAccessor", "categoryLabel", "valueLabel", "sort", "valueExtent"])], "")
  const opts = record(options, "options")
  admittedKeys(opts, ["plot", "idField"], "options.")
  const size = record(opts.plot, "options.plot")
  admittedKeys(size, ["width", "height"], "options.plot.")
  const width = number(size.width, "options.plot.width")
  const height = number(size.height, "options.plot.height")
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384) {
    fail("options.plot", "expected positive inner dimensions up to 16384 pixels")
  }
  const plot = { width, height }
  const idField = name(opts.idField, "id", "options.idField")
  if (!Array.isArray(p.data)) fail("data", "expected an array of flat rows")
  if (p.data.length > 50000) fail("data", "expected at most 50000 rows")
  const ids = new Set<string>()
  function identity(row: Record<string, unknown>, field: string) {
    const id = text(own(row, idField), field, true)
    if (ids.has(id)) fail(field, "expected a unique string ID")
    ids.add(id)
    return id
  }
  if (line) {
    if (p.curve !== undefined && p.curve !== "linear") fail("curve", "only linear is supported")
    if (p.gapStrategy !== undefined && p.gapStrategy !== "break") fail("gapStrategy", "only break is supported")
    const xField = name(p.xAccessor, "x", "xAccessor")
    const yField = name(p.yAccessor, "y", "yAccessor")
    let previous = -Infinity
    const rows = Array.from(p.data, (datum, i) => {
      const path = `data[${i}]`
      const row = record(datum, path)
      const id = identity(row, path + "." + idField)
      const x = number(own(row, xField), path + "." + xField)
      const value = own(row, yField)
      const y = value == null ? null : number(value, path + "." + yField)
      // v3 orders each continuous segment by x. The native renderer follows
      // author order. Require both orders to agree within the admitted profile.
      if (y !== null && x < previous) fail(path + "." + xField, "expected nondecreasing x within the line segment")
      previous = y === null ? -Infinity : x
      return { id, x, y }
    })
    const xExtent = extent(p.xExtent, "xExtent", rows, r => r.y === null ? null : r.x)
    const yExtent = extent(p.yExtent, "yExtent", rows, r => r.y)
    return { version: 3, chart: "line", plot, labels: labels(p, "xLabel", "yLabel"), rows,
      ...(xExtent && { xExtent }), ...(yExtent && { yExtent }) }
  }
  if (p.sort !== undefined && p.sort !== false) fail("sort", "only insertion order is supported")
  const categoryField = name(p.categoryAccessor, "category", "categoryAccessor")
  const valueField = name(p.valueAccessor, "value", "valueAccessor")
  const categories = new Set<string>()
  const rows = Array.from(p.data, (datum, i) => {
    const path = `data[${i}]`
    const row = record(datum, path)
    const id = identity(row, path + "." + idField)
    const category = text(own(row, categoryField), path + "." + categoryField)
    if (categories.has(category)) {
      fail(path + "." + categoryField, "expected one row per nonempty category")
    }
    categories.add(category)
    return { id, category, value: number(own(row, valueField), path + "." + valueField) }
  })
  const yExtent = extent(p.valueExtent, "valueExtent", rows, r => r.value)
  return { version: 3, chart: "bar", plot, labels: labels(p, "categoryLabel", "valueLabel"), rows, ...(yExtent && { yExtent }) }
}
