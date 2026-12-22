import { mountPath, type mountLine, type LineRequest, type MountedLine } from "./line.js"
import type { StaticFrame, StaticLabels } from "./types.js"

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
  xExtent?: LineRequest["xExtent"]
  yExtent?: LineRequest["yExtent"]
  drawTitle?: LineRequest["drawTitle"]
  plot?: { width: number; height: number }
  fitWidth?: boolean
  labels?: Partial<StaticLabels>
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
}
export type MountedConnectedScatterplot = Omit<MountedLine, "push" | "setData" | "setRequest"> & {
  (): void
  push(input: PointInput | readonly PointInput[]): Promise<StaticFrame>
  /** Replace the path in place. The plot, table and focus are kept. */
  setData(points: readonly PointInput[]): Promise<void>
  /** Show another connected scatterplot request in place. An equal request does nothing. */
  setRequest(request: ConnectedScatterRequest): Promise<void>
}
type MountOptions = Omit<NonNullable<Parameters<typeof mountLine>[2]>, "onChartChange"> & {
  onChartChange?: (chart: MountedConnectedScatterplot | null) => void
}

const requestKeys = ["data", "capacity", "plot", "fitWidth", "labels", "animation", "theme", "styleRules", "intent", "mode", "inline", "axes", "legend", "orderField", "direction", "annotations", "xExtent", "yExtent", "drawTitle"]

function point(record: Record<string, unknown>, orderField?: string) {
  for (const key of Object.keys(record)) {
    if (key !== "id" && key !== "x" && key !== "y" && key !== orderField) throw new TypeError("Unknown connected scatter field " + key)
  }
  if (typeof record.id !== "string") throw new TypeError("Expected a string point ID")
  if (typeof record.x !== "number" || !Number.isFinite(record.x)) throw new TypeError("Expected a finite x coordinate")
  if (typeof record.y !== "number" || !Number.isFinite(record.y)) throw new TypeError("Expected a finite y coordinate")
}

/** The line request a connected scatterplot is drawn as. Throws on anything it does not define. */
function line(request: ConnectedScatterRequest) {
  if (!request || Object.prototype.toString.call(request) !== "[object Object]") throw new TypeError("Expected a connected scatter request")
  for (const key of Object.keys(request)) {
    if (!requestKeys.includes(key)) throw new TypeError("Unknown connected scatter option " + key)
  }
  const { data = [], labels, ...options } = request
  if (labels !== undefined && (!labels || Object.prototype.toString.call(labels) !== "[object Object]")) {
    throw new TypeError("Expected connected scatter labels")
  }
  return {
    ...options, data,
    labels: { title: "Connected scatterplot", ...labels }
  }
}

export function mountConnectedScatterplot(element: HTMLElement, request: ConnectedScatterRequest = {},
    mountOptions: MountOptions = {}): MountedConnectedScatterplot {
  const { onChartChange, ...options } = mountOptions
  const chart = mountPath(element, line(request), { ...options, onChartChange: owner => onChartChange?.(owner ? connected : null) }, point)
  const { semanticScene, setRequest } = chart
  const connected: MountedConnectedScatterplot = Object.assign(chart, {
    async setRequest(next: ConnectedScatterRequest) { return setRequest(line(next)) },
    async semanticScene(offset?: number, limit?: number) {
      const page = await semanticScene(offset, limit)
      page.evidence.component = "ConnectedScatterplot"
      return page
    }
  })
  return connected
}
