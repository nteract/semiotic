// Project measured outcomes onto ordinary charts. They can also show
// individual arrivals without creating a disk simulation for every row.

/** The most records one recipe holds, and the most unit marks a view draws of them. */
const MAX_UNITS = 4096
/** The most nodes a Sankey holds, the most flows, and the largest amount in one of them. */
const MAX_SANKEY_NODES = 128
const MAX_SANKEY_FLOWS = 256
const MAX_SANKEY_AMOUNT = 1000000
/** The width a packed swarm is given, the tallest it may grow, and the most search steps asked of its solver. */
const SWARM_WIDTH = 600
const MAX_SWARM_HEIGHT = 1600
const MAX_SWARM_WORK = 6000000

const tooMany = hint => RangeError("Settled view limit exceeded" + ": at most " + MAX_UNITS + hint)
const tooManyFor = (view, most) => RangeError("Settled view limit exceeded" + ": a " + view + " view draws at most " + most)
const sum = values => values.reduce((total, value) => total + value, 0)

function list(value, name) {
  if (!Array.isArray(value)) throw TypeError("Expected a list for " + name)
  return value
}
function whole(value, name, least = 0) {
  if (!Number.isSafeInteger(value) || value < least) throw RangeError("Expected a whole number from " + least + " for " + name)
  return value
}
function span(extent) {
  const [low, high] = list(extent, "extent")
  if (extent.length !== 2 || !Number.isFinite(low) || !Number.isFinite(high) || !(low < high)) throw RangeError("Expected an increasing extent")
  return [low, high]
}
function identified(rows, name = "data") {
  const seen = new Set()
  if (list(rows, name).length > MAX_UNITS) throw tooMany(" records in " + name)
  for (const { id } of rows) {
    if (typeof id !== "string" || !id.trim()) throw TypeError("Expected a string id in " + name)
    if (seen.has(id)) throw RangeError("Duplicate id " + id + " in " + name)
    seen.add(id)
  }
  return rows
}

/** Round values from zero through `top`, never closer than one: a count has no halves. */
function wholeTicks(top) {
  const rough = Math.max(1, top / 4), power = 10 ** Math.floor(Math.log10(rough))
  const step = Math.max(1, Math.ceil([1, 2, 5, 10].find(n => n * power >= rough) * power))
  return Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step)
}

/**
 * Columns of identified units. `column` places a row, `amount` is the height
 * of its unit, and rows stack in the order they come. An empty column stays.
 */
function units(rows, { column, columns, extent, step, xLabel, yLabel, parcel, bead, ...request }) {
  if (rows.length > MAX_UNITS) throw tooMany(" units in one view")
  const totals = new Map()
  for (const row of rows) {
    const key = column(row)
    totals.set(key, whole((totals.get(key) ?? 0) + row.amount, "column total"))
  }
  const top = Math.max(1, ...totals.values())
  const intervals = columns ? 0 : Math.round((extent[1] - extent[0]) / step)
  const ticks = intervals > 0 && intervals <= 8
    ? Array.from({ length: intervals + 1 }, (_, i) => i === intervals ? extent[1] : extent[0] + i * step)
    : undefined
  // Integer counts show the first n arrivals. Only the next mark can be
  // in flight. Its displacement under constant acceleration is t squared.
  // The falling unit hits the current stack, then makes a smaller
  // parabolic rebound before resting. Its resting height never changes.
  function travel(t) {
    if (!parcel) return t * t
    if (t <= .72) return (t / .72) ** 2
    const u = (t - .72) / .28
    return 1 - .15 * u * (1 - u)
  }
  function frame(count) {
    if (!Number.isFinite(count) || count < 0 || count > rows.length) throw RangeError("Expected a count between 0 and " + rows.length)
    const arrived = Math.floor(count), result = rows.slice(0, arrived).map(row => ({ ...row }))
    if (arrived < count) result.push({ ...rows[arrived], fall: travel(count - arrived) })
    return result
  }
  return { mount: "mountPlot", kind: "plot", frame, request: {
    data: frame(rows.length), y: "amount", label: "label",
    axes: { x: { label: xLabel, ticks, extent: columns ? columns.length ? columns : undefined : extent }, y: { label: yLabel, extent: [0, top], ticks: wholeTicks(top) } },
    layout({ rows: placed, scales }) {
      const used = new Map()
      return placed.map(({ id, datum }) => {
        const key = column(datum), from = used.get(key) ?? 0, to = from + datum.amount
        used.set(key, to)
        // A later batch can outgrow the axis this view was made for.
        if (to > top) throw RangeError("The column at " + key + " outgrew this view. Build a new one from all of the data")
        return { id, x: columns ? scales.x(key) : (scales.x(key) + scales.x(key + step)) / 2, y: scales.y(to) * (datum.fall ?? 1) }
      })
    },
    mark({ amount }, { x, y, scales }) {
      const slot = columns ? scales.x.bandwidth * 0.7 : (scales.x(extent[0] + step) - scales.x(extent[0])) * 0.9
      const left = x - slot / 2, height = scales.y(0) - scales.y(amount)
      // A measured zero is a line, not a missing unit.
      if (!(height > 0)) return { shape: "path", points: [[left, y], [left + slot, y]], stroke: "series", strokeWidth: 1.5 }
      if (bead && Math.min(slot, height) >= 5) {
        return { shape: "point", x, y: y + height / 2, radius: Math.min(slot, height) * .46 }
      }
      const gap = height > 4 ? 1 : 0
      const box = { shape: "rect", x: left, y: y + gap / 2, width: slot, height: height - gap }
      if (!parcel || slot < 8 || height < 8) return box
      const width = Math.min(slot, scales.y(0) - scales.y(parcel))
      const unit = { ...box, x: x - width / 2, width }
      const label = Math.min(14, height * .58, width / String(amount).length)
      return { drawing: [
        { ...unit, fill: "#946331" },
        { ...unit, height: unit.height * .86, fill: "#d79850" },
        { ...unit, width: width * .18, x: x - width * .09, height: unit.height * .3, fill: "#f9e1ab" },
        ...(label >= 9 ? [{ shape: "text", x, y: y + height * .6, text: String(amount), fontSize: label, fill: "#352417" }] : [])
      ], hitArea: unit }
    },
    ...request
  } }
}

/** A drop is one observed item. Authors choose the columns and the glyph. */
export function dropView({ columns, data, yLabel = "Count" }) {
  if (list(columns, "columns").length > MAX_UNITS) throw tooMany(" columns")
  const names = new Set(columns)
  if (!names.size || names.size !== columns.length ||
      columns.some(name => typeof name !== "string" || !name.trim())) {
    throw RangeError("Expected 1 to " + MAX_UNITS + " distinct nonblank columns")
  }
  const rows = identified(data).map(({ id, column, label = id, amount = 1 }) => {
    if (!names.has(column)) throw RangeError("Unknown column " + column)
    if (typeof label !== "string" || !label.trim()) throw TypeError("Expected a nonblank label")
    return { id, label, column, amount: whole(amount, "amount") }
  })
  return units(rows, { column: row => row.column, columns: [...columns], x: "column", yLabel })
}

const views = {
  UnitPileChart({ data, unitValue }) {
    whole(unitValue, "unitValue", 1)
    const columns = [...new Set(identified(data).map(row => row.category))]
    const total = sum(data.map(({ value }) => Math.ceil(whole(value, "value") / unitValue)))
    // Refuse before a small unit builds a list too long to draw.
    if (total > MAX_UNITS) throw tooMany(" units. Raise the amount one unit stands for")
    const rows = data.flatMap(({ id, category, value }) => Array.from({ length: Math.ceil(value / unitValue) }, (_, i) =>
      ({ id: id + "-" + i, label: id, source: id, category, amount: Math.min(unitValue, value - i * unitValue) })))
    return units(rows, { column: row => row.category, columns, x: "category", members: row => [row.source],
      parcel: unitValue, title: "Units by category", yLabel: "Amount, " + unitValue + " to a unit" })
  },

  GaltonBoardChart({ data, extent, bins }) {
    const [low, high] = span(extent)
    const step = (high - low) / whole(bins, "bins", 1)
    const rows = identified(data).map(({ id, value }) => {
      if (!Number.isFinite(value) || !(value >= low && value <= high)) throw RangeError("Reading " + id + " is outside the extent")
      // The last bin holds its own upper edge.
      return { id, label: id, value, bin: Math.min(bins - 1, Math.floor((value - low) * bins / (high - low))), amount: 1 }
    })
    return units(rows, { column: row => low + row.bin * step, extent: [low, high], step, x: "value",
      bead: true, title: "Observations by bin", yLabel: "Observations" })
  },

  EventDropChart({ data, width }) {
    whole(width, "width", 1)
    const windows = identified(data).map(({ time }) => Math.floor(whole(time, "time") / width))
    const low = data.length ? Math.min(...windows) * width : 0, high = data.length ? (Math.max(...windows) + 1) * width : width
    const rows = data.map(({ id, time, watermarkAtArrival }, i) => {
      const late = (windows[i] + 1) * width <= whole(watermarkAtArrival, "watermarkAtArrival")
      return { id, label: late ? id + ", late" : id, time, watermarkAtArrival, window: windows[i], late, status: late ? "Late" : "On time", amount: 1 }
    })
    return units(rows, { column: row => row.window * width, extent: [low, high], step: width, x: "time", colorBy: "status",
      title: "Events by window", xLabel: "Event time", yLabel: "Events" })
  },

  GauntletChart({ data, remove }) {
    const gates = list(remove, "remove"), columns = []
    const rows = identified(data).flatMap(({ id, negatives }) => {
      // One removal takes one matching attachment, the last of them.
      const removed = new Set()
      for (const name of gates) {
        const at = list(negatives, "negatives").findLastIndex((held, i) => held === name && !removed.has(i))
        if (at >= 0) removed.add(at)
      }
      const viability = Math.max(0, 75 - 8 * (negatives.length - removed.size))
      const column = id + " (" + viability + ")"
      columns.push(column)
      return negatives.map((name, i) => ({ id: id + "-" + i, label: name + (removed.has(i) ? ", removed" : ", remains"), source: id, column,
        status: removed.has(i) ? "Removed" : "Remains", viability, amount: 1 }))
    })
    // What remains sits on the axis, so its height is the load still carried.
    rows.sort((a, b) => (a.status === "Removed") - (b.status === "Removed"))
    return units(rows, { column: row => row.column, columns, x: "column", colorBy: "status", members: row => [row.source],
      title: "Attachments after removal", xLabel: "Project (viability)", yLabel: "Attachments" })
  },

  CollisionSwarmChart({ data, extent }) {
    const groups = new Map(), [low, high] = span(extent)
    for (const { id, group, x } of identified(data)) {
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group).push({ id, value: x })
    }
    const request = { title: "Observations by group",
      data: { orientation: "horizontal", valueExtent: [low, high], groups: Array.from(groups, ([id, samples]) => ({ id, samples })) } }
    // The packing is refused when a band is too narrow for it. Give each group
    // the room its closest readings can need, with smaller disks when that
    // would be too tall, so a recipe the simulation takes always opens.
    const sorted = Array.from(groups.values(), samples => samples.map(({ value }) => value).sort((a, b) => a - b))
    for (const radius of [3, 2, 1.5]) {
      const reach = 2 * radius * (high - low) / (SWARM_WIDTH - 2 * radius) * (1 + 1e-9)
      let band = 28, work = 0
      for (const values of sorted) {
        // The most other readings whose disks could touch one reading's.
        let near = 0
        for (let i = 0, from = 0, to = 0; i < values.length; i++) {
          while (values[i] - values[from] > reach) from++
          while (to < values.length && values[to] - values[i] <= reach) to++
          near = Math.max(near, to - from - 1)
        }
        // Each of them rules out a stretch of at most two disks across the band.
        band = Math.max(band, 2 * radius * (2 * near + 1) + 1)
        work += values.length * (2 * near + 1) * near
      }
      const height = Math.max(160, Math.ceil(band * Math.max(1, groups.size)))
      if (height > MAX_SWARM_HEIGHT || work > MAX_SWARM_WORK) continue
      return { mount: "mountSwarm", kind: "swarm", request: { ...request, plot: { width: SWARM_WIDTH, height }, data: { ...request.data, radius } } }
    }
    // Too many readings share a place to stand apart. Each keeps its measured position on its group's line.
    return { mount: "mountDot", kind: "dot", request: { ...request, plot: { width: SWARM_WIDTH, height: Math.max(160, 28 * groups.size) } } }
  },

  CrucibleChart({ data, combines }) {
    const held = new Map(identified(data).map(({ id, amount }) => [id, whole(amount, "amount")]))
    const known = new Set(held.keys()), layer = new Map([...held.keys()].map(id => [id, 0])), edges = []
    const flow = (source, target, value) => { if (value > 0) edges.push({ id: "flow " + (edges.length + 1), source, target, value }) }
    const lossOf = []
    for (const { product, sources, loss } of list(combines, "combines")) {
      if (known.has(product)) throw RangeError("Expected a new product id, not " + product)
      if (list(sources, "sources").length < 2 || new Set(sources).size !== sources.length) throw RangeError("Expected two or more different sources for " + product)
      let amount = 0
      for (const id of sources) {
        if (!held.has(id)) throw RangeError(id + " is consumed or unknown")
        amount += held.get(id)
        flow(id, product, held.get(id))
        held.delete(id)
      }
      if (whole(loss, "loss") > amount) throw RangeError("The loss of " + product + " exceeds its sources")
      known.add(product)
      layer.set(product, 1 + Math.max(...sources.map(id => layer.get(id))))
      held.set(product, amount - loss)
      lossOf.push([product, loss])
    }
    // Two last columns close the balance: what is left, and what was lost.
    const last = 1 + Math.max(0, ...layer.values()), ends = { left: "Remaining", lost: "Lost" }
    for (const name of Object.values(ends)) if (known.has(name)) throw RangeError(name + " names the balance. Rename that ingredient")
    for (const [id, amount] of held) flow(id, ends.left, amount)
    for (const [id, loss] of lossOf) flow(id, ends.lost, loss)
    const used = new Set(edges.flatMap(({ source, target }) => [source, target]))
    // The Sankey that draws the balance is smaller than a recipe may be. Say so here, before a mount refuses it.
    if (used.size > MAX_SANKEY_NODES) throw tooManyFor("Crucible", MAX_SANKEY_NODES + " ingredients, products and balance columns")
    if (edges.length > MAX_SANKEY_FLOWS) throw tooManyFor("Crucible", MAX_SANKEY_FLOWS + " flows")
    if (edges.some(({ value }) => value > MAX_SANKEY_AMOUNT)) throw tooManyFor("Crucible", "an amount of " + MAX_SANKEY_AMOUNT + " in one flow")
    return { mount: "mountSankey", kind: "sankey", request: { title: "Amounts through each combine", plot: { width: 560, height: 280 }, theme: "light", edges,
      nodes: [...known].filter(id => used.has(id)).map(id => ({ id, layer: layer.get(id) }))
        .concat(Object.values(ends).filter(id => used.has(id)).map(id => ({ id, layer: last }))) } }
  }
}

/**
 * The still chart that answers what one physics recipe answers. `source` is
 * the request `createPhysicsChart` takes, or its `recipe`. Returns the mount's
 * name, the kind a framework component takes, and the request.
 */
export function settledView(source) {
  const { chart, spec } = source?.recipe ?? source ?? {}
  if (!Object.hasOwn(views, chart ?? "")) throw TypeError("No settled view for " + chart)
  if (!spec || typeof spec !== "object") throw TypeError("Expected a spec for " + chart)
  return views[chart](structuredClone(spec))
}
