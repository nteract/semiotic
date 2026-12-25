import { mountPath, type mountLine, type LineRequest, type MountedLine } from "./line.js"
import type { StaticFrame } from "./types.js"
import { readTitle } from "@semiotic-experiment/host-core/core/furniture-request.js"

export interface ConnectedScatterPoint { id: string; x: number; y: number }
// Retain structural compatibility with named point interfaces. Inline
// literals may also supply the additional column named by orderField.
type PointInput = Readonly<ConnectedScatterPoint> | (ConnectedScatterPoint & Record<string, unknown>)
export interface ConnectedScatterRequest {
  data?: readonly PointInput[]
  capacity?: number
  orderField?: LineRequest["orderField"]
  direction?: LineRequest["direction"]
  annotations?: LineRequest["annotations"]
  /** The chart's title: "Connected scatterplot" unless the request says another. */
  title?: LineRequest["title"]
  plot?: { width: number; height: number }
  fitWidth?: boolean
  animation?: LineRequest["animation"]
  /** A theme object or a preset's name, resolved as the line it is drawn as resolves it. */
  theme?: LineRequest["theme"]
  /** Rules that may test a point's `id`, `x`, `y` and `index`. */
  styleRules?: LineRequest["styleRules"]
  /** What the chart is for. The path answers it as an ordered series does. */
  intent?: LineRequest["intent"]
  /** `"sparkline"`: a 120 × 24 path with no axes or legend, set in a line of text, unless the request states those itself. */
  mode?: LineRequest["mode"]
  /** The chart sits in a line of text, as a line's does. */
  inline?: LineRequest["inline"]
  axes?: LineRequest["axes"]
  legend?: LineRequest["legend"]
  /** What the path is called in the legend and the table. */
  seriesLabel?: LineRequest["seriesLabel"]
}
export type MountedConnectedScatterplot = Omit<MountedLine, "push" | "setData" | "update"> & {
  (): void
  push(input: PointInput | readonly PointInput[]): Promise<StaticFrame>
  /** Replace the path in place. The plot, table and focus are kept. */
  setData(points: readonly PointInput[]): Promise<void>
  /** Change members of the request in place, as a line's `update` does. */
  update(change: Partial<ConnectedScatterRequest>): ReturnType<MountedLine["update"]>
}
type MountOptions = Omit<NonNullable<Parameters<typeof mountLine>[2]>, "onChartChange"> & {
  onChartChange?: (chart: MountedConnectedScatterplot | null) => void
}

const requestKeys = ["data", "capacity", "plot", "fitWidth", "title", "animation", "theme", "styleRules", "intent", "mode", "inline", "axes", "legend", "seriesLabel", "orderField", "direction", "annotations"]

function point(record: Record<string, unknown>, orderField?: string) {
  for (const key of Object.keys(record)) {
    if (key !== "id" && key !== "x" && key !== "y" && key !== orderField) throw new TypeError("Unknown connected scatter field " + key)
  }
  if (typeof record.id !== "string") throw new TypeError("Expected a string point ID")
  if (typeof record.x !== "number" || !Number.isFinite(record.x)) throw new TypeError("Expected a finite x coordinate")
  if (typeof record.y !== "number" || !Number.isFinite(record.y)) throw new TypeError("Expected a finite y coordinate")
}

/** Throws on anything a connected scatterplot does not define. */
function known(request: Partial<ConnectedScatterRequest>) {
  if (!request || Object.prototype.toString.call(request) !== "[object Object]") throw new TypeError("Expected a connected scatter request")
  for (const key of Object.keys(request)) {
    if (!requestKeys.includes(key)) throw new TypeError("Unknown connected scatter option " + key)
  }
}

/** A title that says what the chart is when the request leaves its words out. */
function titled(title: ConnectedScatterRequest["title"]) {
  const { text, draw } = readTitle(title, "Connected scatterplot")
  return draw ? text : { text, draw }
}

/** The line request a connected scatterplot is drawn as. */
function line(request: ConnectedScatterRequest) {
  known(request)
  const { data = [], title, ...options } = request
  return { ...options, data, title: titled(title) }
}

export function mountConnectedScatterplot(element: HTMLElement, request: ConnectedScatterRequest = {},
    mountOptions: MountOptions = {}): MountedConnectedScatterplot {
  const { onChartChange, ...options } = mountOptions
  const chart = mountPath(element, line(request), { ...options, onChartChange: owner => onChartChange?.(owner ? connected : null) }, point)
  const { semanticScene, update } = chart
  const connected: MountedConnectedScatterplot = Object.assign(chart, {
    async update(change: Partial<ConnectedScatterRequest>) {
      known(change)
      return update("title" in change ? { ...change, title: titled(change.title) } : change)
    },
    async semanticScene(offset?: number, limit?: number) {
      const page = await semanticScene(offset, limit)
      page.evidence.component = "ConnectedScatterplot"
      return page
    }
  })
  return connected
}
