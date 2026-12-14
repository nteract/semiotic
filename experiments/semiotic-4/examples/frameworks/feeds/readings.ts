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

// Follow load in arrival order. At C it turns back to the left.
export const connectedPoint = ({ id, load, minute }: typeof next) => ({ id, x: load, y: minute })

export const coordinates = { xField: "minute", yField: "load" }

/** A chart with axes and a legend: two series ranked at two times. */
export const ranks = { series: ["A", "B"], rows: [{ id: "morning", values: [1, 3] }, { id: "evening", values: [3, 1] }] }
export const ranked = { plot: { width: 240, height: 160 }, title: "Ranks" }
/** What a page shows of a chart's state: the mark its reader chose. */
export const chosen = (state: { selected: { cells: string[] } | null }) => state.selected ? state.selected.cells[0] : "none"

type ChartKind = "histogram" | "heatmap" | "connected-scatterplot" | "line" | "scatterplot" | "waterfall"
interface ChartHandle { push(row: typeof next): unknown }

export class ChartHandlesByKind {
  private charts = new Map<ChartKind, ChartHandle>()
  constructor(private announce: (mounted: number) => void) {}

  changed(kind: ChartKind, chart: ChartHandle | null) {
    if (chart) this.charts.set(kind, chart)
    else this.charts.delete(kind)
    this.announce(this.charts.size)
  }

  connected(chart: { push(point: ReturnType<typeof connectedPoint>): unknown } | null) {
    this.changed("connected-scatterplot", chart && { push: row => chart.push(connectedPoint(row)) })
  }

  async push() {
    await Promise.all(Array.from(this.charts.values(), chart => chart.push(next)))
    return "Updated " + this.charts.size
  }
}
