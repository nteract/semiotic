// The physics recipes explain a process by letting bodies move. What a reader
// takes away once they rest is a count, an amount, a position or a path. Each
// view here states that reading in a chart that is already mounted, from the
// same recipe the physics owner takes. Nothing moves and nothing overlaps, so
// there is no limit of 64 bodies and no eight columns.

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
function units(rows, { column, columns, extent, step, xLabel, yLabel, parcel, ...request }) {
  if (rows.length > MAX_UNITS) throw tooMany(" units in one view")
  const totals = new Map()
  for (const row of rows) totals.set(column(row), (totals.get(column(row)) ?? 0) + row.amount)
  const top = Math.max(1, ...totals.values())
  return { mount: "mountPlot", kind: "plot", request: {
    data: rows, y: "amount", label: "label",
    axes: { x: { label: xLabel, extent: columns ? columns.length ? columns : undefined : extent }, y: { label: yLabel, extent: [0, top], ticks: wholeTicks(top) } },
    layout({ rows: placed, scales }) {
      const used = new Map()
      return placed.map(({ id, datum }) => {
        const key = column(datum), from = used.get(key) ?? 0, to = from + datum.amount
        used.set(key, to)
        // A later batch can outgrow the axis this view was made for.
        if (to > top) throw RangeError("The column at " + key + " outgrew this view. Build a new one from all of the data")
        return { id, x: columns ? scales.x(key) : (scales.x(key) + scales.x(key + step)) / 2, y: scales.y(to) }
      })
    },
    mark({ amount }, { x, y, scales }) {
      const slot = columns ? scales.x.bandwidth * 0.7 : (scales.x(extent[0] + step) - scales.x(extent[0])) * 0.9
      const left = x - slot / 2, height = scales.y(0) - scales.y(amount)
      // A measured zero is a line, not a missing unit.
      if (!(height > 0)) return { shape: "path", points: [[left, y], [left + slot, y]], stroke: "series", strokeWidth: 1.5 }
      const gap = height > 4 ? 1 : 0
      const box = { shape: "rect", x: left, y: y + gap / 2, width: slot, height: height - gap }
      if (!parcel || slot < 8 || height < 8) return box
      const tape = Math.min(slot * .24, height * .48)
      return { drawing: [box, { shape: "rect", x: x - tape / 2, y: box.y, width: tape, height: box.height * .4, fill: "#ffffff" },
        { shape: "rect", x: left + slot * .08, y: box.y + box.height * .65, width: slot * .25, height: box.height * .18, fill: "#ffffff" }], hitArea: box }
    },
    ...request
  } }
}

// A thin link can occupy less than one CSS pixel on a narrow screen.
// Keep its weight and dash pattern visible and give the whole route a
// continuous pointer target. Nodes are drawn last and win at endpoints.
function route(drawing) {
  const { dash, ...path } = drawing
  return { drawing, hitArea: { ...path, strokeWidth: Math.max(8, path.strokeWidth) } }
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
      parcel: true, title: "Units by category", yLabel: "Amount, " + unitValue + " to a unit" })
  },

  GaltonBoardChart({ data, extent, bins }) {
    const [low, high] = span(extent)
    const step = (high - low) / whole(bins, "bins", 1)
    const rows = identified(data).map(({ id, value }) => {
      if (!(value >= low && value <= high)) throw RangeError("Reading " + id + " is outside the extent")
      // The last bin holds its own upper edge.
      return { id, label: id, value, bin: Math.min(bins - 1, Math.floor((value - low) * bins / (high - low))), amount: 1 }
    })
    return units(rows, { column: row => low + row.bin * step, extent: [low, high], step, x: "value",
      title: "Observations by bin", yLabel: "Observations" })
  },

  EventDropChart({ data, width }) {
    whole(width, "width", 1)
    const windows = identified(data).map(({ time }) => Math.floor(whole(time, "time") / width))
    const low = data.length ? Math.min(...windows) * width : 0, high = data.length ? (Math.max(...windows) + 1) * width : width
    const rows = data.map(({ id, time, watermarkAtArrival }, i) => {
      const late = (windows[i] + 1) * width <= whole(watermarkAtArrival, "watermarkAtArrival")
      return { id, label: late ? id + ", late" : id, time, window: windows[i], late, status: late ? "Late" : "On time", amount: 1 }
    })
    // A late event is counted in the window it belongs to, above those that were on time.
    rows.sort((a, b) => a.late - b.late)
    return units(rows, { column: row => row.window * width, extent: [low, high], step: width, x: "time", colorBy: "status",
      title: "Events by window", xLabel: "Event time", yLabel: "Events" })
  },

  ProcessFlowChart({ data, stages }) {
    if (new Set(list(stages, "stages")).size !== stages.length || !stages.length) throw RangeError("Expected distinct stages")
    const rows = identified(data).map(({ id, stage, work }) => {
      if (!stages.includes(stage)) throw RangeError("Unknown stage " + stage)
      return { id, label: id, stage, amount: whole(work, "work") }
    })
    return units(rows, { column: row => row.stage, columns: [...stages], x: "stage",
      title: "Work by stage", yLabel: "Work" })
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

  PacketFlowChart({ nodes, links }) {
    identified(nodes, "nodes")
    const widest = Math.max(1, ...identified(links, "links").map(link => whole(link.value, "value")))
    const plot = { width: 600, height: 340 }, margin = 40
    const box = axis => {
      const values = nodes.map(node => node[axis])
      return [Math.min(...values), Math.max(...values)]
    }
    return { mount: "mountNetwork", kind: "network", request: { data: { nodes, edges: links }, plot, title: "Throughput by route",
      // One scale for both axes keeps the authored shape of the routes.
      layout({ nodes: placed, plot: { width, height } }) {
        const [left, right] = box("x"), [top, bottom] = box("y")
        const k = Math.min((width - 2 * margin) / Math.max(1, right - left), (height - 2 * margin) / Math.max(1, bottom - top))
        return placed.map(({ id, datum }) => ({ id, x: width / 2 + (datum.x - (left + right) / 2) * k, y: height / 2 + (datum.y - (top + bottom) / 2) * k }))
      },
      edgeWidth: link => Math.max(1, link.value / widest * 16),
      // A route with no throughput is still a route.
      edgeMark: (link, { base }) => route({ ...base, stroke: "edge", ...(link.value === 0 && { dash: [3, 4] }) }),
      // A label stands on the outer side of its stop, away from the routes.
      nodeMark: (_node, { base, x, y, label, plot: { height } }) =>
        [base, { shape: "text", x, y: y > height / 2 + 1 ? y + 24 : y - 16, text: label }] } }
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
    return { mount: "mountSankey", kind: "sankey", request: { title: "Amounts through each combine", edges,
      nodes: [...known].filter(id => used.has(id)).map(id => ({ id, layer: layer.get(id) }))
        .concat(Object.values(ends).filter(id => used.has(id)).map(id => ({ id, layer: last }))) } }
  },

  ChainReactionChart({ data }) {
    const byId = new Map(identified(data).map(row => [row.id, row])), depth = new Map(), open = new Set()
    // Follow prerequisites without recursion: a long chain must not exhaust the stack.
    for (const { id } of data) {
      const path = [id]
      while (path.length) {
        const at = path.at(-1), needs = byId.get(at)?.dependsOn
        if (!needs) throw RangeError("Missing prerequisite " + at)
        if (depth.has(at)) { path.pop(); continue }
        open.add(at)
        const next = needs.find(other => !depth.has(other))
        if (next === undefined) {
          depth.set(at, needs.length ? 1 + Math.max(...needs.map(other => depth.get(other))) : 0)
          open.delete(at)
          path.pop()
        } else if (open.has(next)) throw RangeError("Dependency cycle at " + next)
        else path.push(next)
      }
    }
    const lanes = [...new Set(data.map(row => row.lane))]
    // Each task has a row of its own, so no link runs along another task.
    const ordered = [...data].sort((a, b) => lanes.indexOf(a.lane) - lanes.indexOf(b.lane) || depth.get(a.id) - depth.get(b.id))
    const nodes = ordered.map(({ id, lane, done, dependsOn }, row) => {
      const state = done ? "Done" : dependsOn.every(other => byId.get(other).done) ? "Ready" : "Waiting"
      return { id, label: id + ", " + lane + ", " + state.toLowerCase(), lane, state, depth: depth.get(id), row }
    })
    const deepest = Math.max(0, ...depth.values())
    return { mount: "mountNetwork", kind: "network", request: { title: "Tasks by dependency", colorBy: "state",
      plot: { width: 600, height: Math.max(80, 40 * nodes.length) },
      data: { nodes, edges: data.flatMap(({ id, dependsOn }) => dependsOn.map(source => ({ source, target: id }))) },
      layout: ({ nodes: placed, plot: { width, height } }) => placed.map(({ id, datum }) => ({ id,
        x: 110 + (deepest ? datum.depth / deepest : 0) * (width - 210), y: (datum.row + 0.5) * height / placed.length })),
      edgeWidth: 1.5,
      edgeMark: (_link, { base }) => route({ ...base, stroke: "edge" }),
      // The state is drawn as well as colored: solid, ringed, or hollow and dashed.
      nodeMark: ({ id, state }, { base, x, y }) => [
        { ...base, ...(state !== "Done" && { fill: "surface", stroke: "series", strokeWidth: 2, ...(state === "Waiting" && { dash: [2, 2] }) }) },
        { shape: "text", x, y: y - 12, text: id }],
      background: ({ nodes: placed }) => lanes.map(lane => ({ shape: "text", text: lane, anchor: "start", x: 4, fill: "muted",
        y: Math.min(...placed.filter(({ datum }) => datum.lane === lane).map(({ y }) => y)) + 4 })) } }
  },

  FlowCircuitChart({ modules, pipes }) {
    const at = new Map(identified(modules, "modules").map(({ id }, i) => [id, i]))
    for (const { id, source, target } of identified(pipes, "pipes")) {
      for (const end of [source, target]) if (!at.has(end)) throw RangeError("Pipe " + id + " names an unknown module " + end)
    }
    // A queue that was not measured stays apart from one measured at zero.
    const read = ({ queued }) => queued === null || queued === undefined ? null : whole(queued, "queued")
    const most = Math.max(1, ...modules.map(module => read(module) ?? 0))
    const nodes = modules.map(module => {
      const queued = read(module)
      return { id: module.id, queued, label: module.id + ", " + (queued === null ? "unmeasured" : "queue " + queued) }
    })
    return { mount: "mountNetwork", kind: "network", request: { title: "Queue by module",
      plot: { width: Math.max(600, 72 * nodes.length), height: 240 },
      data: { nodes, edges: pipes },
      // Modules stand in the order they were given, as the gauges of the recipe do.
      layout: ({ nodes: placed, plot: { width, height } }) => placed.map(({ id }) => ({ id,
        x: (at.get(id) + 0.5) * width / placed.length, y: height / 2 })),
      // The area of a disk follows its queue, so a zero is the smallest solid disk.
      radius: ({ queued }) => queued === null ? 6 : 6 + 14 * Math.sqrt(queued / most),
      edgeWidth: 1.5,
      // A pipe to the next module is straight. A longer one arcs over the modules between, and one that returns arcs under.
      edgeMark({ source, target }, { base, source: from, target: to }) {
        const reach = at.get(target) - at.get(source)
        if (Math.abs(reach) <= 1) return route({ ...base, stroke: "edge" })
        const lift = Math.min(90, 24 * Math.abs(reach)) * (reach > 0 ? -1 : 1)
        return route({ ...base, stroke: "edge", curve: "quadratic", points: [[from.x, from.y], [(from.x + to.x) / 2, from.y + 2 * lift], [to.x, to.y]] })
      },
      // An unmeasured queue is drawn as well as worded: a hollow, dashed ring.
      nodeMark: ({ id, queued }, { base, x, y, plot: { height } }) => [
        queued === null ? { ...base, fill: "surface", stroke: "series", strokeWidth: 2, dash: [2, 2] } : base,
        { shape: "text", x, y: height - 26, text: id },
        { shape: "text", x, y: height - 10, text: queued === null ? "unmeasured" : String(queued), fill: "muted" }] } }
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
