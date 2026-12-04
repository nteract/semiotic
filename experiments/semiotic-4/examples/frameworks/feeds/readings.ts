export const readings = [
  { id: "A", x: 1, y: 2, value: 2, minute: 10, load: 6 },
  { id: "B", x: 2, y: 1, value: 1, minute: 20, load: 9 },
]
const next = { id: "C", x: 3, y: 3, value: 3, minute: 30, load: 4 }
/** What "Replace readings" hands every chart: the first two readings and a new one. */
export const replaced = [...readings, { id: "D", x: 4, y: 4, value: 4, minute: 40, load: 5 }]
const axis = { start: 0, step: 1, bins: 5 }
export const histogram = { x: axis }
export const heatmap = { x: axis, y: axis }

export const coordinates = { xField: "minute", yField: "load" }

type ChartKind = "histogram" | "heatmap" | "line" | "scatterplot" | "waterfall"
interface ChartHandle { push(row: typeof next): unknown }

export class ChartHandlesByKind {
  private charts = new Map<ChartKind, ChartHandle>()
  constructor(private announce: (mounted: number) => void) {}

  changed(kind: ChartKind, chart: ChartHandle | null) {
    if (chart) this.charts.set(kind, chart)
    else this.charts.delete(kind)
    this.announce(this.charts.size)
  }

  async push() {
    await Promise.all(Array.from(this.charts.values(), chart => chart.push(next)))
    return "Updated " + this.charts.size
  }
}
