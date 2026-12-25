import { createStaticMount, type mountChart } from "./host.js"
import type { ChartRequest, LineIngestionOptions, MountedChart, StaticFrame, StaticRequest } from "./types.js"
import { valueKey } from "@semiotic-experiment/host-core/core/request-key.js"
import { parseWindowDuration } from "./line-duration.js"

type DataLine = Extract<ChartRequest, {chart: "line", data?: unknown, rows?: never}>
export interface LineObservation { id?: string; [field: string]: unknown }
export type MountedLine = Omit<MountedChart, "push" | "update"> & {
  (): void
  push(input: LineObservation | readonly LineObservation[]): Promise<StaticFrame>
  /** Replace the series in place. A new stream retires selections and annotations, even if IDs repeat. */
  setData(rows: readonly LineObservation[], options?: { newStream?: boolean }): Promise<void>
  /**
   * Change members of the line's request in place, as a chart's `update`
   * does. A change of `theme` and `styleRules` alone keeps the rows the line
   * holds; any other member shows the request anew, from its own data.
   */
  update(change: Partial<LineRequest>): ReturnType<MountedChart["update"]>
  flush(): Promise<StaticFrame>
  clear(): Promise<StaticFrame>
}
type PortableLine = Extract<StaticRequest, { chart: "line" }> & {
  data?: never
  animation?: DataLine["animation"]
  fitWidth?: boolean
  xField?: never
  yField?: never
  seriesField?: never
  orderField?: never
}
export type LineRequest = PortableLine | Omit<DataLine, "chart" | "version" | "plot" | "data" | keyof LineIngestionOptions> &
  LineIngestionOptions<number | string> & Partial<Pick<DataLine, "plot">> & {
  data?: readonly LineObservation[]
  seriesField?: string
  xField?: string
  yField?: string
  /** Sort snapshots and each push by a distinct numeric or Date field. Pushes must advance the path. */
  orderField?: string
}

function coordinate(raw: unknown, time = false): number | null {
  if (raw == null || (typeof raw === "string" && !raw.trim())) return null
  let value = typeof raw === "number" || typeof raw === "string" ? Number(raw) : NaN
  if (time && raw instanceof Date) value = raw.getTime()
  if (time && typeof raw === "string" && Number.isNaN(value)) {
    // Accept ISO calendar dates and timestamps with an explicit timezone.
    const text = raw.trim()
    if (/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/i.test(text)) {
      const date = new Date(text.slice(0, 10))
      if (Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === text.slice(0,10)) value = Date.parse(text)
    }
  }
  if (!Number.isFinite(value)) throw TypeError(time ? "Expected a numeric x value, Date or ISO timestamp" : "Expected a numeric line value")
  return value
}

function duration(value: number | string, zero = false) {
  if (zero && value === 0) return 0
  const ms = parseWindowDuration(value)
  if (ms === null) throw new RangeError("Expected a window duration in milliseconds or a string such as 30s")
  return ms
}

function numericWindow(window: NonNullable<LineRequest["aggregate"]>): NonNullable<LineIngestionOptions["aggregate"]> {
  const size = duration(window.size)
  if (window.window !== "hopping") return { ...window, size }
  const { hop, ...fields } = window
  return { ...fields, size, ...(hop === undefined ? {} : { hop: duration(hop) }) }
}

/** The same line accepts an initial series, pushed observations, or both. */
export function mountLine(element: HTMLElement, request: LineRequest = {},
    options: Parameters<typeof mountChart>[2] = {}): MountedLine {
  return mountPath(element, request, options)
}

// Both path charts use one queue. Validate against the fields of the last
// *accepted* request, even for a push issued while a replacement is pending.
export function mountPath(element: HTMLElement, request: LineRequest,
    options: NonNullable<Parameters<typeof mountChart>[2]>,
    validate?: (row: LineObservation, orderField?: string) => void): MountedLine {
  function capture(input: readonly LineObservation[], fields: LineRequest, after = -Infinity) {
    if (!Array.isArray(input)) throw TypeError("Expected an array of line observations")
    const field = fields.orderField
    function captureRow(row: LineObservation) {
      if (!row || Object.prototype.toString.call(row) !== "[object Object]" || Array.isArray(row.coordinates)) {
        throw TypeError("Expected one flat observation per line row")
      }
      if (row.id !== undefined && typeof row.id !== "string") throw TypeError("Expected a string line ID")
      validate?.(row, field)
      const x = fields.xField ?? (Object.hasOwn(row, "x") ? "x" : "time")
      const y = fields.yField ?? (Object.hasOwn(row, "y") ? "y" : "value")
      const series = fields.seriesField ?? "series"
      const key = fields.series && Object.hasOwn(row, series) ? row[series] : undefined
      if (fields.series && typeof key !== "string") throw TypeError("Expected a string series key in " + series)
      return { id: row.id, ...(typeof key === "string" && { series: key }), x: coordinate(Object.hasOwn(row,x) ? row[x] : null, true), y: coordinate(Object.hasOwn(row,y) ? row[y] : null),
        ...(row.lowerBounds !== undefined && field !== "lowerBounds" && { lowerBounds: coordinate(row.lowerBounds) }),
        ...(row.upperBounds !== undefined && field !== "upperBounds" && { upperBounds: coordinate(row.upperBounds) }) }
    }
    if (!field) return { rows: input.map(captureRow), last: after }
    const ordered = input.map(row => {
      const point = captureRow(row)
      const raw = Object.hasOwn(row, field) ? row[field] : undefined
      const order = raw instanceof Date ? raw.getTime() : raw
      if (typeof order !== "number" || !Number.isFinite(order)) throw TypeError("Expected a finite number or Date for " + field)
      return { point, order }
    }).sort((a, b) => a.order - b.order)
    let last = after
    const rows = ordered.map(({ order, point }) => {
      if (order <= last) throw RangeError("Order values must be unique and advance the path. Replace late data with setData")
      last = order
      return point
    })
    return { rows, last }
  }
  function identify(input: ReturnType<typeof capture>["rows"], start: number) {
    return input.map((row,i) => ({ ...row, id: row.id ?? "@semiotic:line:" + (start + i) }))
  }
  /** The engine's request for an author's line. Throws before anything changes. */
  function native(next: LineRequest) {
    if ("chart" in next) {
      if ("data" in next) throw TypeError("Supply one dataset per chart")
      if (next.chart !== "line" || next.version !== 4 || !Array.isArray(next.rows))
        throw TypeError("Expected a version 4 line request with rows")
      // Leave canonical rows intact for the same validation as mountChart.
      return { count: next.rows.length, last: -Infinity, request: next }
    }
    if ("rows" in next || "version" in next) throw TypeError("Expected a version 4 line request with rows")
    const { eventTime, aggregate, xField, yField, seriesField, orderField, data = [], ...chart } = next
    if (seriesField !== undefined && !chart.series) throw TypeError("seriesField requires an ordered series list")
    for (const field of [xField, yField, seriesField, orderField]) {
      if (field !== undefined && (typeof field !== "string" || !field)) throw TypeError("Expected a nonempty line field name")
    }
    if (orderField && chart.sort !== undefined)
      throw TypeError("Choose either orderField or sort by x for a line")
    if (orderField && (eventTime !== undefined || aggregate !== undefined))
      throw TypeError("A path ordered by another field cannot use x-time ingestion windows")
    const { rows, last } = capture(data, next)
    return { count: rows.length, last, request: { version: 4 as const, chart: "line" as const,
        // A sparkline brings its own plot unless the request states one.
        ...(chart.mode === "sparkline" ? {} : { plot: {width: 540, height: 240} }), ...chart, data: identify(rows,0),
        ...(eventTime === undefined ? {} : { eventTime: { ...eventTime, lateness: duration(eventTime.lateness, true) } }),
        ...(aggregate === undefined ? {} : { aggregate: numericWindow(aggregate) }) } }
  }
  const first = native(request)
  let last = first.last
  let current = structuredClone(request)
  const { handle, updateRequest, restyle, diagnostics, flush: nativeFlush, clear: nativeClear } = createStaticMount(element, first.request,
    { ...options, renderer: options.renderer ?? "canvas", animation: options.animation ?? request.animation ?? { transition: true, changes: true } })
  const nativePush = handle.push
  let sequence = first.count
  let previous: Promise<void> = Promise.resolve()
  function enqueue<T>(operation: () => Promise<T>) {
    const result = previous.then(operation)
    previous = result.then(() => {}, () => {})
    return result
  }
  // `next` is read when its turn comes, so it sees the request before it.
  function replace(next: () => LineRequest, replaceData: boolean | "new-stream" = false) {
    return enqueue(async () => {
      const request = next()
      const built = native(request)
      // Sorting removes the order column from the native geometry. A change
      // to that column alone still replaces the stream's ordering boundary.
      const changedOrder = !replaceData && (request.orderField !== undefined || current.orderField !== undefined) &&
        valueKey(current) !== valueKey(request)
      if (await updateRequest(built.request, replaceData || changedOrder)) {
        sequence = built.count
        last = built.last
      }
      current = request
    })
  }
  return Object.assign(handle, {
    async push(input: LineObservation | readonly LineObservation[]) {
      const batch = structuredClone(Array.isArray(input) ? input : [input as LineObservation])
      return enqueue(async () => {
        const { rows: own, last: end } = capture(batch, current, last)
        if (!Number.isSafeInteger(sequence + own.length)) throw RangeError("Line observation index exceeded its range")
        const frame = await nativePush(identify(own,sequence))
        last = end
        sequence += own.length
        return frame
      })
    },
    async update(change: Partial<LineRequest>) {
      if (!change || typeof change !== "object" || Array.isArray(change)) throw new TypeError("Expected the members to change as an object")
      const captured = structuredClone(change), stated = Object.keys(captured)
      // The look changes under the rows the line holds. Anything else shows the request anew.
      if (stated.length > 0 && stated.every(key => key === "theme" || key === "styleRules")) {
        return enqueue(async () => {
          const found = await restyle(captured as Parameters<typeof restyle>[0])
          current = { ...current, ...captured } as LineRequest
          return found
        })
      }
      await replace(() => Object.fromEntries(Object.entries({ ...current, ...captured }).filter(([, value]) => value !== undefined)) as LineRequest)
      return diagnostics()
    },
    async setData(rows: readonly LineObservation[], options?: { newStream?: boolean }) {
      const data = structuredClone(rows)
      const newStream = options?.newStream === true
      await replace(() => {
        // Authored notes can name a mark from the retired stream. Only
        // corrections within one stream should keep those references.
        const annotations = newStream ? undefined : current.annotations
        if (!("chart" in current)) return { ...current, data, annotations }
        const { rows: _rows, chart: _chart, version: _version, ...settings } = current
        return { ...settings, data, annotations }
      }, newStream ? "new-stream" : true)
    },
    flush() { return enqueue(nativeFlush) },
    clear() { return enqueue(async () => { const frame = await nativeClear(); sequence = 0; last = -Infinity; return frame }) }
  })
}
