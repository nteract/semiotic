import { matrixRowX } from "./solver-furniture.mjs"
import { boxStatistics, rankIds } from "./box-plot.mjs"

// Source joins are prepared once per accepted solve. Native keys identify geometry;
// each reading keeps its source identity even when labels contain punctuation.
const indexById = rows => new Map(rows.map(row => [row.id, row]))
const reading = (label, value, detail, group = label) => ({ cells: [label, value], detail, group })

function matrixReadings(chart, data, scene) {
  const series = new Map(data.series.map((name, i) => [name, i]))
  const rows = new Map(data.rows.map((row, i) => [row.id, i]))
  const x = scene.scales.find(scale => scale.id === "x")
  const positions = chart === "stacked-area" && x ? data.rows.map((row, i) => matrixRowX(x, row, i)) : []
  function firstPosition(x) {
    let lo = 0, hi = positions.length
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (positions[mid] < x) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return mark => {
    const [first, second] = mark.key
    if (mark.role === "bar") {
      const row = data.rows[rows.get(first)]
      return [reading(first + " · " + second, row.values[series.get(second)], "", second)]
    }
    if (mark.role === "difference") {
      const i = rows.get(first), a = data.rows[i], b = data.rows[i + 1]
      const detail = data.series.map((s, j) => s + " " + a.values[j] + " → " + b.values[j]).join(", ")
      return [reading(a.id + " → " + b.id + " · " + second + " higher", detail, "", second)]
    }
    const column = series.get(first), result = []
    const count = mark.closed ? mark.points.length / 2 : mark.points.length
    // Input and output cross the JSON/WASM boundary. Allow roundoff when
    // matching the native stack's interpolated knots to authored coordinates.
    const epsilon = scene.width * Number.EPSILON * 8
    let cursor = positions.length ? firstPosition(mark.points[0][0] - epsilon) : 0
    for (let i = 0; i < count; i++) {
      const point = mark.points[i]
      // Interpolated sign crossings are geometry knots, not submitted observations.
      if (positions.length && !(Math.abs(point[0] - positions[cursor]) <= epsilon)) continue
      const row = data.rows[cursor++]
      const value = row.values[column]
      const detail = mark.role === "rank" ? "rank " + (1 + row.values.filter(n => n > value).length) : ""
      const label = first + " · " + row.id + (detail ? " · " + detail : "")
      result.push({ ...reading(label, value, "", first), source: row.id, point })
    }
    return result
  }
}

function distributionReadings(chart, data) {
  const groups = new Map(data.groups.map(({ id, samples }) => {
    const { lower, upper, median, q1, q3, min, max } = boxStatistics(samples)
    let ranks
    if (chart === "box") {
      const lo = rankIds(samples, { value: lower }), hi = rankIds(samples, { value: upper })
      ranks = { lower: lo, upper: hi, median: rankIds(samples, median), whisker: [...new Set([...lo, ...hi])],
        quartiles: [...new Set([...rankIds(samples, q1), ...rankIds(samples, q3)])] }
    }
    return [id, { samples: indexById(samples), ranks, values: { lower, upper, median: median.value,
      whisker: lower + " to " + upper, quartiles: q1.value + " to " + q3.value, density: samples.length },
      range: min + " to " + max }]
  }))
  return ({ role, key: [id, sample] }) => {
    const group = groups.get(id)
    const value = sample === undefined ? group.values[role] : group.samples.get(sample).value
    const row = reading(id + " · " + role + (sample === undefined ? "" : " " + sample), value,
      role === "density" ? "samples, range " + group.range : "", id)
    const members = sample !== undefined ? [sample] : group.ranks ? group.ranks[role] : [...group.samples.keys()]
    return [{ ...row, members }]
  }
}

function graphReadings(data, scene) {
  const edges = indexById(data.edges)
  const degrees = new Map(data.nodes.map(id => [id, 0]))
  for (const edge of data.edges) {
    degrees.set(edge.source, degrees.get(edge.source) + 1)
    if (edge.target !== edge.source) degrees.set(edge.target, degrees.get(edge.target) + 1)
  }
  const membership = new Map()
  for (const group of scene.readings) {
    if (!group.members) continue
    let level = membership.get(group.threshold)
    if (!level) membership.set(group.threshold, level = new Map())
    for (const node of group.members) level.set(node, group)
  }
  return ({ role, key }) => {
    if (role === "node") return [reading(key[0], degrees.get(key[0]), "incident edges", "nodes")]
    if (role === "member" || role === "membership") {
      const node = key.at(-1), group = membership.get(Number(key[0])).get(node)
      return [reading(node + " · group " + group.group + " at " + key[0], group.members.length,
        "members, cycle rank " + group.cycleRank, group.group)]
    }
    const edge = edges.get(key[0])
    const label = edge.id + " · " + edge.source + " → " + edge.target
    return [reading(label + " · " + role + (key[1] === undefined ? "" : " at " + key[1]),
      edge.weight ?? 1, "edge weight", role)]
  }
}

export function solverObservations(chart, data, scene) {
  if (data.series) return matrixReadings(chart, data, scene)
  if (data.groups) return distributionReadings(chart, data)
  if (data.nodes) return graphReadings(data, scene)
  if (chart === "tile-map") return ({ key }) => [reading("Tile " + key.slice(0, 3).join("/"),
    Number(key[3]), "world copy", String((Number(key[1]) + Number(key[2])) % 2))]
  const sources = indexById(Array.isArray(data) ? data : data.rows)
  const prefixes = new Map(scene.readings.filter(r => r.prefix).map(r => [JSON.stringify(r.prefix), r]))
  const maxCost = scene.scales.find(s => s.id === "cost")?.domain[1]
  return ({ role, key }) => {
    const [id, copy] = key
    if (role === "cost-ring") return [reading("Cost ring " + id, maxCost * Number(id) / 4, "cost from " + data.origin, role)]
    if (role === "prefix") {
      const prefix = prefixes.get(JSON.stringify(key))
      return [{ ...reading(key.join(" → "), prefix.count, "trajectories", key[0]), members: prefix.trajectories }]
    }
    const row = sources.get(id)
    switch (role) {
      case "region": return [reading(id, row.value, "world copy " + copy, id)]
      case "symbol": case "place": return [reading(id, row.value, "location " + row.position, id)]
      case "route": return [reading(id, row.from.join(", ") + " → " + row.to.join(", "), "route part " + copy, id)]
      case "word": return [reading(row.text, row.weight, "weight · " + id, id)]
      case "trajectory": return [{ ...reading(id, row.states.join(" → "), "trajectory", id), members: [id] }]
      case "track": case "reading": return [reading(id + " · " + role, row.value, "domain " + (data.domain ?? [0, 100]).join(" to "), role)]
      default: return [reading(id, row.value, role, id)]
    }
  }
}
