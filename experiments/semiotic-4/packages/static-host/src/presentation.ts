import type { StaticFrame, StaticScene } from "./types.js"

const value = (number: number | null) => number === null ? "Missing" : String(number)

export function staticTable(scene: StaticScene, start = 0) {
  const { title, xLabel, yLabel } = scene.labels
  const missing = new Map(scene.omissions.map(row => [row.id, row.fields]))
  return {
    title,
    caption: title + " data",
    columns: ["ID", xLabel, yLabel, "Status"],
    rows: (start ? scene.rows.slice(start) : scene.rows).map(row => {
      const fields = missing.get(row.id)
      const status = fields ? "Omitted (missing " + fields.join(", ") + ")" : "Plotted"
      const [x, y] = "category" in row ? [row.category, value(row.value)] : [value(row.x), value(row.y)]
      return { id: row.id, cells: [row.id, x, y, status], tooltip: row.id + " · " + xLabel + ": " + x + " · " + yLabel + ": " + y }
    })
  }
}

/** The native SVG is displayed in an image context. Its markup never enters the document. */
export function staticFallback(frame?: StaticFrame) {
  if (!frame) return undefined
  return {
    ...staticTable(frame.scene),
    image: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(frame.svg),
    ...frame.scene.viewport
  }
}
