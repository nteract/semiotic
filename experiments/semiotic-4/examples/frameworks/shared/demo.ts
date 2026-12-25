import type { InputRow, ScatterInput } from "@semiotic-experiment/scatter-host"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"

export const tripChart = {
  version: 3, capacity: 7, idType: "string", plot: { width: 520, height: 260 },
  title: "Morning bike trips", axes: { x: { label: "Distance (km)" }, y: { label: "Travel time (min)" } }, seriesLabel: "Recorded trips"
} satisfies ScatterInput

export const trips: InputRow[] = [
  { id: "trip-02", x: 3, y: 17 }, { id: "trip-03", x: 1.8, y: 14 },
  { id: "trip-04", x: 5.5, y: 26 }, { id: "trip-05", x: 4.2, y: 19 },
  { id: "trip-06", x: 4.8, y: 24 }, { id: "trip-07", x: 2.1, y: null }, { id: "trip-08", x: 6.2, y: 28 }
]

export function appendTrip(chart: FrameworkScatter) {
  const revision = chart.committedRevision
  return chart.push({ id: "new-trip-" + revision, x: 2 + revision % 5, y: 15 + revision % 9 })
}
