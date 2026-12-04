import { createTimeChart } from "./time.mjs"
import { createRectView } from "./rect-view.mjs"
import { waterfallReading } from "./readings.mjs"

/** Cumulative changes in step order or at explicitly timed positions. */
export async function mountWaterfall(container, request = {}, options = {}) {
  const { data, x = "step", plot = { width: 540, height: 240 }, title = "Waterfall",
    description, animation, capacity = 50000, initialValue, positiveColor, negativeColor, gap,
    connectors = false, xField, valueField, ...unknown } = request
  if (typeof connectors !== "boolean") throw TypeError("Expected a boolean connectors option")
  if (Object.keys(unknown).length) throw TypeError("Unknown waterfall option " + Object.keys(unknown)[0])
  if (x !== "step" && x !== "time") throw TypeError("Waterfall x must be step or time")
  if (data !== undefined && !Array.isArray(data)) throw TypeError("Expected a data array")
  let sequence = 0
  function normalize(row, position) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw TypeError("Expected a waterfall row")
    const id = row.id === undefined ? "step-" + (position + 1) : row.id
    const coordinate = xField !== undefined ? row[xField] : x === "time" ? (row.time ?? row.x) : (row.step ?? row.x)
    const time = x === "step" ? position : coordinate instanceof Date ? coordinate.getTime() : coordinate
    const step = x === "step" && coordinate != null ? String(coordinate) : row.category
    const delta = valueField !== undefined ? row[valueField] : Object.hasOwn(row, "value") ? row.value : row.y
    return { id, time, ...(delta !== undefined && { value: delta }), ...(step !== undefined && { category: step }) }
  }
  const owner = await createTimeChart({ chart: "waterfall", plot, capacity, ...(initialValue !== undefined && {initialValue}),
    ...(gap !== undefined && {gap}), ...(positiveColor !== undefined && {positiveColor}),
    ...(negativeColor !== undefined && {negativeColor}), ...(data && { data: data.map(normalize) }) }, { source: options.source })
  sequence = data?.length ?? 0
  let view
  let prior = new Set()
  let showConnectors = connectors
  let latest
  function connectorLines(scene) {
    if (!showConnectors) return []
    const lines = []
    for (let i = 0; i < scene.marks.length - 1; i++) {
      const curr = scene.marks[i]
      const next = scene.marks[i + 1]
      if (curr.cumEnd !== next.baseline) continue
      const y = curr.delta >= 0 ? curr.y : curr.y + curr.height
      lines.push({ x1: curr.x + curr.width, y1: y, x2: next.x, y2: y })
    }
    return lines
  }
  function present(scene, initial = false) {
    latest = scene
    const rows = new Map(scene.rows.map(row => [row.id, row]))
    const ids = new Set(scene.marks.map(mark => mark.id))
    const upsert = scene.marks.map(mark => {
      const row = rows.get(mark.id)
      const step = x === "time" ? row.time : row.category ?? row.id
      const cells = [step, mark.delta, mark.baseline, mark.cumEnd].map(String)
      return { ...mark, baseline: mark.delta >= 0 ? mark.y + mark.height : mark.y, cells,
        value: mark.delta, fingerprint: JSON.stringify([step, mark.delta, mark.cumEnd]),
        label: row.id + " · " + step + " · change " + mark.delta + ", " + mark.baseline + " to " + mark.cumEnd }
    })
    const ticks = { x: [], y: [] }
    if (upsert.length) {
      const stride = Math.max(1, Math.ceil(upsert.length / Math.max(1, Math.floor(plot.width / 90))))
      ticks.x = upsert.filter((_, i) => i % stride === 0).map(m => ({at: m.x + m.width / 2, label: m.cells[0]}))
    }
    if (scene.yDomain) {
      const [lo, hi] = scene.yDomain
      ticks.y = lo === hi ? [{at: plot.height / 2, label: String(lo)}] :
        [{at: plot.height, label: String(lo)}, {at: 0, label: String(hi)}]
    }
    const remove = [...prior].filter(id => !ids.has(id))
    prior = ids
    view.present({revision: scene.revision, upsert, remove, order: [...ids], ticks, initial, lines: connectorLines(scene),
      summary: "Starting balance " + scene.baseline + ". " + upsert.length + " changes drawn from " + rows.size + " retained readings."})
  }
  try {
    view = createRectView(container, { plot, title, description, animation, ...options,
      columns: [x === "time" ? "Time" : "Step", "Change", "Before", "After"] })
    present(owner.snapshot(), true)
    await view.animation?.ready
    return {
      get animation() { return view.animation },
      get presentationError() { return view.presentationError },
      semanticScene(offset, limit) {
        const scene = owner.snapshot()
        return waterfallReading(scene, x, { title, basis: "render", presentation: view.readingPresentation,
          ...view.readingViewport }, offset, limit)
      },
      push(rows) {
        const batch = Array.isArray(rows) ? rows : [rows]
        const scene = owner.push(batch.map((row, i) => normalize(row, sequence + i)))
        sequence += batch.length
        if (batch.length) present(scene)
        else view.present({ revision: scene.revision, sourceChanged: false })
        return scene
      },
      setConnectors(enabled) {
        if (typeof enabled !== "boolean") throw TypeError("Expected a boolean connectors option")
        showConnectors = enabled
        view.present({ revision: latest.revision, lines: connectorLines(latest), sourceChanged: false })
      },
      snapshot: owner.snapshot,
      dispose() { view.dispose(); owner.dispose() }
    }
  } catch (error) {
    view?.dispose()
    owner.dispose()
    throw error
  }
}
