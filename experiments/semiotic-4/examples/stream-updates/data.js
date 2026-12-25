// Deterministic example records let a batch and four individual calls reach the same input.
const volumes = [0, 16, 4, 12, 8, 6, 14, 2, 20, 12, 8, 10, 16, 2, 18, 4]
const lanes = ["North", "South"]
export const recordLimit = volumes.length
export const capacity = 8
export const plot = { width: 384, height: 176 }
export const metadata = {
  histogram: [
    "Sorting delays",
    "The histogram counts delays in fixed intervals for the latest eight shipments. Delays outside the displayed intervals are omitted."
  ],
  heatmap: [
    "Delay and load",
    "Each cell counts recent shipments in a delay and load interval. The last row and column also include values above the final edge."
  ],
  scatter: [
    "Shipment timing",
    "The scatterplot keeps the eight latest readings. A new extreme also changes the axes of retained points."
  ],
  line: [
    "Sorting time by arrival",
    "Missing readings split the line. The next observed value starts a new segment."
  ],
  bar: [
    "Difference from target",
    "Each bar shows how far one shipment falls above or below its target."
  ],
  network: [
    "Shipments by destination",
    "Each arrival adds a shipment node and a dependency on its sorting lane. Rust recomputes the graph layout."
  ],
  physics: [
    "Loads by sorting lane",
    "Each disk holds up to four units from one shipment. New loads can move disks already on the board."
  ]
}
export function dataFor(family, start, end) {
  const rows = Array.from({ length: end - start }, (_, j) => {
    const i = start + j,
      id = "S" + (i + 1),
      lane = lanes[i % 2],
      v = volumes[i]
    if (family === "histogram") return { x: i === 5 ? null : v }
    if (family === "heatmap") return { x: v, y: i === 5 ? null : (i * 3) % 10 }
    if (family === "scatter")
      return {
        id: i + 1,
        x: v,
        y: [0, 16, 12, 4, 8, 14, 6, 2, 20, 4, 10, 12, 8, 0, 16, 2][i]
      }
    if (family === "line") return { id, x: i + 1, y: i === 5 ? null : v }
    if (family === "bar") return { id, category: id, value: v - 8 }
    if (family === "physics") return { id, category: lane, value: 1 + (v % 7) }
    return { id, label: id, group: lane }
  })
  if (family !== "network") return rows
  return {
    nodes: [
      ...(start === 0 ? lanes.map((id) => ({ id, group: id })) : []),
      ...rows
    ],
    edges: rows.map((n) => ({
      id: n.id + "-" + n.group,
      source: n.id,
      target: n.group,
      value: 1
    }))
  }
}
export function config(family, data) {
  if (["histogram", "heatmap"].includes(family))
    return {
      chart: family,
      capacity,
      x: { start: 0, step: 4, bins: 4 },
      ...(family === "heatmap" ? { y: { start: 0, step: 2, bins: 4 } } : {}),
      data
    }
  if (family === "network") return { kind: "dag", budget: 16, ...data }
  if (family === "physics")
    return {
      version: 1,
      priority: "separation",
      budget: 40,
      recipe: { chart: "UnitPileChart", spec: { unitValue: 4, data } }
    }
  const furniture = {
    title: metadata[family][0],
    axes: {
      x: { label: family === "bar" ? "Shipment" : "Arrival" },
      y: { label: family === "bar" ? "Difference" : "Minutes" }
    },
    seriesLabel: "Shipments"
  }
  if (family === "scatter") return { version: 3, capacity, plot, ...furniture, data }
  return { version: 4, chart: family, plot, ...furniture, data }
}
