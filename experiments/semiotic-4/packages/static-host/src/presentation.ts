import type { StaticFrame, StaticScene, SemanticRow } from "./types.js"

const value = (cell: string | number | null) => cell === null ? "Missing" : String(cell)

export function staticTable(scene: StaticScene, start = 0, limit = scene.rows.length, observations?: SemanticRow<string>[], interactive = false) {
  const { title, xLabel: xAxis, yLabel: yAxis } = scene.labels
  // Table cells keep category before measure in both orientations.
  const [xLabel, yLabel] = scene.orientation === "horizontal" ? [yAxis, xAxis] : [xAxis, yAxis]
  const missing = observations ? undefined : new Map(scene.omissions.map(row => [row.id, row.fields]))
  return {
    title,
    caption: title + " data" + (scene.sortDescription ? ". " + scene.sortDescription : ""),
    columns: ["ID", ...(scene.series ? ["Series"] : []), xLabel, yLabel, "Status"],
    rows: scene.rows.slice(start, start + limit).map((row, i) => {
      const item = observations?.[i]
      const fields = item?.missing ?? missing?.get(row.id)
      const w = "window" in row && row.window
      const window = w ? "[" + w.start + ", " + w.end + "), " + w.count + " observations, " + (w.partial ? "partial" : "complete") +
        (w.sampleRange ? ", sample range " + w.sampleRange.minimum + " to " + w.sampleRange.maximum : "") : ""
      const state = scene.dataStates && Object.hasOwn(scene.dataStates, row.id) ? scene.dataStates[row.id] : undefined
      const status = fields?.length ? "Omitted (missing " + fields.join(", ") + ")" : [window || "Plotted", state].filter(Boolean).join(" · ")
      const raw = item ? item.cells : "category" in row ? [row.category, row.value] : [row.x, row.y]
      const text = scene.displayCells?.[start + i]
      const x = text?.[0] ?? value(raw[0])
      const y = text?.[1] ?? value(raw[1])
      const identity = "series" in row && row.series ? [row.id, row.series] : [row.id]
      return { id: row.id, ...(interactive && { selectable: !fields?.length }), cells: [...identity, x, y, status], tooltip: identity.join(" · ") + " · " + xLabel + ": " + x + " · " + yLabel + ": " + y + (window ? " · " + window : "") + (state ? " · " + state : "") }
    })
  }
}

/** The native SVG is displayed in an image context. Its markup never enters the document. */
export function staticFallback(frame?: StaticFrame) {
  if (!frame) return undefined
  return {
    ...staticTable(frame.scene),
    ...(frame.scene.annotations?.length && {
      title: [frame.scene.labels.title, ...frame.scene.annotations.map(note => note.label)].join(". "),
    }),
    image: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(frame.svg),
    ...frame.scene.viewport
  }
}
