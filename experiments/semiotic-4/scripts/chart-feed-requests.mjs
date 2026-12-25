// The request each chart-feeds mount is opened with, and the data that replaces
// it, for the checks that ask the same questions of every mount.
import { corpus, plot } from "../graduation/chart-solvers/corpus.mjs"
import { frameworkCharts } from "../packages/layout-feed/framework-charts.mjs"
import { enrollment, studio } from "../examples/record-lessons.mjs"

// The five record views share an immediate, responsive SVG surface.
// The other mounts take the explicit plot size and chart furniture options.
const records = new Set(["intersections", "parallel-coordinates", "trajectories", "weighted-matrix", "weighted-network"])
export const recordCharts = frameworkCharts.filter(([kind]) => records.has(kind))
// A scatterplot matrix is a composition of linked plots and histograms, each a furnished chart of
// its own. check-scatterplot-matrix.mjs asks it the questions the sweeps ask of one chart.
const composed = new Set(["scatterplot-matrix"])
export const composedCharts = frameworkCharts.filter(([kind]) => composed.has(kind))
export const furnishedCharts = frameworkCharts.filter(([kind]) => !records.has(kind) && !composed.has(kind))

const solved = chart => { const [, data] = corpus.find(([id]) => id === chart); return [{ plot, data: data(false) }, data(true)] }
const tree = [{ id: "root" }, { id: "A", parent: "root" }, { id: "B", parent: "root", value: 3 },
  { id: "A1", parent: "A", value: 2 }, { id: "A2", parent: "A", value: 1 }, { id: "A3", parent: "A", value: 4 }]
const grown = [...tree, { id: "B1", parent: "A", value: 5 }]
const net = { nodes: [{ id: "North" }, { id: "South" }, { id: "East" }, { id: "West" }], edges: [
  { id: "ns", source: "North", target: "South", value: 5 }, { id: "ne", source: "North", target: "East", value: 2 },
  { id: "sw", source: "South", target: "West", value: 4 }, { id: "ew", source: "East", target: "West", value: 3 }] }
const rewired = { nodes: net.nodes, edges: [...net.edges.slice(0, 3), { id: "nw", source: "North", target: "West", value: 6 }] }
// The same transfers, each with the times it ran between.
const timed = ({ nodes, edges }) => ({ nodes, edges: edges.map((edge, i) => ({ ...edge, startTime: i * 2, endTime: i * 2 + 3 })) })
const waits = Array.from({ length: 60 }, (_, i) => ({ x: (i * 37) % 60, team: ["Triage", "Imaging", "Pharmacy"][i % 3] }))
const cells = []
for (let x = 0; x < 5; x++) for (let y = 0; y < 4; y++) cells.push({ x, y, value: (x * 3 + y * 5) % 11 })
const steps = [{ id: "Open", value: 20 }, { id: "Sales", value: 14 }, { id: "Costs", value: -9 }, { id: "Tax", value: -4 }]
const own = {
  "geo-frame": [{ data: { points: [{ id: "west", position: [-12, 20], value: 2 },
    { id: "east", position: [12, 20], value: 5 }] } }, { points: [{ id: "central", position: [0, 20], value: 4 }] }],
  "geo-custom-chart": [{ layout: "identity", data: { points: [{ id: "island", position: [8, 30], value: 4 },
    { id: "port", position: [12, 30], value: 5 }] } }, { points: [{ id: "jetty", position: [9, 30], value: 3 }] }],
  histogram: [{ x: { start: 0, step: 10, bins: 6 }, categoryField: "team", data: waits }, waits.slice(0, 40)],
  heatmap: [{ x: { start: 0, step: 1, bins: 5 }, y: { start: 0, step: 1, bins: 4 }, data: cells }, cells.slice(0, 12)],
  waterfall: [{ data: steps }, [...steps, { id: "Grant", value: 6 }]],
  treemap: [{ nodes: tree }, grown],
  bubble: [{ data: { rows: [{ id: "North", x: 2, y: 8, size: 1 }, { id: "East", x: 11, y: 14, size: 3 }, { id: "South", x: 18, y: 3, size: 6 }] } },
    { rows: [{ id: "North", x: 2, y: 8, size: 1 }, { id: "West", x: 6, y: 17, size: 2 }] }],
  quadrant: [{ data: { threshold: [0, 0], rows: [{ id: "a", x: -8, y: 12 }, { id: "b", x: 6, y: 9 }, { id: "c", x: 3, y: -14 }] } },
    { threshold: [0, 0], rows: [{ id: "a", x: -8, y: 12 }, { id: "d", x: -5, y: -4 }] }],
  candlestick: [{ data: { rows: [{ id: "Mon", x: 1, open: 12, high: 19, low: 10, close: 17 }, { id: "Tue", x: 2, open: 17, high: 18, low: 11, close: 13 },
    { id: "Wed", x: 3, open: 13, high: 22, low: 12, close: 21 }] } },
    { rows: [{ id: "Mon", x: 1, open: 12, high: 19, low: 10, close: 17 }, { id: "Thu", x: 4, open: 21, high: 23, low: 15, close: 16 }] }],
  radar: [{ data: { series: ["Speed", "Reach", "Depth", "Cost"], rows: [{ id: "Plan A", values: [4, 3, 5, 2] }, { id: "Plan B", values: [2, 5, 3, 4] }] } },
    { series: ["Speed", "Reach", "Depth", "Cost"], rows: [{ id: "Plan C", values: [1, 2, 3, 4] }] }],
  "scatterplot-matrix": [{ data: { series: ["height", "weight", "age"], rows: [{ id: "p", values: [1, 2, 3] }, { id: "q", values: [3, 1, 2] }, { id: "r", values: [2, 3, 1] }] } },
    { series: ["height", "weight", "age"], rows: [{ id: "p", values: [1, 2, 3] }, { id: "s", values: [2.5, 2.2, 2.8] }] }],
  tree: [{ nodes: tree }, grown], "circle-pack": [{ nodes: tree }, grown], orbit: [{ nodes: tree }, grown],
  network: [{ data: net }, rewired],
  plot: [{ data: [{ id: "a", x: 1, y: 8 }, { id: "b", x: 6, y: 4 }, { id: "c", x: 9, y: 12 }] },
    [{ id: "a", x: 3, y: 5 }, { id: "d", x: 6, y: 1 }]],
  chord: [net, rewired], sankey: [net, rewired], process: [timed(net), timed(rewired)]
}
/** The request `kind` is mounted with, and the data a later `reset` gives it. */
export function chartFeedRequest(kind) {
  if (records.has(kind)) return [{ ...studio, data: enrollment() }, enrollment(true)]
  return own[kind] ?? solved(kind)
}
