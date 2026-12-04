import { createCountChart } from "./count.mjs"
import { createRectView } from "./rect-view.mjs"
import { readingPage } from "./readings.mjs"

const number = value => String(Number(value.toPrecision(12)))
const edge = (axis, index) => axis.firstBin === undefined ? axis.start + index * axis.step : (axis.firstBin + index) * axis.step
const compareCategory = (a, b) => a === b ? 0 : a === null ? -1 : b === null || a > b ? 1 : -1
function interval(axis, index, overflow, includeUpper = false) {
  if (axis.categories) return axis.categories[index]
  const lower = String(edge(axis, index))
  const last = axis.firstBin === undefined && index === axis.bins - 1
  if (overflow && last) return "≥ " + lower
  return "[" + lower + ", " + edge(axis, index + 1) + (includeUpper && last ? "]" : ")")
}
function axisTicks(axis, size, reverse = false) {
  const steps = Math.min(axis.bins, Math.max(1, Math.floor(size / 88)))
  if (axis.categories) {
    return Array.from({ length: steps }, (_, i) => {
      const index = steps === 1 ? 0 : Math.round(i * (axis.bins - 1) / (steps - 1))
      const position = size * (index + 0.5) / axis.bins
      return { at: reverse ? size - position : position, label: axis.categories[index] }
    })
  }
  return Array.from({ length: steps + 1 }, (_, i) => {
    const index = Math.round(i * axis.bins / steps)
    const position = size * index / axis.bins
    return { at: reverse ? size - position : position, label: number(edge(axis, index)) }
  })
}
function categoryFill(category) {
  let hue = 0
  for (const ch of category ?? "") hue = (hue * 31 + ch.codePointAt(0)) % 360
  return category === null ? "#68747d" : "hsl(" + hue + " 55% 39%)"
}
function color(value, min, max) {
  const t = value < 0 ? value / min : max ? value / max : 0
  const start = [227, 237, 237]
  const end = value < 0 ? [153, 62, 28] : [10, 84, 102]
  return "rgb(" + start.map((s, i) => Math.round(s + (end[i] - s) * t)).join(" ") + ")"
}
function updateFrequency(map, key, delta) {
  const n = (map.get(key) ?? 0) + delta
  if (n) map.set(key, n)
  else map.delete(key)
}

/** Mount a histogram or heatmap backed by the same native owner used for headless counts. */
export async function mountCountChart(container, request, options = {}) {
  const { categoryLayout = "stacked", ...source } = request
  const { chart, categoryField, xField = "X", yField = "Y", valueField,
    aggregation = valueField === undefined ? "count" : "sum" } = source
  const grouped = chart === "histogram" && categoryField !== undefined
  const stacked = grouped && categoryLayout === "stacked"
  if (!["stacked", "grouped"].includes(categoryLayout)) throw new TypeError("Unknown categoryLayout")
  const heat = chart === "heatmap"
  const autoX = request.x?.start === undefined && !request.x?.categories
  const automatic = autoX || (heat && request.y?.start === undefined && !request.y?.categories)
  const metric = aggregation === "sum" ? "Sum" : aggregation === "mean" ? "Mean" : "Count"
  const columns = [xField, ...(heat ? [yField] : []), ...(grouped ? [categoryField] : []),
    "Count", ...(aggregation === "count" ? [] : [metric + (valueField ? " of " + valueField : "")])]
  const { plot = { width: 440, height: 200 }, title = heat ? "Heatmap" : "Histogram", description } = options
  if (heat && options.showValues !== undefined && typeof options.showValues !== "boolean")
    throw new TypeError("Expected a boolean showValues option")
  let showValues = heat && options.showValues === true
  let frame, reading
  const owner = await createCountChart(source, { source: options.source, animation: false, onInitialFrame: initial => { frame = initial } })
  let view
  try {
    view = createRectView(container, { ...options, title, plot, description, columns,
      compareMarks: (a, b) => a.bin - b.bin || compareCategory(a.category, b.category),
      animation: options.animation === undefined ? request.animation : options.animation })
  } catch (error) { owner.dispose(); throw error }
  let x = frame.x, y = frame.y
  const records = new Map()
  // A native slot can represent a different interval after an automatic rebin.
  const presentedIds = new Map()
  const categories = new Map()
  const changedCategories = new Set()
  const stacks = new Map(), dirtyStacks = new Set()
  const positive = new Map(), negative = new Map()
  let categorySlot = new Map(), minimum, maximum
  function track(record, delta) {
    if (stacked) return
    if (grouped) {
      updateFrequency(categories, record.category, delta)
      changedCategories.add(record.category)
    }
    if (record.value !== 0) {
      // The number of occupied exponents is bounded by the floating-point format, even for a million-cell grid.
      updateFrequency(record.value < 0 ? negative : positive, Math.ceil(Math.log2(Math.abs(record.value))), delta)
    }
  }
  function save(id, record, dirty) {
    const prior = records.get(id)
    if (prior) track(prior, -1)
    if (record.count) {
      records.set(id, record)
      track(record, 1)
    } else records.delete(id)
    if (prior || record.count) dirty.add(id)
    if (stacked) {
      let stack = stacks.get(record.bin)
      if (!stack) { stack = { ids: new Set(), high: 0, low: 0 }; stacks.set(record.bin, stack) }
      if (record.count) stack.ids.add(id)
      else stack.ids.delete(id)
      dirtyStacks.add(record.bin)
    }
  }
  function updateStacks(dirty) {
    for (const bin of dirtyStacks) {
      const stack = stacks.get(bin)
      if (stack.high) updateFrequency(positive, Math.ceil(Math.log2(stack.high)), -1)
      if (stack.low) updateFrequency(negative, Math.ceil(Math.log2(-stack.low)), -1)
      stack.high = 0
      stack.low = 0
      const ids = Array.from(stack.ids).sort((a, b) => compareCategory(records.get(a).category, records.get(b).category))
      for (const id of ids) {
        const record = records.get(id)
        const side = record.value < 0 ? "low" : "high"
        const base = stack[side]
        if (base !== record.base) dirty.add(id)
        record.base = base
        stack[side] += record.value
      }
      if (stack.high) updateFrequency(positive, Math.ceil(Math.log2(stack.high)), 1)
      if (stack.low) updateFrequency(negative, Math.ceil(Math.log2(-stack.low)), 1)
      if (!ids.length) stacks.delete(bin)
    }
    dirtyStacks.clear()
  }
  const groupId = ({ bin, category }) => "group:" + JSON.stringify([bin, category])
  function scaleExtent(frequencies) {
    return frequencies.size ? Math.min(Number.MAX_VALUE, 2 ** Math.max(...frequencies.keys())) : 0
  }
  function geometry(id) {
    const { bin, count, value, category, base = 0 } = records.get(id)
    const cellWidth = plot.width / x.bins
    let left = (bin % x.bins) * cellWidth, width = cellWidth
    const labels = [interval(x, bin % x.bins, heat, autoX)]
    let top, height, baseline, fill
    if (heat) {
      const row = Math.floor(bin / x.bins)
      height = plot.height / y.bins
      top = plot.height - (row + 1) * height
      labels.push(interval(y, row, true))
      fill = color(value, minimum, maximum)
    } else {
      if (grouped) {
        if (!stacked) {
          width /= categorySlot.size
          left += width * categorySlot.get(category)
        }
        labels.push(category ?? "Uncategorized")
      }
      const scale = Math.max(maximum, -minimum)
      const span = maximum / scale - minimum / scale
      const pixels = v => plot.height * (maximum / scale - v / scale) / span
      baseline = pixels(base)
      const end = pixels(base + value)
      top = Math.min(baseline, end)
      height = Math.abs(baseline - end)
      if (!height) { height = Math.min(1, plot.height); top = Math.min(top, plot.height - height) }
      fill = grouped ? categoryFill(category) : "#267582"
    }
    const identity = automatic ? "range:" + JSON.stringify([labels[0], heat ? labels[1] : null, grouped ? category : null]) : id
    labels.push(String(count))
    if (aggregation !== "count") labels.push(String(value))
    return { id: identity, bin, category, x: left, y: top, width, height, count, value, baseline, fill, cells: labels,
      fingerprint: JSON.stringify(labels), ...(grouped ? { group: JSON.stringify(category) } : {}) }
  }
  function valueLabels() {
    if (!showValues) return []
    const labels = []
    for (const id of records.keys()) {
      const mark = geometry(id)
      labels.push({ id: mark.id, text: String(aggregation === "count" ? mark.count : mark.value),
        x: mark.x, y: mark.y, width: mark.width, height: mark.height, fill: mark.fill })
    }
    return labels
  }
  function present(summary, dirty, { initial = false, axesChanged = false, sourceChanged = true } = {}) {
    reading = { revision: summary.revision, retained: summary.retained, counted: summary.counted, omitted: summary.omitted }
    let full = initial || axesChanged
    if (stacked) updateStacks(dirty)
    if (grouped && !stacked && (categories.size !== categorySlot.size || Array.from(changedCategories).some(key => categories.has(key) !== categorySlot.has(key)))) {
      const sorted = Array.from(categories.keys()).sort(compareCategory)
      categorySlot = new Map(sorted.map((key, i) => [key, i]))
      full = true
    }
    changedCategories.clear()
    const lower = -scaleExtent(negative)
    const upper = scaleExtent(positive) || (lower ? 0 : 1)
    const domainChanged = lower !== minimum || upper !== maximum
    minimum = lower
    maximum = upper
    const upsert = [], removed = new Set()
    for (const id of dirty) {
      if (!records.has(id)) {
        const old = presentedIds.get(id)
        if (old !== undefined) removed.add(old)
        presentedIds.delete(id)
      }
    }
    for (const id of full || domainChanged ? records.keys() : dirty) {
      if (!records.has(id)) continue
      const mark = geometry(id)
      const old = presentedIds.get(id)
      if (old !== undefined && old !== mark.id) removed.add(old)
      presentedIds.set(id, mark.id)
      upsert.push(mark)
    }
    for (const mark of upsert) removed.delete(mark.id)
    let ticks
    if (initial || axesChanged || (!heat && domainChanged)) {
      const vertical = heat ? axisTicks(y, plot.height, true) :
        [{ at: plot.height, label: number(minimum) }, { at: 0, label: number(maximum) }]
      if (!heat && maximum && minimum) {
        const scale = Math.max(maximum, -minimum)
        vertical.push({ at: plot.height * (maximum / scale) / (maximum / scale - minimum / scale), label: "0" })
      }
      ticks = { x: axisTicks(x, plot.width), y: vertical }
    }
    const caption = summary.counted + " of " + summary.retained + " retained observations binned" +
      (summary.omitted ? ", " + summary.omitted + " omitted" : "") + "." +
      (heat ? " Color shows " + metric.toLowerCase() + " on a scale from " + number(minimum) + " to " + number(maximum) + "." : "")
    view.present({ revision: summary.revision, upsert, remove: Array.from(removed), initial, ticks, summary: caption, sourceChanged,
      ...(heat ? { labels: valueLabels() } : {}) })
  }
  function apply(update, sourceChanged) {
    const dirty = new Set()
    if (update.axes) { x = update.axes.x; y = update.axes.y }
    if (grouped) {
      for (const record of update.groupChanges ?? []) save(groupId(record), record, dirty)
    } else {
      const counts = new Map(update.changes)
      const values = new Map(update.valueChanges)
      for (const bin of new Set([...counts.keys(), ...values.keys()])) {
        const id = "bin:" + bin
        const prior = records.get(id)
        const count = counts.get(bin) ?? prior?.count ?? 0
        save(id, { bin, count, value: aggregation === "count" ? count : values.get(bin) ?? prior?.value ?? 0 }, dirty)
      }
    }
    present(update, dirty, { axesChanged: Boolean(update.axes), sourceChanged })
    return update
  }
  try {
    const dirty = new Set()
    if (grouped) {
      for (const record of frame.groups) save(groupId(record), record, dirty)
    } else frame.counts.forEach((count, bin) => {
      if (count) save("bin:" + bin, { bin, count, value: frame.values?.[bin] ?? count }, dirty)
    })
    present(frame, dirty, { initial: true, sourceChanged: false })
    frame = undefined
    await view.animation?.ready
  } catch (error) { view.dispose(); owner.dispose(); throw error }
  return {
    animation: view.animation,
    semanticScene(offset, limit) {
      const rows = view.readingMarks().map(mark => {
        const labelCount = columns.length - (aggregation === "count" ? 1 : 2)
        return { id: mark.id, cells: [mark.cells.slice(0, labelCount).join(" · "), mark.value],
          details: { bin: { dimensions: mark.cells.slice(0, labelCount).map((label, i) => ({ field: columns[i], label })),
            count: mark.count, aggregation } },
          shape: { kind: "rect", x: mark.x, y: mark.y, width: mark.width, height: mark.height } }
      })
      const { revision, ...observations } = reading
      return readingPage({ component: heat ? "Heatmap" : "Histogram", frameType: "xy", title, basis: "aggregate",
        scope: grouped ? "occupied bin groups" : "occupied bins", columns: ["Bin", columns.at(-1)], revision, observations,
        presentation: view.readingPresentation,
        ...view.readingViewport }, rows, offset, limit)
    },
    get presentationError() { return view.presentationError },
    push(rows) { const update = owner.push(rows); return apply(update, update.work.offered > 0) },
    clear() { return apply(owner.clear(), true) },
    reset(rows) { return apply(owner.reset(rows), true) },
    snapshot: owner.snapshot,
    ...(heat ? { setShowValues(value) {
      if (typeof value !== "boolean") throw new TypeError("Expected a boolean showValues option")
      showValues = value
      view.present({ revision: reading.revision, labels: valueLabels(), sourceChanged: false })
    } } : {}),
    dispose() { view.dispose(); records.clear(); presentedIds.clear(); categories.clear(); categorySlot.clear(); stacks.clear(); dirtyStacks.clear(); owner.dispose() }
  }
}
