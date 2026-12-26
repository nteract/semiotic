// A deterministic feed of completed handoffs. Each row is a transfer, not a unique book.
const stationColors = { Press: "#267582", Fold: "#a65325", Bind: "#557640", Check: "#785992", Ship: "#3166a1" }
const stations = ["Press", "Fold", "Bind", "Check", "Ship"]
const nodes = stations.map(id => ({ id, group: id }))
export const transfers = [
  [0, 1, 0, 4, 54], [0, 1, 2, 6, 32], [1, 2, 4, 8, 48], [0, 1, 5, 9, 74],
  [1, 2, 6, 11, 26], [2, 3, 8, 12, 42], [1, 2, 9, 13, 62], [3, 4, 12, 14, 38],
  [3, 2, 12, 15, 13], [2, 3, 11, 16, 24], [0, 1, 13, 17, 68], [2, 3, 13, 18, 57],
  [3, 4, 16, 19, 21], [2, 3, 15, 20, 12], [1, 2, 17, 21, 61], [3, 4, 18, 22, 52],
  [0, 1, 18, 23, 36], [3, 2, 20, 24, 8], [2, 3, 21, 25, 49], [1, 2, 23, 26, 31],
  [3, 4, 25, 27, 45], [2, 3, 24, 28, 17], [3, 4, 28, 30, 15], [2, 3, 26, 32, 29]
].map(([from, to, startTime, endTime, value], index) => ({
  id: "Run " + (101 + index), source: stations[from], target: stations[to], startTime, endTime, value
}))

export const firstFrame = 12
export const bins = { start: 0, step: 20, bins: 4 }
export const ranges = Array.from({ length: bins.bins }, (_, start) =>
  Array.from({ length: bins.bins - start }, (_, offset) => [start * bins.step, (start + offset + 1) * bins.step])
).flat()
export const fullRange = [0, bins.bins * bins.step]
export const inRange = (edge, [lo, hi]) => edge.value >= lo && edge.value < hi
export const histogramRows = edges => edges.map(({ id, value, source }) => ({ id, x: value, station: source }))
export const bubbleRows = edges => edges.map(({ id, value, startTime, endTime, source }) => ({
  id, x: endTime, y: value, size: endTime - startTime, category: source
}))

// Histograms sort their categories. Bubbles use first appearance, which can change after a brush.
const stationTheme = order => ({ version: 1, colors: { categorical: order.map(name => stationColors[name]) } })
const sources = edges => [...new Set(edges.map(edge => edge.source))]
const batchBins = { x: bins, categoryField: "station" }
const batchSource = edges => ({ ...batchBins, idField: "id", xField: "x", data: histogramRows(edges) })
const batchView = edges => ({
  ...batchBins, categoryLayout: "stacked", theme: stationTheme(sources(edges).sort()),
  styleRules: [{ when: { field: "value", gt: 0 }, style: { stroke: "#ffffff", strokeWidth: 2 } }]
})

export function browserRequests(edges, width) {
  const small = { width: Math.max(110, width.side - 94), height: 166 }
  return {
    process: { nodes, edges, title: "Bindery handoffs", legend: false, theme: stationTheme(stations),
      plot: { width: Math.max(110, width.flow - 112), height: 302 },
      axes: { x: { label: "Minutes into shift" } } },
    histogram: { title: "Transfers by size and source station", ...batchSource(edges), ...batchView(edges), plot: small,
      axes: { x: { label: "Books per transfer", brush: true } } },
    bubble: { title: "Batches over time", plot: small, legend: false, theme: stationTheme(sources(edges)),
      axes: { x: { label: "Minute completed" }, y: { label: "Books" } },
      data: { rows: bubbleRows(edges) } }
  }
}

export const nativePlot = { width: 336, height: 170 }

export function nativeRequests(edges, range) {
  const selected = edges.filter(edge => inRange(edge, range))
  const plot = nativePlot
  return {
    ProcessSankey: { kind: "process", nodes, edges: selected, theme: stationTheme(stations), plot: { width: 890, height: 302 } },
    Histogram: {
      source: { chart: "histogram", ...batchSource(edges) },
      view: { chart: "histogram", plot, ...batchView(edges) }
    },
    BubbleChart: { version: 1, chart: "bubble", plot, theme: stationTheme(sources(selected)), data: { rows: bubbleRows(selected) } }
  }
}
