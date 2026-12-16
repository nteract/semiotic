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
  lineBy?: string
  colorBy?: string
}
export interface V3ScatterProps extends CommonProps {
  xAccessor?: string
  yAccessor?: string
  xLabel?: string
  yLabel?: string
  pointRadius?: number
  pointOpacity?: number
  colorBy?: string
}
// Keep this data-only subpath usable without the optional scatter peer.
export interface V3ScatterRequest {
  version: 2
  idType: "string"
  plot: ProfileOptions["plot"]
  capacity: number
  labels: { title?: string; xLabel?: string; yLabel?: string }
  points: { radius: number; opacity: number; colors?: Record<string, string> }
  theme?: "semiotic"
  commands: [{ op: "replace"; expectedRevision: 0; rows: Array<{ id: string; x: number; y: number; category?: string }> }]
}
export interface SeriesOptions extends ProfileOptions {
  /** Fix palette positions across independently filtered or refreshed snapshots. */
  series?: readonly string[]
}
export interface V3BarProps extends CommonProps {
  categoryAccessor?: string
  valueAccessor?: string
  valueExtent?: [number, number]
  categoryLabel?: string
  valueLabel?: string
  sort?: boolean | "asc" | "desc" | "auto"
  orientation?: "horizontal" | "vertical"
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
    if (!fields.includes(key)) {
      const hint = key === "width" || key === "height" ? "use options.plot for the inner dimensions"
        : typeof Object.getOwnPropertyDescriptor(obj, key)?.value === "function" ? "keep callbacks on the host and materialize accessor fields before conversion"
        : "outside the supported profile"
      fail(path + key, hint)
    }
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

function input(p: Record<string, unknown>, options: ProfileOptions, optional: string[] = []) {
  const opts = record(options, "options")
  admittedKeys(opts, ["plot", "idField", ...optional], "options.")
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
  return { plot, idField, identity, data: p.data as unknown[] }
}

function seriesKeys(value: unknown, grouped: boolean) {
  if (value !== undefined && (!grouped || !Array.isArray(value) || !value.length || value.length > 32))
    fail("options.series", "expected 1 to 32 distinct names for grouped data")
  const keys = new Set<string>()
  function add(name: unknown, field: string, declared = false) {
    const key = text(name, field)
    if (declared && keys.has(key)) fail(field, "duplicate series")
    if (!declared && value !== undefined && !keys.has(key)) fail(field, "series missing from options.series")
    keys.add(key)
    if (keys.size > 32) fail(field, "at most 32 series")
    return key
  }
  if (Array.isArray(value)) Array.from(value, (key, i) => add(key, `options.series[${i}]`, true))
  return { keys, add }
}

function coordinate(value: unknown, field: string) {
  return number(value instanceof Date ? value.getTime() : value, field)
}

/** Convert portable v3 data into the request accepted by each chart owner. */
export function fromV3Chart(component: "LineChart", props: V3LineProps, options: SeriesOptions): StaticRequest
export function fromV3Chart(component: "BarChart", props: V3BarProps, options: ProfileOptions): StaticRequest
export function fromV3Chart(component: "Scatterplot", props: V3ScatterProps, options: SeriesOptions): V3ScatterRequest
export function fromV3Chart(component: "GroupedBarChart", props: V3GroupedBarProps, options: MatrixOptions): MatrixRequest
export function fromV3Chart(component: "StackedBarChart", props: V3StackedBarProps, options: MatrixOptions): MatrixRequest
export function fromV3Chart(component: string, props: CommonProps, options: SeriesOptions): StaticRequest | MatrixRequest | V3ScatterRequest {
  if (component === "GroupedBarChart") return prepareV3Bars(component, props as V3GroupedBarProps, options).request
  if (component === "StackedBarChart") return prepareV3Bars(component, props as V3StackedBarProps, options).request
  if (component !== "LineChart" && component !== "BarChart" && component !== "Scatterplot") fail("component", String(component))
  const p = record(props, "props")
  const line = component === "LineChart"
  const scatter = component === "Scatterplot"
  const xy = ["xAccessor", "yAccessor", "xLabel", "yLabel", "colorBy"]
  admittedKeys(p, ["data", "title", ...(line
    ? [...xy, "lineBy", "curve", "gapStrategy", "xExtent", "yExtent"]
    : scatter ? [...xy, "pointRadius", "pointOpacity"]
    : ["categoryAccessor", "valueAccessor", "categoryLabel", "valueLabel", "sort", "orientation", "valueExtent"])], "")
  const { plot, data, idField, identity } = input(p, options, line || scatter ? ["series"] : [])
  if (scatter) {
    const xField = name(p.xAccessor, "x", "xAccessor")
    const yField = name(p.yAccessor, "y", "yAccessor")
    const field = p.colorBy === undefined ? undefined : name(p.colorBy, "", "colorBy")
    const series = seriesKeys(options.series, !!field)
    const radius = p.pointRadius === undefined ? 5 : number(p.pointRadius, "pointRadius")
    const opacity = p.pointOpacity === undefined ? 0.8 : number(p.pointOpacity, "pointOpacity")
    if (radius <= 0 || radius > 32767) fail("pointRadius", "expected a positive radius up to 32767")
    if (opacity < 0 || opacity > 1) fail("pointOpacity", "expected a number between 0 and 1")
    const rows = Array.from(data, (datum, i) => {
      const path = `data[${i}]`
      const row = record(datum, path)
      const id = identity(row, path + "." + idField)
      const x = coordinate(own(row, xField), path + "." + xField)
      const y = number(own(row, yField), path + "." + yField)
      return { id, x, y, ...(field && { category: series.add(own(row, field), path + "." + field) }) }
    })
    const colors = Object.fromEntries([...series.keys].map((key, index) => [key, "var(--semiotic-category-" + (index % 10 + 1) + ")"]))
    return { version: 2, plot, idType: "string", capacity: Math.max(1, rows.length),
      labels: labels(p, "xLabel", "yLabel"), points: { radius, opacity, ...(field && { colors }) },
      ...(field && { theme: "semiotic" as const }), commands: [{ op: "replace", expectedRevision: 0, rows }] }
  }
  if (line) {
    if (p.curve !== undefined && p.curve !== "linear") fail("curve", "only linear is supported")
    if (p.gapStrategy !== undefined && p.gapStrategy !== "break") fail("gapStrategy", "only break is supported")
    const xField = name(p.xAccessor, "x", "xAccessor")
    const yField = name(p.yAccessor, "y", "yAccessor")
    const color = p.colorBy === undefined ? undefined : name(p.colorBy, "", "colorBy")
    const field = p.lineBy === undefined ? undefined : name(p.lineBy, "", "lineBy")
    if (color && !field) fail("colorBy", "color alone does not split a v3 path. Omit colorBy for one line or set lineBy explicitly for separate lines")
    if (color && color !== field) fail("colorBy", "use the line grouping field for color")
    const series = seriesKeys(options.series, !!field)
    const rows = Array.from(data, (datum, i) => {
      const path = `data[${i}]`
      const row = record(datum, path)
      const id = identity(row, path + "." + idField)
      const x = coordinate(own(row, xField), path + "." + xField)
      const value = own(row, yField)
      const y = value == null ? null : number(value, path + "." + yField)
      return { id, x, y, ...(field && { series: series.add(own(row, field), path + "." + field) }) }
    })
    const xExtent = extent(p.xExtent, "xExtent", rows, r => r.y === null ? null : r.x)
    const yExtent = extent(p.yExtent, "yExtent", rows, r => r.y)
    return { version: 3, chart: "line", sort: "x", plot, labels: labels(p, "xLabel", "yLabel"), rows,
      ...(series.keys.size && { series: [...series.keys] }), ...(xExtent && { xExtent }), ...(yExtent && { yExtent }) }
  }
  if (p.orientation !== undefined && p.orientation !== "vertical" && p.orientation !== "horizontal") {
    fail("orientation", "expected vertical or horizontal")
  }
  if (p.sort !== undefined && typeof p.sort !== "boolean" &&
      p.sort !== "asc" && p.sort !== "desc" && p.sort !== "auto") {
    fail("sort", "expected a boolean, asc, desc or auto. For a custom comparator, pre-order the rows and set sort to false")
  }
  // V3 resolves static category order by sum of absolute values, even
  // for signed changes. Repeated categories still require explicit aggregation.
  const sort: "magnitude-asc" | "magnitude-desc" | undefined = p.sort === "asc" ? "magnitude-asc" : p.sort ? "magnitude-desc" : undefined
  const categoryField = name(p.categoryAccessor, "category", "categoryAccessor")
  const valueField = name(p.valueAccessor, "value", "valueAccessor")
  const categories = new Set<string>()
  const rows = Array.from(data, (datum, i) => {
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
  const range = extent(p.valueExtent, "valueExtent", rows, r => r.value)
  const base = { version: 3, chart: "bar", plot, rows, ...(sort && { sort }) } as const
  return p.orientation === "horizontal"
    ? { ...base, orientation: "horizontal", labels: labels(p, "valueLabel", "categoryLabel"), ...(range && { xExtent: range }) }
    : { ...base, labels: labels(p, "categoryLabel", "valueLabel"), ...(range && { yExtent: range }) }
}

export type BarReduction = "sum" | "mean" | "count"
type MatrixProps = CommonProps & Pick<V3BarProps, "categoryAccessor" | "valueAccessor" | "orientation">
export interface V3GroupedBarProps extends MatrixProps { groupBy: string }
export interface V3StackedBarProps extends MatrixProps { stackBy: string; normalize?: boolean }
export interface MatrixOptions extends SeriesOptions {
  aggregate?: BarReduction
  /** Only use when an absent combination is known to mean zero. */
  emptyCell?: "zero"
}
type MatrixChart = "GroupedBarChart" | "StackedBarChart"
interface MatrixRequest {
  version: 1
  chart: "grouped-bar" | "stacked-bar"
  theme: "semiotic"
  plot: ProfileOptions["plot"]
  title?: string
  data: {
    series: string[]
    rows: Array<{ id: string; values: number[] }>
    orientation?: "horizontal" | "vertical"
    normalize?: boolean
  }
}
export interface BarSource {
  markId: string
  category: string
  series?: string
  sourceIds: string[]
  value: number
  /** Sum of absolute cell values in the category when normalization is on. */
  denominator?: number
}

/** Resolve repeated observations explicitly and keep an auditable join to the source. */
export function prepareV3Bars(component: "BarChart", props: V3BarProps, options: ProfileOptions & { aggregate: BarReduction }): { request: StaticRequest; sources: BarSource[] }
export function prepareV3Bars(component: "GroupedBarChart", props: V3GroupedBarProps, options: MatrixOptions): { request: MatrixRequest; sources: BarSource[] }
export function prepareV3Bars(component: "StackedBarChart", props: V3StackedBarProps, options: MatrixOptions): { request: MatrixRequest; sources: BarSource[] }
export function prepareV3Bars(component: MatrixChart | "BarChart", props: MatrixProps, options: MatrixOptions) {
  const single = component === "BarChart"
  const stacked = component === "StackedBarChart"
  if (!single && !stacked && component !== "GroupedBarChart") fail("component", String(component))
  const p = record(props, "props")
  const split = stacked ? "stackBy" : "groupBy"
  admittedKeys(p, ["data", "title", "categoryAccessor", "valueAccessor", "orientation",
    ...(single ? ["categoryLabel", "valueLabel", "sort", "valueExtent"] : stacked ? [split, "normalize"] : [split])], "")
  const { data, plot, identity, idField } = input(p, options, single ? ["aggregate"] : ["aggregate", "series", "emptyCell"])
  const { aggregate, emptyCell } = options
  if ((single || aggregate !== undefined) && aggregate !== "sum" && aggregate !== "mean" && aggregate !== "count")
    fail("options.aggregate", "choose sum, mean or count")
  if (emptyCell !== undefined && emptyCell !== "zero") fail("options.emptyCell", "only explicit zero filling is supported")
  if (p.orientation !== undefined && p.orientation !== "vertical" && p.orientation !== "horizontal")
    fail("orientation", "expected vertical or horizontal")
  if (p.normalize !== undefined && typeof p.normalize !== "boolean") fail("normalize", "expected a boolean")
  const categoryField = name(p.categoryAccessor, "category", "categoryAccessor")
  const valueField = name(p.valueAccessor, "value", "valueAccessor")
  if (!single && p[split] === undefined) fail(split, "supply a series field")
  const field = single ? undefined : name(p[split], "", split)
  const series = seriesKeys(options.series, !single)
  type Cell = { ids: string[]; sum: number; correction: number }
  const groups = new Map<string, Map<string, Cell>>()
  for (const [i, datum] of data.entries()) {
    const path = `data[${i}]`
    const row = record(datum, path)
    const id = identity(row, path + "." + idField)
    const category = text(own(row, categoryField), path + "." + categoryField)
    const key = field ? series.add(own(row, field), path + "." + field) : ""
    if (utf8.encode(category).length > 256 || utf8.encode(key).length > 256)
      fail(path, "category and series IDs must each fit in 256 UTF-8 bytes")
    const value = aggregate === "count" ? 1 : number(own(row, valueField), path + "." + valueField)
    const group = groups.get(category) ?? new Map<string, Cell>()
    const cell = group.get(key) ?? { ids: [], sum: 0, correction: 0 }
    if (cell.ids.length && !aggregate) fail(path, "repeated category and series. Choose options.aggregate")
    cell.ids.push(id)
    // Compensate for cancellation when a large sale and refund nearly balance.
    const total = cell.sum + value
    cell.correction += Math.abs(cell.sum) >= Math.abs(value) ? (cell.sum - total) + value : (value - total) + cell.sum
    cell.sum = total
    group.set(key, cell)
    groups.set(category, group)
  }
  const columns = single ? [""] : [...series.keys]
  if (columns.some(key => utf8.encode(key).length > 256)) fail("options.series", "series IDs must fit in 256 UTF-8 bytes")
  if (!single && (!columns.length || groups.size > 4096 || groups.size * columns.length > 65536 || plot.width < 1 || plot.height < 1))
    fail("data", "matrix needs series, a plot at least one pixel wide and high, at most 4096 categories and 65536 cells")
  const sources: BarSource[] = []
  const rows = Array.from(groups, ([category, cells]) => {
    const first = sources.length
    const values = columns.map(key => {
      const cell = cells.get(key)
      if (!cell && emptyCell !== "zero") fail("data", "missing " + category + " / " + key + ". Supply a reading or explicitly set emptyCell to zero")
      const value = cell ? (cell.sum + cell.correction) / (aggregate === "mean" ? cell.ids.length : 1) : 0
      if (!Number.isFinite(value) || (!single && Math.abs(value) > 1e100)) fail("data", "aggregate outside chart range")
      sources.push({ category, ...(key && { series: key }), sourceIds: cell?.ids ?? [], value,
        markId: single ? category : JSON.stringify(["bar", [category, key]]) })
      return value
    })
    if (p.normalize) {
      const denominator = values.reduce((total, v) => total + Math.abs(v), 0)
      for (let j = first; j < sources.length; j++) sources[j].denominator = denominator
    }
    return { id: category, values }
  })
  if (single) {
    const { categoryAccessor, valueAccessor, ...settings } = props
    const request = fromV3Chart("BarChart", { ...settings,
      data: rows.map(({ id, values }) => ({ id, category: id, value: values[0] })) }, { plot })
    return { request, sources }
  }
  const request: MatrixRequest = { version: 1, theme: "semiotic", chart: stacked ? "stacked-bar" : "grouped-bar", plot,
    ...(p.title !== undefined && { title: text(p.title, "title") }),
    data: { series: columns, rows, ...(p.orientation && { orientation: p.orientation }),
      ...(p.normalize !== undefined && { normalize: p.normalize }) } }
  return { request, sources }
}
