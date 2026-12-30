import type { BarContributionTrace, MatrixBarTrace, StaticRequest, StaticLineLabel, StaticBarLabel } from "@semiotic-experiment/static-host"

interface CommonProps {
  /** Released outer dimensions. Omit options.plot to use these layout defaults. */
  width?: number
  height?: number
  margin?: "auto" | number | Partial<Record<"top" | "right" | "bottom" | "left", number>>
  showLegend?: boolean
  data: readonly object[]
  title?: string
}
type V3Label = { type: "label"; id?: string; label: string; dx?: number; dy?: number }
export interface V3LineProps extends CommonProps {
  pointIdAccessor?: string
  annotations?: readonly (V3Label & ({ pointId: string } | { x: number; y: number }))[]
  xAccessor?: string
  yAccessor?: string
  xExtent?: [number, number]
  yExtent?: [number, number]
  xLabel?: string
  yLabel?: string
  curve?: Extract<StaticRequest, { chart: "line" }>["curve"]
  directLabel?: boolean | { position?: "start" | "end"; fontSize?: number }
  fillArea?: boolean | readonly string[]
  areaOpacity?: number
  gapStrategy?: "break" | "interpolate" | "zero"
  lineBy?: string
  colorBy?: string
}
const symbolSequence = ["circle", "triangle", "diamond", "star", "square", "chevron", "cross", "wye"] as const
type SymbolName = typeof symbolSequence[number]
export interface V3ScatterProps extends CommonProps {
  symbolBy?: string
  symbolMap?: Record<string, SymbolName>
  xAccessor?: string
  yAccessor?: string
  xLabel?: string
  yLabel?: string
  pointRadius?: number
  sizeBy?: string
  sizeRange?: [number, number]
  pointOpacity?: number
  colorBy?: string
}
export interface ScatterOptions extends SeriesOptions {
  /** Pin the size comparison across independent snapshots. */
  sizeDomain?: [number, number]
  sizeScale?: "radius" | "area"
  sizeLabel?: string
}
interface SizeEncoding {
  domain: [number, number]
  range: [number, number]
  scale: "radius" | "area"
  label: string
}
// Keep this data-only subpath usable without the optional scatter peer.
export interface V3ScatterRequest {
  version: 3
  idType: "string"
  plot: NonNullable<ProfileOptions["plot"]>
  legend?: boolean
  capacity: number
  title?: string
  axes?: { x?: { label?: string }; y?: { label?: string } }
  points: { opacity: number; colors?: Record<string, string> } & (
    | { radius: number; size?: never }
    | { size: SizeEncoding; radius?: never }
  )
  theme?: "semiotic"
  commands: [{ op: "replace"; expectedRevision: 0; rows: Array<{ id: string; x: number; y: number; category?: string; symbol?: SymbolName; size?: number | null }> }]
}
export interface SeriesOptions extends ProfileOptions {
  /** Fix palette positions across independently filtered or refreshed snapshots. */
  series?: readonly string[]
}
export interface V3BarProps extends CommonProps {
  annotations?: readonly (V3Label & ({ pointId: string } | { category: string; value: number }))[]
  categoryAccessor?: string
  valueAccessor?: string
  valueExtent?: [number, number]
  categoryLabel?: string
  valueLabel?: string
  sort?: boolean | "asc" | "desc" | "auto"
  orientation?: "horizontal" | "vertical"
}
export interface ProfileOptions {
  /** Explicit inner size, for example from v3 render evidence. */
  plot?: { width: number, height: number }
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
      const hint = key === "legendPosition"
          ? "use the default right legend or copy the released evidence.plot dimensions to options.plot"
        : key === "animate" ? "set animation on the host. For travelDuration, use transition.travel with steps of { upTo, durationMs }"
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

// Preserve direct coordinates when the old chart also named a point.
function notes(input: unknown, line: true): { annotations?: StaticLineLabel[] }
function notes(input: unknown, line: false): { annotations?: StaticBarLabel[] }
function notes(input: unknown, line: boolean): { annotations?: (StaticLineLabel | StaticBarLabel)[] } {
  if (input === undefined) return {}
  if (!Array.isArray(input) || input.length > 32) fail("annotations", "supply up to 32 fixed labels or keep other annotations on the browser host")
  const ids = new Set<string>()
  return { annotations: Array.from(input, (value, i) => {
    const path = `annotations[${i}].`
    const a = record(value, path.slice(0, -1))
    const axes = line ? ["x", "y"] : ["category", "value"]
    if (a.type !== "label") fail(path + "type", "use label for a portable note or keep this annotation on the browser host")
    for (const key of Object.keys(a))
      if (!["type", "id", "label", "dx", "dy", "pointId", ...axes].includes(key))
        fail(path + key, "remove this field for export or use the mounted annotation API")
    const id = a.id === undefined ? "annotation-" + i : text(a.id, path + "id", true)
    if (ids.has(id)) fail(path + "id", "supply a unique annotation ID")
    ids.add(id)
    function offset(key: "dx" | "dy") {
      const n = a[key] === undefined ? 0 : number(a[key], path + key)
      if (Math.abs(n) > 16384) fail(path + key, "use a pixel offset between -16384 and 16384")
      return n
    }
    const note = { id, type: "label", placement: "fixed", noWrap: true, label: text(a.label, path + "label"),
      dx: offset("dx"), dy: offset("dy") } as const
    if (!axes.some(key => a[key] !== undefined)) {
      if (a.pointId === undefined) fail(path + "pointId", "supply a string mark ID or both " + axes.join(" and "))
      return { ...note, pointId: text(a.pointId, path + "pointId", true) }
    }
    return line ? { ...note, x: number(a.x, path + "x"), y: number(a.y, path + "y") }
      : { ...note, category: text(a.category, path + "category"), value: number(a.value, path + "value") }
  }) }
}

/** The words around the plot and the limits of its axes. A part the chart does not state is left out. */
function furniture(props: Record<string, unknown>, x: string, y: string, extents: { x?: [number, number]; y?: [number, number] } = {}) {
  const title = props.title === undefined ? undefined : text(props.title, "title")
  const axes: { x?: { label?: string; extent?: [number, number] }; y?: { label?: string; extent?: [number, number] } } = {}
  for (const [key, field] of [["x", x], ["y", y]] as const) {
    const label = props[field] === undefined ? undefined : text(props[field], field)
    const extent = extents[key]
    if (label !== undefined || extent) axes[key] = { ...(label !== undefined && { label }), ...(extent && { extent }) }
  }
  return { ...(title !== undefined && { title }), ...((axes.x || axes.y) && { axes }) }
}

// The native scale expands to keep all observations in view. Reject a
// clipping v3 range instead of silently producing a different comparison.
function extent<T>(value: unknown, field: string, rows: readonly T[], read: (row: T) => number | null, includeZero = field === "valueExtent"): [number, number] | undefined {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length !== 2) fail(field, "expected two finite bounds")
  const low = number(value[0], field + "[0]")
  const high = number(value[1], field + "[1]")
  if (low >= high) fail(field, "expected increasing bounds")
  if (includeZero && (low > 0 || high < 0)) fail(field, "a bar scale must include zero")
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

const layoutFields = ["width", "height", "margin", "showLegend"]

/** The v3 primary chart profile, with a right-hand categorical legend.
 * The v4 renderer measures its own outer box around the resulting plot. */
function releasedPlot(p: Record<string, unknown>, data: unknown[], group: unknown) {
  const outer = p.width === undefined ? 600 : number(p.width, "width")
  const height = p.height === undefined ? 400 : number(p.height, "height")
  if (outer <= 0) fail("width", "expected a positive chart width")
  if (height <= 0) fail("height", "expected a positive chart height")
  const margin = { top: 50, right: 40, bottom: 60, left: 70 }
  if (p.margin !== undefined && p.margin !== "auto") {
    const sides = Object.keys(margin) as (keyof typeof margin)[]
    const stated = typeof p.margin === "number" ? undefined : record(p.margin, "margin")
    if (stated) admittedKeys(stated, sides, "margin.")
    for (const side of sides) {
      if (stated && own(stated, side) === undefined) continue
      const path = stated ? "margin." + side : "margin"
      const pixels = number(stated ? stated[side] : p.margin, path)
      if (pixels < 0) fail(path, "expected a nonnegative margin")
      margin[side] = pixels
    }
  }
  // The released renderer reserves these minima even with numeric margins.
  if (p.title) margin.top = Math.max(margin.top, 36)
  const bottomLabel = p.orientation === "horizontal" ? p.valueLabel : p.xLabel ?? p.categoryLabel
  if (bottomLabel) margin.bottom = Math.max(margin.bottom, 40)
  if (typeof group === "string" && p.showLegend !== false) {
    const keys = new Set<string>()
    for (const row of data) {
      if (!row || typeof row !== "object" || !Object.hasOwn(row, group)) continue
      const value = (row as Record<string, unknown>)[group]
      if (typeof value === "string") keys.add(value)
    }
    if (keys.size) {
      // V3 fitSideLegend for one unnamed categorical group. The 45px
      // includes the group's top offset and the space around its rows.
      const rows = Math.max(1, Math.floor((height - margin.top - 45) / 22))
      const cap = Math.max(100, Math.floor(outer * 0.3))
      let natural = 0
      for (const key of keys) natural = Math.max(natural, 22 + key.length * 7)
      const columnsFor = (width: number) => Math.min(Math.ceil(keys.size / rows),
        Math.max(1, Math.floor((cap + 10) / (Math.min(width, 64) + 10))))
      let columns = columnsFor(natural)
      if (columns * rows < keys.size) {
        natural = Math.max(natural, ("+" + keys.size + " more").length * 7)
        columns = columnsFor(natural)
      }
      const gap = (columns - 1) * 10
      const column = Math.min(natural, Math.floor((cap - gap) / columns))
      const reservation = Math.max(100, columns * column + gap) + 13
      // V3 clampLegendReservation preserves 8px of plot when the original margins allow it.
      margin.right = Math.max(margin.right, Math.min(reservation, outer - margin.left - 8))
    }
  }
  if (p.directLabel && typeof p.lineBy === "string" && typeof p.margin !== "number") {
    const config = p.directLabel === true ? {} : record(p.directLabel, "directLabel")
    const side = config.position === "start" ? "left" : "right"
    if (p.margin === undefined || p.margin === "auto" || own(record(p.margin, "margin"), side) === undefined) {
      const size = config.fontSize === undefined ? 11 : number(config.fontSize, "directLabel.fontSize")
      const y = name(p.yAccessor, "y", "yAccessor")
      // Only series with a drawable endpoint contribute to V3's automatic margin.
      const labels = new Set<string>()
      for (const datum of data) {
        if (!datum || typeof datum !== "object") continue
        const row = datum as Record<string, unknown>
        const label = own(row, p.lineBy)
        if (typeof label === "string" && (own(row, y) != null || p.gapStrategy === "zero")) labels.add(label)
      }
      for (const label of labels) margin[side] = Math.max(margin[side], Array.from(label).length * size * 0.65 + 10)
    }
  }
  // V3 keeps a one-pixel plot even when the original margins exhaust a dimension.
  return {
    width: Math.max(1, outer - margin.left - margin.right),
    height: Math.max(1, height - margin.top - margin.bottom)
  }
}

function input(p: Record<string, unknown>, options: ProfileOptions, optional: string[] = []) {
  if (p.directLabel && p.showLegend === undefined) p = { ...p, showLegend: false }
  const opts = record(options, "options")
  admittedKeys(opts, ["plot", "idField", ...optional], "options.")
  if (!Array.isArray(p.data)) fail("data", "expected an array of flat rows")
  if (p.data.length > 50000) fail("data", "expected at most 50000 rows")
  if (p.showLegend !== undefined && typeof p.showLegend !== "boolean") fail("showLegend", "expected a boolean")
  const group = p.lineBy ?? p.colorBy ?? p.groupBy ?? p.stackBy
  const auto = opts.plot === undefined
  if (!auto) {
    for (const field of ["width", "height", "margin"]) if (p[field] !== undefined)
      fail(field, "choose outer dimensions and margins or use options.plot from evidence.plot")
  }
  const legend = p.showLegend === undefined && !auto ? {} : { legend: p.showLegend ?? (group !== undefined) }
  const size = auto ? releasedPlot(p, p.data, group) : record(opts.plot, "options.plot")
  admittedKeys(size, ["width", "height"], "options.plot.")
  const width = number(size.width, "options.plot.width")
  const height = number(size.height, "options.plot.height")
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384) {
    fail("options.plot", "expected positive inner dimensions up to 16384 pixels")
  }
  const plot = { width, height }
  const idField = opts.idField === undefined && p.pointIdAccessor !== undefined
    ? name(p.pointIdAccessor, "id", "pointIdAccessor") : name(opts.idField, "id", "options.idField")
  const ids = new Set<string>()
  function identity(row: Record<string, unknown>, field: string) {
    const id = text(own(row, idField), field, true)
    if (ids.has(id)) fail(field, "expected a unique string ID")
    ids.add(id)
    return id
  }
  return { plot, legend, idField, identity, data: p.data as unknown[] }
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

function sizeEncoding(p: Record<string, unknown>, options: ScatterOptions, field: string | undefined,
    rows: { size?: number | null }[], radius: number): { size: SizeEncoding } | { radius: number } {
  if (!field) {
    if (p.sizeRange !== undefined) fail("sizeRange", "supply a sizeBy field")
    for (const key of ["sizeScale", "sizeDomain", "sizeLabel"] as const)
      if (options[key] !== undefined) fail("options." + key, "supply a sizeBy field")
    return { radius }
  }
  if (p.pointRadius !== undefined) fail("pointRadius", "use sizeRange with sizeBy and omit pointRadius")
  const range = p.sizeRange === undefined ? [3, 15] : p.sizeRange
  if (!Array.isArray(range) || range.length !== 2) fail("sizeRange", "supply two radii")
  const a = number(range[0], "sizeRange[0]")
  const b = number(range[1], "sizeRange[1]")
  if (a < 0.5 || a >= b || b > 32) fail("sizeRange", "use increasing radii between 0.5 and 32 pixels")
  const scale = options.sizeScale === undefined ? "radius" : options.sizeScale
  if (scale !== "area" && scale !== "radius") fail("options.sizeScale", "choose radius or area")
  const label = options.sizeLabel === undefined ? text(field, "sizeBy") : text(options.sizeLabel, "options.sizeLabel")
  let low = Infinity, high = -Infinity
  for (const { size } of rows) if (size != null) {
    low = Math.min(low, size)
    high = Math.max(high, size)
  }
  if (options.sizeDomain !== undefined) {
    const domain = options.sizeDomain
    if (!Array.isArray(domain) || domain.length !== 2) fail("options.sizeDomain", "supply two bounds")
    const min = number(domain[0], "options.sizeDomain[0]")
    const max = number(domain[1], "options.sizeDomain[1]")
    if (min < 0 || min > max || min > low || max < high)
      fail("options.sizeDomain", "provide ordered nonnegative bounds containing every size")
    low = min
    high = max
  }
  if (!Number.isFinite(low)) fail("sizeBy", "provide a measured size or supply options.sizeDomain")
  return { size: { domain: [low, high], range: [a, b], label, scale } }
}

type ConvertedChart<K extends "line" | "bar"> = Extract<StaticRequest, { chart: K }> & {
  plot: NonNullable<ProfileOptions["plot"]>
}

/** Convert portable v3 data into the request accepted by each chart owner. */
/** Semiotic 3 sorts each run between gaps by itself, so a reading that arrives after a gap stays after
 * it. `sort: "x"` places it in time. Where the two differ, return the rows in the released order. */
function v3Order<T extends { x: number; y: number | null; series?: string }>(rows: T[]): T[] | undefined {
  const groups = new Map<string | undefined, T[]>()
  for (const row of rows) {
    const group = groups.get(row.series)
    if (group) group.push(row)
    else groups.set(row.series, [row])
  }
  let differs = false
  const ordered = [...groups.values()].flatMap(group => {
    const released: T[] = []
    let run: T[] = []
    const close = () => { released.push(...run.sort((a, b) => a.x - b.x)); run = [] }
    for (const row of group) {
      if (row.y === null) { close(); released.push(row) }
      else run.push(row)
    }
    close()
    if (released.some((row, i) => i > 0 && row.x < released[i - 1].x)) differs = true
    return released
  })
  return differs ? ordered : undefined
}

export interface V3PathProps extends CommonProps {
  xAccessor?: string
  yAccessor?: string
  orderAccessor?: string
}
export interface V3SampleProps extends CommonProps {
  categoryAccessor?: string
  valueAccessor?: string
  valueExtent?: [number, number]
  orientation?: "horizontal" | "vertical"
}
export interface V3HistogramProps extends CommonProps { valueAccessor?: string; bins?: number }
export interface V3HeatmapProps extends CommonProps { xAccessor?: string; yAccessor?: string; valueAccessor?: string }

// Preserve readings in native requests. The migration package never imports
// a renderer. Keep the host's axis, bin and sample policies explicit.
function convertReadings(component: "ConnectedScatterplot" | "BoxPlot" | "ViolinPlot" | "Histogram" | "Heatmap",
    props: CommonProps, options: ProfileOptions) {
  const p = record(props, "props")
  const fields = component === "ConnectedScatterplot" ? ["xAccessor", "yAccessor", "orderAccessor"]
    : component === "Heatmap" ? ["xAccessor", "yAccessor", "valueAccessor"]
    : component === "Histogram" ? ["valueAccessor", "bins"]
    : ["categoryAccessor", "valueAccessor", "orientation", "valueExtent"]
  admittedKeys(p, [...layoutFields, "data", "title", ...fields], "")
  for (const key of fields) if (key.endsWith("Accessor")) name(p[key], "", key)
  if (p.showLegend) fail("showLegend", "set a legend on the target view after conversion")
  const { plot, data, identity, idField } = input(p, options)
  const title = p.title === undefined ? {} : { title: text(p.title, "title") }
  const rows = Array.from(data, (item, i) => {
    const path = "data[" + i + "]"
    const row = record(item, path)
    const id = identity(row, path + "." + idField)
    function field(key: "x" | "y" | "value" | "category" | "order") {
      const column = name(p[key + "Accessor"], key, key + "Accessor")
      return { value: own(row, column), field: path + "." + column }
    }
    function read(key: "x" | "y" | "value" | "order") {
      const cell = field(key)
      return key === "order" ? coordinate(cell.value, cell.field) : number(cell.value, cell.field)
    }
    return { id, field, read }
  })
  if (component === "ConnectedScatterplot") {
    const path = rows.map(({ id, read }, i) => ({
      id, x: read("x"), y: read("y"), order: p.orderAccessor === undefined ? i : read("order")
    }))
    path.sort((a, b) => a.order - b.order)
    return { version: 4 as const, chart: "connected-scatterplot" as const, plot, ...title,
      rows: path.map(({ id, x, y }) => ({ id, x, y })) }
  }
  if (component === "Histogram") {
    const bins = p.bins === undefined ? 25 : number(p.bins, "bins")
    if (!Number.isInteger(bins) || bins < 1 || bins > 1_000_000) fail("bins", "expected 1 to 1000000 equal bins")
    const chart = "histogram" as const
    const samples = rows.map(({ id, field, read }) => {
      if (field("category").value != null) fail("categoryAccessor", "choose how to group the distributions before binning")
      return { id, x: read("value") }
    })
    // A v3 histogram partitions the observed extent and includes its maximum.
    // V4 automatic grids round to powers of two and fixed numeric grids exclude
    // the last endpoint. Materialize the original classes once per snapshot.
    const values = samples.map(sample => sample.x)
    const min = values.length ? Math.min(...values) : 0
    const max = values.length ? Math.max(...values) : 0
    const step = min === max ? 1 : (max - min) / bins
    if (!Number.isFinite(step) || step <= 0) fail("bins", "the extent needs a representable bin width")
    const categories = Array.from({ length: bins }, (_, i) => {
      const left = min + i * step
      const last = i === bins - 1 && min !== max
      const right = last ? max : min + (i + 1) * step
      if (!(right > left) || !Number.isFinite(right)) fail("bins", "adjacent bin boundaries must be distinct")
      return "[" + left + ", " + right + (last ? "]" : ")")
    })
    const x = { categories }
    const binned = samples.map(({ id, x }) => {
      const index = Math.min(Math.floor((x - min) / step), bins - 1)
      return { id, x: categories[index] }
    })
    const source = { chart, x, idField: "id", data: binned }
    const view = { chart, x, plot, ...title }
    if (utf8.encode(JSON.stringify({ source, view })).length > 16 * 1024 * 1024)
      fail("bins", "choose fewer bins to fit the native request size")
    return { source, view }
  }
  if (component === "Heatmap") {
    const seen = new Set<string>()
    const cells = rows.map(({ id, read }, i) => {
      const x = read("x"), y = read("y"), value = read("value")
      const key = JSON.stringify([x, y])
      if (seen.has(key)) fail("data[" + i + "]", "choose a reduction for repeated heatmap cells")
      seen.add(key)
      return { id, x: String(x), y: String(y), value }
    })
    const axis = (key: "x" | "y") => {
      const categories = [...new Set(cells.map(cell => cell[key]))].sort((a, b) => Number(a) - Number(b))
      if (!categories.length) fail("data", "a heatmap needs observations to determine the axes")
      const start = Number(categories[0])
      const step = categories.length === 1 ? 0 : (Number(categories.at(-1)) - start) / (categories.length - 1)
      if (!Number.isFinite(step) || categories.some((v, i) => Math.abs(Number(v) - (start + i * step)) >
        Number.EPSILON * Math.max(Math.abs(start), Math.abs(Number(v)), step * i) * 4))
        fail(key + "Accessor", "supply a regular grid or choose explicit bin boundaries")
      return { categories }
    }
    const grid = { chart: "heatmap" as const, aggregation: "sum" as const, x: axis("x"), y: axis("y") }
    if (grid.x.categories.length * grid.y.categories.length > 1_000_000) fail("data", "grid exceeds the cell limit")
    return { source: { ...grid, valueField: "value", idField: "id", data: cells }, view: { ...grid, plot, ...title } }
  }
  if (rows.length > 4096) fail("data", "use at most 4096 samples")
  const groups = new Map<string, { id: string; value: number }[]>()
  for (const { id, field, read } of rows) {
    const key = field("category")
    const group = text(key.value, key.field, true)
    const samples = groups.get(group) ?? []
    const value = read("value")
    if (Math.abs(value) > 1e100) fail(field("value").field, "outside the sample range")
    samples.push({ id, value })
    groups.set(group, samples)
  }
  const orientation = p.orientation ?? "vertical"
  if (orientation !== "vertical" && orientation !== "horizontal") fail("orientation", "use horizontal or vertical")
  const valueExtent = extent(p.valueExtent, "valueExtent", rows, row => row.read("value"), false)
  return { version: 1 as const, chart: component === "BoxPlot" ? "box" as const : "violin" as const,
    plot, ...title, data: { orientation: orientation as "horizontal" | "vertical", ...(valueExtent && { valueExtent }),
      groups: Array.from(groups, ([id, samples]) => ({ id, samples })) } }
}

type ReadingRequest = ReturnType<typeof convertReadings>
export function fromV3Chart(component: "BoxPlot" | "ViolinPlot", props: V3SampleProps, options?: ProfileOptions): Extract<ReadingRequest, { version: 1 }>
export function fromV3Chart(component: "Histogram", props: V3HistogramProps, options?: ProfileOptions): Extract<ReadingRequest, { source: { chart: "histogram" } }>
export function fromV3Chart(component: "Heatmap", props: V3HeatmapProps, options?: ProfileOptions): Extract<ReadingRequest, { source: { chart: "heatmap" } }>
export function fromV3Chart(component: "ConnectedScatterplot", props: V3PathProps, options?: ProfileOptions): Extract<ReadingRequest, { version: 4 }>
export function fromV3Chart(component: "LineChart", props: V3LineProps, options?: SeriesOptions): ConvertedChart<"line">
export function fromV3Chart(component: "BarChart", props: V3BarProps, options?: ProfileOptions): ConvertedChart<"bar">
export function fromV3Chart(component: "Scatterplot", props: V3ScatterProps, options?: ScatterOptions): V3ScatterRequest
export function fromV3Chart(component: "GroupedBarChart", props: V3GroupedBarProps, options?: MatrixOptions): MatrixRequest
export function fromV3Chart(component: "StackedBarChart", props: V3StackedBarProps, options?: MatrixOptions): MatrixRequest
export function fromV3Chart(component: string, props: CommonProps, options: ScatterOptions = {}): ConvertedChart<"line" | "bar"> | MatrixRequest | V3ScatterRequest | ReadingRequest {
  if (component === "BoxPlot" || component === "ViolinPlot" || component === "Histogram" ||
      component === "Heatmap" || component === "ConnectedScatterplot")
    return convertReadings(component, props, options)
  if (options && Object.hasOwn(options, "trace") && ["BarChart", "GroupedBarChart", "StackedBarChart"].includes(component))
    fail("options.trace", "use prepareV3Bars to retain a contributor trace")
  if (component === "GroupedBarChart") return prepareV3Bars(component, props as V3GroupedBarProps, options).request
  if (component === "StackedBarChart") return prepareV3Bars(component, props as V3StackedBarProps, options).request
  if (component !== "LineChart" && component !== "BarChart" && component !== "Scatterplot") fail("component", String(component))
  const p = record(props, "props")
  const line = component === "LineChart"
  const scatter = component === "Scatterplot"
  const xy = ["xAccessor", "yAccessor", "xLabel", "yLabel", "colorBy"]
  admittedKeys(p, [...layoutFields, "data", "title", ...(line
    ? [...xy, "lineBy", "curve", "directLabel", "fillArea", "areaOpacity", "gapStrategy", "xExtent", "yExtent", "pointIdAccessor", "annotations"]
    : scatter ? [...xy, "pointRadius", "pointOpacity", "sizeBy", "sizeRange", "symbolBy", "symbolMap"]
    : ["categoryAccessor", "valueAccessor", "categoryLabel", "valueLabel", "sort", "orientation", "valueExtent", "annotations"])], "")
  const { plot, legend, data, idField, identity } = input(p, options, scatter ? ["series", "sizeDomain", "sizeScale", "sizeLabel"] : line ? ["series"] : [])
  if (scatter) {
    const xField = name(p.xAccessor, "x", "xAccessor")
    const yField = name(p.yAccessor, "y", "yAccessor")
    const field = p.colorBy === undefined ? undefined : name(p.colorBy, "", "colorBy")
    const series = seriesKeys(options.series, !!field)
    if (typeof p.sizeBy === "function") fail("sizeBy", "materialize the callback result as a numeric field")
    const symbolField = p.symbolBy === undefined ? undefined : name(p.symbolBy, "", "symbolBy")
    const assigned = new Map<string, SymbolName>()
    const explicit = new Map<string, SymbolName>()
    if (p.symbolMap !== undefined) {
      if (!symbolField) fail("symbolMap", "supply a symbolBy field")
      for (const [key, value] of Object.entries(record(p.symbolMap, "symbolMap"))) {
        if (!symbolSequence.includes(value as SymbolName)) fail("symbolMap." + key, "use a named scatter symbol")
        explicit.set(key, value as SymbolName)
      }
    }
    function symbolFor(key: string) {
      if (explicit.has(key)) return explicit.get(key)!
      if (!assigned.has(key)) assigned.set(key, symbolSequence[assigned.size % symbolSequence.length])
      return assigned.get(key)!
    }
    const sizeField = p.sizeBy === undefined ? undefined : name(p.sizeBy, "", "sizeBy")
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
      const raw = sizeField && own(row, sizeField)
      const size = raw == null ? null : number(raw, path + "." + sizeField)
      if (size !== null && size < 0) fail(path + "." + sizeField, "use a nonnegative size, for example the absolute amount")
      return { id, x, y, ...(symbolField && { symbol: symbolFor(String(own(row, symbolField))) }), ...(sizeField && { size }), ...(field && { category: series.add(own(row, field), path + "." + field) }) }
    })
    const colors = Object.fromEntries([...series.keys].map((key, index) => [key, "var(--semiotic-category-" + (index % 10 + 1) + ")"]))
    return { version: 3, plot, ...legend, idType: "string", capacity: Math.max(1, rows.length),
      ...furniture(p, "xLabel", "yLabel"), points: { ...sizeEncoding(p, options, sizeField, rows, radius), opacity, ...(field && { colors }) },
      ...(field && { theme: "semiotic" as const }), commands: [{ op: "replace", expectedRevision: 0, rows }] }
  }
  if (line) {
    if (p.pointIdAccessor !== undefined && p.pointIdAccessor !== idField)
      fail("pointIdAccessor", "use the same field as options.idField or materialize stable string IDs first")
    const { curve, gapStrategy } = p
    if (curve !== undefined && curve !== "linear" && curve !== "step" && curve !== "stepBefore" && curve !== "stepAfter" &&
        curve !== "basis" && curve !== "cardinal" && curve !== "catmullRom" && curve !== "monotoneX" && curve !== "monotoneY")
      fail("curve", "use linear, step, stepBefore, stepAfter, basis, cardinal, catmullRom, monotoneX or monotoneY")
    if (gapStrategy !== undefined && gapStrategy !== "break" && gapStrategy !== "interpolate" && gapStrategy !== "zero")
      fail("gapStrategy", "use break, interpolate or zero")
    const xField = name(p.xAccessor, "x", "xAccessor")
    const yField = name(p.yAccessor, "y", "yAccessor")
    const color = p.colorBy === undefined ? undefined : name(p.colorBy, "", "colorBy")
    const field = p.lineBy === undefined ? undefined : name(p.lineBy, "", "lineBy")
    if (color && !field) fail("colorBy", "color alone does not split a v3 path. Omit colorBy for one line or set lineBy explicitly for separate lines")
    if (color && color !== field) fail("colorBy", "use the line grouping field for color")
    const series = seriesKeys(options.series, !!field)
    // Validate identities and reserve series colors before dropping interpolated gaps.
    const observations = Array.from(data, (datum, i) => {
      const path = `data[${i}]`
      const row = record(datum, path)
      const id = identity(row, path + "." + idField)
      const x = coordinate(own(row, xField), path + "." + xField)
      const value = own(row, yField)
      const y = value == null ? (gapStrategy === "zero" ? 0 : null) : number(value, path + "." + yField)
      return { id, x, y, ...(field && { series: series.add(own(row, field), path + "." + field) }) }
    })
    const rows = gapStrategy === "interpolate" ? observations.filter(r => r.y !== null) : observations
    let directLabel: V3LineProps["directLabel"]
    if (typeof p.directLabel === "boolean") directLabel = p.directLabel
    else if (p.directLabel !== undefined) {
      const config = record(p.directLabel, "directLabel")
      admittedKeys(config, ["position", "fontSize"], "directLabel.")
      const { position, fontSize } = config
      if (position !== undefined && position !== "start" && position !== "end")
        fail("directLabel.position", "use start or end")
      if (fontSize !== undefined && (typeof fontSize !== "number" || !Number.isFinite(fontSize) || fontSize < 1 || fontSize > 96))
        fail("directLabel.fontSize", "use 1 to 96 pixels")
      directLabel = { position, fontSize }
    }
    let fillArea: boolean | string[] | undefined
    if (typeof p.fillArea === "boolean") fillArea = p.fillArea
    else if (p.fillArea !== undefined) {
      if (!Array.isArray(p.fillArea)) fail("fillArea", "use true, false or a list of series")
      fillArea = Array.from(p.fillArea, key => text(key, "fillArea"))
      if (fillArea.some(key => !series.keys.has(key)) || new Set(fillArea).size !== fillArea.length)
        fail("fillArea", "use distinct names from the series list")
    }
    const areaOpacity = p.areaOpacity === undefined ? undefined : number(p.areaOpacity, "areaOpacity")
    if (areaOpacity !== undefined && (areaOpacity < 0 || areaOpacity > 1)) fail("areaOpacity", "use 0 to 1")
    const xExtent = extent(p.xExtent, "xExtent", rows, r => r.y === null ? null : r.x)
    const yExtent = extent(p.yExtent, "yExtent", rows, r => r.y)
    if (yExtent && (yExtent[0] > 0 || yExtent[1] < 0) && fillArea) {
      const filled = Array.isArray(fillArea) ? new Set(fillArea) : undefined
      if (rows.some(row => row.y !== null && (!filled || (row.series !== undefined && filled.has(row.series)))))
        fail("yExtent", "include zero for the baseline of a filled series")
    }
    const ordered = v3Order(rows)
    return { version: 4, chart: "line", ...(ordered ? {} : { sort: "x" as const }), plot, ...legend, ...notes(p.annotations, true), ...furniture(p, "xLabel", "yLabel", { x: xExtent, y: yExtent }), rows: ordered ?? rows,
      ...(curve && curve !== "linear" && { curve }), ...(directLabel && { directLabel }),
      ...(fillArea && { fillArea }), ...(areaOpacity !== undefined && { areaOpacity }),
      ...(series.keys.size && { series: [...series.keys] }) }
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
  const base = { version: 4, chart: "bar", plot, ...legend, rows, ...notes(p.annotations, false), ...(sort && { sort }) } as const
  return p.orientation === "horizontal"
    ? { ...base, orientation: "horizontal", ...furniture(p, "valueLabel", "categoryLabel", { x: range }) }
    : { ...base, ...furniture(p, "categoryLabel", "valueLabel", { y: range }) }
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
  plot: NonNullable<ProfileOptions["plot"]>
  legend?: boolean
  title?: string
  data: {
    series: string[]
    barTraces?: MatrixBarTrace[]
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
  /** Number of contributing observations when tracing a mean. */
  meanDivisor?: number
  /** Sum of absolute cell values in the category when normalization is on. */
  denominator?: number
}

export interface BarTraceOptions {
  /** Version of the source snapshot, assigned by its owner. */
  revision: number
  unit: string
  /** When present, all other source IDs are recorded as filtered. */
  includeIds?: readonly string[]
  /** Include admitted IDs and values in the request and its SVG. */
  publishContributors?: boolean
}

export interface BarTrace {
  revision: number
  unit: string
  aggregate: BarReduction | "identity"
  inputs: Array<{ sourceId: string; category: string; series?: string; value: number | null } & (
    | { markId: string; omission?: never }
    | { omission: "filtered" | "missingValue"; markId?: never }
  )>
  groups: BarSource[]
}

function startTrace(options: BarTraceOptions, aggregate?: BarReduction) {
  const path = "options.trace"
  const spec = record(options, path)
  admittedKeys(spec, ["revision", "unit", "includeIds", "publishContributors"], path + ".")
  const publishContributors = own(spec, "publishContributors")
  if (publishContributors !== undefined && typeof publishContributors !== "boolean")
    fail(path + ".publishContributors", "expected a boolean")
  const revision = number(spec.revision, path + ".revision")
  if (!Number.isSafeInteger(revision) || revision < 0) fail(path + ".revision", "use a nonnegative integer")
  const unit = text(spec.unit, path + ".unit")
  const ids = spec.includeIds
  if (ids !== undefined && !Array.isArray(ids)) fail(path + ".includeIds", "supply an array of source IDs")
  let pending: Set<string> | undefined
  if (ids !== undefined) {
    pending = new Set()
    for (const [i, raw] of ids.entries()) {
      const field = path + ".includeIds[" + i + "]"
      const id = text(raw, field, true)
      if (pending.has(id)) fail(field, "duplicate source ID")
      pending.add(id)
    }
  }
  const trace: BarTrace = { revision, unit, aggregate: aggregate ?? "identity", inputs: [], groups: [] }
  return { trace, pending, publishContributors }
}

type TraceOptions = { trace?: BarTraceOptions }
type PreparedBars<T> = { request: T; sources: BarSource[]; trace?: BarTrace }

/** Resolve repeated observations explicitly and keep an auditable join to the source. */
export function prepareV3Bars(component: "BarChart", props: V3BarProps, options: ProfileOptions & TraceOptions & { aggregate: BarReduction }): PreparedBars<ConvertedChart<"bar">>
export function prepareV3Bars(component: "GroupedBarChart", props: V3GroupedBarProps, options: MatrixOptions & TraceOptions): PreparedBars<MatrixRequest>
export function prepareV3Bars(component: "StackedBarChart", props: V3StackedBarProps, options: MatrixOptions & TraceOptions): PreparedBars<MatrixRequest>
export function prepareV3Bars(component: MatrixChart | "BarChart", props: MatrixProps, options: MatrixOptions & TraceOptions) {
  const single = component === "BarChart"
  const stacked = component === "StackedBarChart"
  if (!single && !stacked && component !== "GroupedBarChart") fail("component", String(component))
  const p = record(props, "props")
  const split = stacked ? "stackBy" : "groupBy"
  admittedKeys(p, [...layoutFields, "data", "title", "categoryAccessor", "valueAccessor", "orientation",
    ...(single ? ["categoryLabel", "valueLabel", "sort", "valueExtent", "annotations"] : stacked ? [split, "normalize"] : [split])], "")
  const { data, plot, legend, identity, idField } = input(p, options, single ? ["aggregate", "trace"] : ["aggregate", "series", "emptyCell", "trace"])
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
  const audit = options.trace === undefined ? undefined : startTrace(options.trace, aggregate)
  const contributions = audit?.publishContributors ? new Map<string, BarContributionTrace["inputs"]>() : undefined
  const markId = (category: string, key: string) => single ? category : JSON.stringify(["bar", [category, key]])
  type Cell = { ids: string[]; sum: number; correction: number }
  const groups = new Map<string, Map<string, Cell>>()
  for (const [i, datum] of data.entries()) {
    const path = `data[${i}]`
    const row = record(datum, path)
    const id = identity(row, path + "." + idField)
    const category = text(own(row, categoryField), path + "." + categoryField)
    const key = field ? text(own(row, field), path + "." + field) : ""
    if (utf8.encode(category).length > 256 || utf8.encode(key).length > 256)
      fail(path, "category and series IDs must each fit in 256 UTF-8 bytes")
    const raw = aggregate === "count" ? 1 : own(row, valueField)
    const value = audit && raw == null ? null : number(raw, path + "." + valueField)
    const filtered = audit?.pending && !audit.pending.delete(id)
    if (filtered || value === null) {
      audit?.trace.inputs.push({ sourceId: id, category, ...(key && { series: key }), value,
        omission: filtered ? "filtered" : "missingValue" })
      continue
    }
    if (audit) {
      const mark = markId(category, key)
      audit.trace.inputs.push({ sourceId: id, category, ...(key && { series: key }), value, markId: mark })
      if (contributions) {
        const inputs = contributions.get(mark) ?? []
        inputs.push({ sourceId: id, value })
        contributions.set(mark, inputs)
      }
    }
    if (field) series.add(key, path + "." + field)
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
  if (audit?.pending?.size) fail("options.trace.includeIds", "unknown source ID " + audit.pending.values().next().value)
  // An empty matrix still needs its series. Only fall back to excluded inputs
  // when neither the caller nor any surviving contribution supplied a series.
  if (!single && audit && !series.keys.size) {
    for (const [i, row] of audit.trace.inputs.entries()) series.add(row.series, "data[" + i + "]." + field)
  }
  const columns = single ? [""] : [...series.keys]
  if (columns.some(key => utf8.encode(key).length > 256)) fail("options.series", "series IDs must fit in 256 UTF-8 bytes")
  if (!single && (!columns.length || groups.size > 4096 || groups.size * columns.length > 65536 || plot.width < 1 || plot.height < 1))
    fail("data", "matrix needs series, a plot at least one pixel wide and high, at most 4096 categories and 65536 cells")
  const sources: BarSource[] = audit?.trace.groups ?? []
  const rows = Array.from(groups, ([category, cells]) => {
    const first = sources.length
    const values = columns.map(key => {
      const cell = cells.get(key)
      if (!cell && emptyCell !== "zero") fail("data", "missing " + category + " / " + key + ". Supply a reading or explicitly set emptyCell to zero")
      const value = cell ? (cell.sum + cell.correction) / (aggregate === "mean" ? cell.ids.length : 1) : 0
      if (!Number.isFinite(value) || (!single && Math.abs(value) > 1e100)) fail("data", "aggregate outside chart range")
      sources.push({ category, ...(key && { series: key }), sourceIds: cell?.ids ?? [], value,
        ...(audit && aggregate === "mean" && { meanDivisor: cell?.ids.length ?? 0 }),
        markId: markId(category, key) })
      return value
    })
    if (p.normalize) {
      const denominator = values.reduce((total, v) => total + Math.abs(v), 0)
      for (let j = first; j < sources.length; j++) sources[j].denominator = denominator
    }
    return { id: category, values }
  })
  if (single) {
    const { categoryAccessor: _category, valueAccessor: _value, width: _width, height: _height, margin: _margin, ...settings } = props
    const request = fromV3Chart("BarChart", { ...settings, showLegend: legend.legend,
      data: rows.map(({ id, values }) => ({ id, category: id, value: values[0] })) }, { plot })
    if (contributions && audit && aggregate && request.chart === "bar") {
      const { revision, unit } = audit.trace
      for (const row of request.rows)
        row.barTrace = { revision, unit, aggregate, inputs: contributions.get(row.category)! }
    }
    return { request, sources, ...(audit && { trace: audit.trace }) }
  }
  const request: MatrixRequest = { version: 1, theme: "semiotic", chart: stacked ? "stacked-bar" : "grouped-bar", plot, ...legend,
    ...(p.title !== undefined && { title: text(p.title, "title") }),
    data: { series: columns, rows, ...(p.orientation && { orientation: p.orientation }),
      ...(p.normalize !== undefined && { normalize: p.normalize }) } }
  if (contributions && audit) {
    const { revision, unit, aggregate } = audit.trace
    request.data.barTraces = sources.map(({ category, series, markId, denominator }) => ({
      category, series: series!, revision, unit, aggregate, inputs: contributions.get(markId) ?? [],
      ...(denominator !== undefined && { denominator })
    }))
  }
  return { request, sources, ...(audit && { trace: audit.trace }) }
}
