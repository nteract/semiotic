import { mountLine, type LineObservation, type LineRequest, type MountedLine } from "./line.js"
import type { StaticFrame, StaticLabels } from "./types.js"

export interface ConnectedScatterPoint { id: string; x: number; y: number }
export interface ConnectedScatterRequest {
  data?: readonly ConnectedScatterPoint[]
  capacity?: number
  plot?: { width: number; height: number }
  labels?: Partial<StaticLabels>
  animation?: LineRequest["animation"]
}
export type MountedConnectedScatterplot = Omit<MountedLine, "push"> & {
  push(input: ConnectedScatterPoint | readonly ConnectedScatterPoint[]): Promise<StaticFrame>
}

const options = ["data", "capacity", "plot", "labels", "animation"]

function points(input: unknown): ConnectedScatterPoint[] {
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

function lineRows(input: unknown): LineObservation[] {
  return points(input).map(point => ({ id: point.id, x: point.x, y: point.y }))
}

export function mountConnectedScatterplot(element: HTMLElement, request: ConnectedScatterRequest = {},
    mountOptions: Parameters<typeof mountLine>[2] = {}): MountedConnectedScatterplot {
  if (!request || Object.prototype.toString.call(request) !== "[object Object]") throw new TypeError("Expected a connected scatter request")
  for (const key of Object.keys(request)) {
    if (!options.includes(key)) throw new TypeError("Unknown connected scatter option " + key)
  }
  const { data = [], capacity, plot, labels, animation } = request
  if (labels !== undefined && (!labels || Object.prototype.toString.call(labels) !== "[object Object]")) {
    throw new TypeError("Expected connected scatter labels")
  }
  const chart = mountLine(element, {
    data: lineRows(data),
    labels: { title: "Connected scatterplot", ...labels },
    ...(capacity !== undefined && { capacity }),
    ...(plot !== undefined && { plot }),
    ...(animation !== undefined && { animation })
  }, mountOptions)
  const pushLine = chart.push.bind(chart)
  return Object.assign(chart, {
    push(input: ConnectedScatterPoint | readonly ConnectedScatterPoint[]) {
      return pushLine(lineRows(Array.isArray(input) ? input : [input]))
    }
  })
}
