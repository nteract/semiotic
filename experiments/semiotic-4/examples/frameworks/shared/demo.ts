import type { ScatterRequest } from "@semiotic-experiment/scatter-host"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import trips from "./trips.json"

export const initialTrips = trips as ScatterRequest

export function appendTrip(chart: FrameworkScatter) {
  const revision = chart.committedRevision
  return chart.dispatch({ op: "append", expectedRevision: revision,
    row: { id: "new-trip-" + revision, x: 2 + revision % 5, y: 15 + revision % 9 } })
}
