import { encode, loadEngine } from "./engine.mjs"
import { animateOwner, animationOptions, countMarkId, countMarks, needsMarks } from "./animation.mjs"

// Mirror Axis::interval and CountScene::geometry in the Rust presentation.
// Use the resolved binary64 edges, including closure and overflow. A slot
// may stand for another interval after either axis moves.
function interval(dimension) {
  if (!dimension) return null
  if ("category" in dimension) return dimension.category
  if (dimension.upper === null) return "≥ " + dimension.lower
  return "[" + dimension.lower + ", " + dimension.upper + (dimension.upperInclusive ? "]" : ")")
}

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
  return (start, limit, sourceRevision = frame.revision) => {
    const offset = Math.min(start, totalRows)
    const end = Math.min(totalRows, offset + limit)
    const rows = []
    for (let i = offset; i < end; i++) {
      const group = groups?.[i]
      const bin = group?.bin ?? occupied[i]
      const count = group?.count ?? frame.counts[bin]
      const dimensions = [dimension(x, bin % x.bins, config.xField, config.autoX)]
      if (y) dimensions.push(dimension(y, Math.floor(bin / x.bins), config.yField, false))
      const id = config.autoX || (y && config.autoY)
        ? "range:" + JSON.stringify([interval(dimensions[0]), interval(dimensions[1]), group?.category ?? null])
        : group ? "group:" + JSON.stringify([bin, group.category]) : "bin:" + bin
      rows.push({ rowIndex: i, id,
        dimensions, ...(group && { group: { field: config.categoryField, category: group.category } }),
        count, value: group?.value ?? frame.values?.[bin] ?? count })
    }
    return { version: 1, sourceRevision, component: y ? "Heatmap" : "Histogram",
      basis: "aggregate", geometry: "unavailable", aggregation: config.aggregation,
      observations: { retained: frame.retained, counted: frame.counted, omitted: frame.omitted },
      offset, nextOffset: end < totalRows ? end : null, totalRows, rows }
  }
}

export async function createCountChart(request, options = {}) {
  const { animation, ...inputRequest } = request
  options = animationOptions(options, animation)
  const input = encode(inputRequest)
  const automatic = axis => axis?.start === undefined && axis?.categories == null
  const binConfig = { xField: request.xField ?? "x", yField: request.yField ?? "y",
    categoryField: request.categoryField, autoX: automatic(request.x), autoY: automatic(request.y),
    aggregation: request.aggregation ?? (request.valueField === undefined ? "count" : "sum") }
  let readBins, revision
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
      // An empty push advances the revision but can reuse the occupied index.
      revision = update.revision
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
    // Both exports follow the native occupied-bin order, including grouped
    // histograms. Join once across the full window, independent of table paging.
    function contributions(operation) {
      const { revision: sourceRevision, groups, omitted } = JSON.parse(engine.call(operation))
      readBins ??= binReader(snapshot(), binConfig)
      const page = readBins(0, groups.length, revision)
      if (page.sourceRevision !== sourceRevision || page.totalRows !== groups.length ||
          page.observations.omitted !== omitted.length) throw Error("Inconsistent contribution frame")
      for (const row of page.rows) {
        if (groups[row.rowIndex].length !== row.count) throw Error("Inconsistent contribution count")
      }
      return { page, groups, omitted }
    }
    return {
      animation: motion?.controller,
      get presentationError() { return motion?.error ?? null },
      push(rows) { return write(rows, false) },
      reset(rows = []) { return write(["reset", rows], true) },
      clear() { return write(["reset", []], true) },
      snapshot,
      contributorFrame() {
        const { page, groups, omitted } = contributions("feed_contributors")
        const marks = page.rows.map(({ id, rowIndex }) => ({ id, members: groups[rowIndex] }))
        return { sourceRevision: page.sourceRevision, marks, omitted }
      },
      binTrace({ unit } = {}) {
        if (typeof unit !== "string" || !unit.trim()) throw TypeError("Supply a unit for the binned measure")
        const { page, groups: members, omitted } = contributions("feed_bin_trace")
        const { sourceRevision, component, aggregation, observations } = page
        const inputs = new Array(observations.retained)
        for (const [index, sourceId, value, omission] of omitted) inputs[index] = { sourceId, value, omission }
        const groups = page.rows.map(({ id: markId, rowIndex, dimensions, group, count, value }) => {
          const sourceIds = members[rowIndex].map(([index, sourceId, weight]) => {
            inputs[index] = { sourceId, value: weight, markId }
            return sourceId
          })
          return { markId, sourceIds, dimensions, ...(group && { group }), count, value,
            ...(aggregation === "mean" && { meanDivisor: count }) }
        })
        return { revision: sourceRevision, component, unit, aggregate: aggregation, observations, inputs, groups }
      },
      observationPage(offset = 0, limit = 100) {
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
            !Number.isInteger(limit) || limit < 1 || limit > 512) throw RangeError("Invalid bin page")
        readBins ??= binReader(snapshot(), binConfig)
        return readBins(offset, limit, revision)
      },
      dispose() { readBins = undefined; motion?.controller.dispose(); cells?.clear(); engine.dispose() }
    }
  } catch (error) {
    engine.dispose()
    throw error
  }
}
