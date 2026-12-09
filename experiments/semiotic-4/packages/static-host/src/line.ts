import { createStaticMount, type attachStaticChart } from "./host.js"
import type { ChartRequest, LineIngestionOptions, MountedChart, StaticFrame } from "./types.js"
import { parseWindowDuration } from "./line-duration.js"

type DataLine = Extract<ChartRequest, {chart: "line", data?: unknown, rows?: never}>
export interface LineObservation { id?: string; [field: string]: unknown }
export type MountedLine = Omit<MountedChart, "push" | "setRequest"> & {
  (): void
  push(input: LineObservation | readonly LineObservation[]): Promise<StaticFrame>
  /** Replace the series in place. The plot, table and focus are kept. */
  setData(rows: readonly LineObservation[]): Promise<void>
  /** Show another line request in place. An equal request does nothing. */
  setRequest(request: LineRequest): Promise<void>
  flush(): Promise<StaticFrame>
  clear(): Promise<StaticFrame>
}
export type LineRequest = Omit<DataLine, "chart" | "version" | "plot" | "data" | keyof LineIngestionOptions> &
  LineIngestionOptions<number | string> & Partial<Pick<DataLine, "plot">> & {
  data?: readonly LineObservation[]
  xField?: string
  yField?: string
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
    options: Parameters<typeof attachStaticChart>[2] = {}): MountedLine {
  let fields: { x?: string, y?: string } = {}
  function capture(input: readonly LineObservation[]) {
    if (!Array.isArray(input)) throw TypeError("Expected an array of line observations")
    return input.map(row => {
      if (!row || Object.prototype.toString.call(row) !== "[object Object]" || Array.isArray(row.coordinates)) {
        throw TypeError("Expected one flat observation per line row")
      }
      if (row.id !== undefined && typeof row.id !== "string") throw TypeError("Expected a string line ID")
      const x = fields.x ?? (Object.hasOwn(row, "x") ? "x" : "time")
      const y = fields.y ?? (Object.hasOwn(row, "y") ? "y" : "value")
      return { id: row.id, x: coordinate(Object.hasOwn(row,x) ? row[x] : null, true), y: coordinate(Object.hasOwn(row,y) ? row[y] : null),
        ...(row.lowerBounds !== undefined && { lowerBounds: coordinate(row.lowerBounds) }),
        ...(row.upperBounds !== undefined && { upperBounds: coordinate(row.upperBounds) }) }
    })
  }
  function identify(input: ReturnType<typeof capture>, start: number) {
    return input.map((row,i) => ({ ...row, id: row.id ?? "@semiotic:line:" + (start + i) }))
  }
  /** The engine's request for an author's line. Throws before anything changes. */
  function native(next: LineRequest) {
    const { eventTime, aggregate, xField, yField, data = [], ...chart } = next
    for (const field of [xField, yField]) {
      if (field !== undefined && (typeof field !== "string" || !field)) throw TypeError("Expected a nonempty line field name")
    }
    const previous = fields
    fields = { x: xField, y: yField }
    try {
      return { count: data.length, request: { version: 3 as const, chart: "line" as const,
        // A sparkline brings its own plot unless the request states one.
        ...(chart.mode === "sparkline" ? {} : { plot: {width: 540, height: 240} }), ...chart, data: identify(capture(data),0),
        ...(eventTime === undefined ? {} : { eventTime: { ...eventTime, lateness: duration(eventTime.lateness, true) } }),
        ...(aggregate === undefined ? {} : { aggregate: numericWindow(aggregate) }) } }
    } catch (error) {
      fields = previous
      throw error
    }
  }
  const first = native(request)
  let current = structuredClone(request)
  const { handle, updateRequest, flush: nativeFlush, clear: nativeClear } = createStaticMount(element, first.request,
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
  function replace(next: () => LineRequest, replaceData = false) {
    return enqueue(async () => {
      const kept = fields
      const request = next()
      const built = native(request)
      try {
        if (await updateRequest(built.request, replaceData)) sequence = built.count
      } catch (error) {
        // The chart still shows the previous request, read with its fields.
        fields = kept
        throw error
      }
      current = request
    })
  }
  return Object.assign(handle, {
    async push(input: LineObservation | readonly LineObservation[]) {
      const batch = structuredClone(Array.isArray(input) ? input : [input as LineObservation])
      return enqueue(async () => {
        const own = capture(batch)
        if (!Number.isSafeInteger(sequence + own.length)) throw RangeError("Line observation index exceeded its range")
        const frame = await nativePush(identify(own,sequence))
        sequence += own.length
        return frame
      })
    },
    async setRequest(next: LineRequest) {
      const captured = structuredClone(next)
      await replace(() => captured)
    },
    async setData(rows: readonly LineObservation[]) {
      const data = structuredClone(rows)
      await replace(() => ({ ...current, data }), true)
    },
    flush() { return enqueue(nativeFlush) },
    clear() { return enqueue(async () => { const frame = await nativeClear(); sequence = 0; return frame }) }
  })
}
