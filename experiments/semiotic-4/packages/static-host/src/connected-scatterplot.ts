import { mountLine, type LineRequest, type MountedLine } from "./line.js"
import type { StaticFrame, StaticLabels } from "./types.js"

export interface ConnectedScatterPoint { id: string; x: number; y: number }
export interface ConnectedScatterRequest {
  data?: readonly ConnectedScatterPoint[]
  capacity?: number
  plot?: { width: number; height: number }
  labels?: Partial<StaticLabels>
  animation?: LineRequest["animation"]
}
export type MountedConnectedScatterplot = Omit<MountedLine, "push" | "setData" | "setRequest"> & {
  (): void
  push(input: ConnectedScatterPoint | readonly ConnectedScatterPoint[]): Promise<StaticFrame>
  /** Replace the path in place. The plot, table and focus are kept. */
  setData(points: readonly ConnectedScatterPoint[]): Promise<void>
  /** Show another connected scatterplot request in place. An equal request does nothing. */
  setRequest(request: ConnectedScatterRequest): Promise<void>
}
type MountOptions = Omit<NonNullable<Parameters<typeof mountLine>[2]>, "onChartChange"> & {
  onChartChange?: (chart: MountedConnectedScatterplot | null) => void
}

const requestKeys = ["data", "capacity", "plot", "labels", "animation"]

function points(input: unknown) {
  if (!Array.isArray(input)) throw new TypeError("Expected an array of connected scatter points")
  return input.map(row => {
    if (!row || Object.prototype.toString.call(row) !== "[object Object]") throw new TypeError("Expected a connected scatter point")
    const record = row as Record<string, unknown>
    for (const key of Object.keys(record)) {
      if (key !== "id" && key !== "x" && key !== "y") throw new TypeError("Unknown connected scatter field " + key)
    }
    if (typeof record.id !== "string") throw new TypeError("Expected a string point ID")
    if (typeof record.x !== "number" || !Number.isFinite(record.x)) throw new TypeError("Expected a finite x coordinate")
    if (typeof record.y !== "number" || !Number.isFinite(record.y)) throw new TypeError("Expected a finite y coordinate")
    return { id: record.id, x: record.x, y: record.y }
  })
}

/** The line request a connected scatterplot is drawn as. Throws on anything it does not define. */
function line(request: ConnectedScatterRequest) {
  if (!request || Object.prototype.toString.call(request) !== "[object Object]") throw new TypeError("Expected a connected scatter request")
  for (const key of Object.keys(request)) {
    if (!requestKeys.includes(key)) throw new TypeError("Unknown connected scatter option " + key)
  }
  const { data = [], capacity, plot, labels, animation } = request
  if (labels !== undefined && (!labels || Object.prototype.toString.call(labels) !== "[object Object]")) {
    throw new TypeError("Expected connected scatter labels")
  }
  return {
    data: points(data),
    labels: { title: "Connected scatterplot", ...labels },
    ...(capacity !== undefined && { capacity }),
    ...(plot !== undefined && { plot }),
    ...(animation !== undefined && { animation })
  }
}

export function mountConnectedScatterplot(element: HTMLElement, request: ConnectedScatterRequest = {},
    mountOptions: MountOptions = {}): MountedConnectedScatterplot {
  const { onChartChange, ...options } = mountOptions
  const chart = mountLine(element, line(request), { ...options, renderer: options.renderer ?? "svg", onChartChange: owner => onChartChange?.(owner ? connected : null) })
  const { push, semanticScene, setData, setRequest } = chart
  const connected: MountedConnectedScatterplot = Object.assign(chart, {
    async push(input: ConnectedScatterPoint | readonly ConnectedScatterPoint[]) {
      return push(points(Array.isArray(input) ? input : [input]))
    },
    async setData(input: readonly ConnectedScatterPoint[]) { return setData(points(input)) },
    async setRequest(next: ConnectedScatterRequest) { return setRequest(line(next)) },
    async semanticScene(offset?: number, limit?: number) {
      const page = await semanticScene(offset, limit)
      page.evidence.component = "ConnectedScatterplot"
      return page
    }
  })
  return connected
}
