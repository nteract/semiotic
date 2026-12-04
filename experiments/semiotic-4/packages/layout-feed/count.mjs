import { encode, loadEngine } from "./engine.mjs"
import { animateOwner, animationOptions, countMarkId, countMarks, needsMarks } from "./animation.mjs"

// Construct this index on the first observation request of a revision. Dense
// native counts are inspected once; page reads allocate only the returned rows.
function binReader(frame, config) {
  const { x, y, groups } = frame
  const occupied = []
  if (!groups) frame.counts.forEach((count, bin) => { if (count) occupied.push(bin) })
  const totalRows = groups?.length ?? occupied.length
  function dimension(axis, index, field, includeUpper) {
    if (axis.categories) return { field, index, category: axis.categories[index] }
    const edge = i => axis.firstBin === undefined ? axis.start + i * axis.step : (axis.firstBin + i) * axis.step
    const last = index === axis.bins - 1 && axis.firstBin === undefined
    // Fixed heatmap axes send overflow to the last cell. Trailing windows have
    // two finite edges; an auto-ranged histogram includes its observed maximum.
    const upper = last && y ? null : edge(index + 1)
    return { field, index, lower: edge(index), upper, upperInclusive: upper !== null && last && includeUpper }
  }
  return (start, limit) => {
    const offset = Math.min(start, totalRows)
    const end = Math.min(totalRows, offset + limit)
    const rows = []
    for (let i = offset; i < end; i++) {
      const group = groups?.[i]
      const bin = group?.bin ?? occupied[i]
      const count = group?.count ?? frame.counts[bin]
      const dimensions = [dimension(x, bin % x.bins, config.xField, config.autoX)]
      if (y) dimensions.push(dimension(y, Math.floor(bin / x.bins), config.yField, false))
      rows.push({ rowIndex: i, id: group ? "group:" + JSON.stringify([bin, group.category]) : "bin:" + bin,
        dimensions, ...(group && { group: { field: config.categoryField, category: group.category } }),
        count, value: group?.value ?? frame.values?.[bin] ?? count })
    }
    return { version: 1, sourceRevision: frame.revision, component: y ? "Heatmap" : "Histogram",
      basis: "aggregate", geometry: "unavailable", aggregation: config.aggregation,
      observations: { retained: frame.retained, counted: frame.counted, omitted: frame.omitted },
      offset, nextOffset: end < totalRows ? end : null, totalRows, rows }
  }
}

export async function createCountChart(request, options = {}) {
  const { animation, ...inputRequest } = request
  options = animationOptions(options, animation)
  const input = encode(inputRequest)
  const binConfig = { xField: request.xField ?? "x", yField: request.yField ?? "y",
    categoryField: request.categoryField, autoX: request.x?.start === undefined,
    aggregation: request.aggregation ?? (request.valueField === undefined ? "count" : "sum") }
  let readBins
  const engine = await loadEngine(options.source ?? new URL("./dist/count-feed.wasm", import.meta.url))
  try {
    const initial = engine.call("feed_open", input)
    const snapshot = () => JSON.parse(engine.call("feed_snapshot"))
    const indexMarks = needsMarks(options.animation) && !options.projectAnimation
    const frame = indexMarks || options.onInitialFrame ? JSON.parse(initial) : undefined
    // Only occupied cells need an animation identity. Reuse this first native
    // snapshot for a mounted renderer as well as for the headless projection.
    const cells = indexMarks ? new Map() : undefined
    if (cells) frame.counts.forEach((n, i) => { if (n) cells.set(i, n) })
    const scene = cells && { x: frame.x, y: frame.y, capacity: frame.capacity }
    options.onInitialFrame?.(frame)
    const motion = await animateOwner(options, () => countMarks(cells, scene, options.animationPlot), snapshot)

    function write(payload, reset) {
      const update = JSON.parse(engine.call("feed_push", encode(payload)))
      if (update.work.offered || reset) readBins = undefined
      if (motion && (update.work.offered || reset)) {
        if (cells) {
          if (update.axes) Object.assign(scene, update.axes)
          for (const [i, n] of update.changes) {
            if (n) cells.set(i, n)
            else cells.delete(i)
          }
        }
        if (cells && !reset && !update.axes && !motion.error && motion.controller.canPatch) {
          const upsert = [], remove = []
          for (const cell of update.changes) {
            if (cell[1]) upsert.push(cell)
            else remove.push(countMarkId(cell[0], scene))
          }
          motion.patch(countMarks(upsert, scene, options.animationPlot), remove)
        } else {
          const trailing = update.axes?.x.firstBin !== undefined || update.axes?.y?.firstBin !== undefined
          motion.update(reset || Boolean(update.axes && !trailing))
        }
      }
      return update
    }
    return {
      animation: motion?.controller,
      get presentationError() { return motion?.error ?? null },
      push(rows) { return write(rows, false) },
      reset(rows = []) { return write(["reset", rows], true) },
      clear() { return write(["reset", []], true) },
      snapshot,
      observationPage(offset = 0, limit = 100) {
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
            !Number.isInteger(limit) || limit < 1 || limit > 512) throw RangeError("Invalid bin page")
        readBins ??= binReader(snapshot(), binConfig)
        return readBins(offset, limit)
      },
      dispose() { readBins = undefined; motion?.controller.dispose(); cells?.clear(); engine.dispose() }
    }
  } catch (error) {
    engine.dispose()
    throw error
  }
}
