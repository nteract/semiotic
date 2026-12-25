// One source record may produce many Rust marks (islands, waypoints,
// date-line splits). Internal keys never escape as observation IDs.
import { encode } from "./engine.mjs"
import { greatCircle, splitAt, wrapLongitude } from "./geo-projections.mjs"

export const layers = ["areas", "lines", "points"]

export function fields(value, allowed, context) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw TypeError("Expected " + context)
  for (const k of Object.keys(value)) if (!allowed.includes(k)) throw TypeError("Unknown " + context + " field " + k)
}

function name(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 256) throw TypeError("Expected a nonempty geographic ID or label")
  return value
}

export function position(value) {
  if (!Array.isArray(value) || value.length !== 2 || !Number.isFinite(value[0]) ||
      !Number.isFinite(value[1]) || Math.abs(value[0]) > 180 || Math.abs(value[1]) > 90)
    throw RangeError("Expected [longitude, latitude] in degrees")
  return value
}

/** Join a GeoJSON feature collection by identity, never by array position.
 * Missing coverage remains null and a measured zero remains zero. */
export function geoAreas(features, values) {
  if (features?.type !== "FeatureCollection" || !Array.isArray(features.features))
    throw TypeError("Expected a GeoJSON FeatureCollection")
  const byId = new Map(), seen = new Set()
  if (values !== undefined) {
    if (!Array.isArray(values)) throw TypeError("Expected area values")
    for (const { id, value } of values) {
      if (byId.has(name(id)) || !Number.isFinite(value)) throw TypeError("Expected unique finite area values")
      byId.set(id, value)
    }
  }
  const areas = features.features.map(f => {
    const { type, coordinates } = f.geometry ?? {}
    if (f.type !== "Feature" || !["Polygon", "MultiPolygon"].includes(type))
      throw TypeError("Expected GeoJSON Polygon or MultiPolygon features")
    const key = f.id ?? f.properties?.id
    const id = name(Number.isSafeInteger(key) ? String(key) : key)
    if (seen.has(id)) throw TypeError("Duplicate geographic ID " + id)
    seen.add(id)
    const value = (values === undefined ? f.properties?.value : byId.get(id)) ?? null
    if (value !== null && !Number.isFinite(value)) throw TypeError("Expected a finite area measure")
    byId.delete(id)
    return { id, label: name(f.properties?.name ?? id), value, polygons: type === "Polygon" ? [coordinates] : coordinates }
  })
  if (byId.size) throw RangeError("Unmatched area ID " + byId.keys().next().value)
  return areas
}

function rows(input, layer) {
  if (input === undefined) return []
  if (layer === "areas" && input?.type === "FeatureCollection") return geoAreas(input)
  if (!Array.isArray(input)) throw TypeError("Expected an array of " + layer)
  return input
}

function checked(row, layer) {
  const { id, label, value } = row
  name(id)
  if (label !== undefined) name(label)
  if (value != null && (!Number.isFinite(value) || Math.abs(value) > 1e12 || (layer !== "areas" && value < 0)))
    throw RangeError("Expected a bounded measure, nonnegative for points and lines")
  const common = ["id", "label", "value"]
  if (layer === "areas") {
    fields(row, [...common, "rings", "polygons"], "area")
    if ((row.rings === undefined) === (row.polygons === undefined)) throw TypeError("Supply rings or polygons")
    const polygons = row.polygons ?? [row.rings]
    if (!Array.isArray(polygons) || !polygons.length) throw TypeError("Missing polygons")
    return { id, label: label ?? id, value: value ?? null, polygons }
  }
  if (layer === "points") {
    fields(row, [...common, "position", "lon", "lat"], "point")
    if (row.position !== undefined && (row.lon !== undefined || row.lat !== undefined))
      throw TypeError("Supply position or lon and lat")
    return { id, label: label ?? id, value: value ?? null, position: position(row.position ?? [row.lon, row.lat]) }
  }
  fields(row, [...common, "from", "to", "via", "source", "target"], "line")
  if ((row.from !== undefined && row.source !== undefined) || (row.to !== undefined && row.target !== undefined))
    throw TypeError("Supply from/to or source/target")
  if (row.via !== undefined && !Array.isArray(row.via)) throw TypeError("Expected waypoints")
  return { id, label: label ?? id, value: value ?? null, from: row.from ?? row.source, to: row.to ?? row.target, via: row.via ?? [] }
}

export function mergeGeo(previous, patch) {
  fields(patch, previous ? [...layers, "remove"] : layers, "geographic data")
  if (encode(patch).length > 2097152) throw RangeError("Geographic update exceeds 2 MiB")
  const input = structuredClone(patch)
  if (input.remove !== undefined && !Array.isArray(input.remove)) throw TypeError("Expected IDs to remove")
  const removed = new Set((input.remove ?? []).map(name))
  const changed = new Set(removed)
  if (changed.size !== (input.remove?.length ?? 0)) throw TypeError("Duplicate geographic removal")
  const data = {}, ids = new Set()
  for (const layer of layers) {
    const index = new Map((previous?.[layer] ?? []).filter(r => !removed.has(r.id)).map(r => [r.id, r]))
    for (const raw of rows(input[layer], layer)) {
      const row = checked(raw, layer)
      if (changed.has(row.id)) throw TypeError("Duplicate geographic ID " + row.id)
      changed.add(row.id)
      index.set(row.id, row)
    }
    data[layer] = [...index.values()]
    for (const r of data[layer]) {
      if (ids.has(r.id)) throw TypeError("Duplicate geographic ID " + r.id)
      ids.add(r.id)
    }
  }
  if (encode(data).length > 2097152) throw RangeError("Retained map exceeds 2 MiB")
  return data
}

// A coast around a pole has no far side in degrees. Close it along the pole,
// starting where the ring never turns back, as near to the map edge as we can.
// An outline and a hole that both go around the world close over the pole on
// the hole's side, so the hole stays inside and the two bound the band between them.
function closeOverPole(ring, meridian, chosen) {
  const n = ring.length - 1, along = [ring[0][0]]
  // An open ring is the solver's to refuse. Closing it here would drop its last place.
  if (ring[0][0] !== ring[n][0] || ring[0][1] !== ring[n][1]) return ring
  for (let i = 1; i <= n; i++) {
    const d = ring[i][0] - ring[i - 1][0]
    along.push(along[i - 1] + d - 360 * Math.round(d / 360))
  }
  const turned = Math.round((along[n] - along[0]) / 360)
  if (Math.abs(turned) !== 1) return ring
  // Every later vertex lies ahead of a clean start, and every earlier one behind.
  const ahead = along.map(x => x * turned)
  const behind = [], front = []
  for (let i = 0, top = Math.max(...ahead.slice(0, n).map(x => x - 360)); i < n; i++) behind.push(top = Math.max(top, ahead[i]))
  for (let i = n - 1, low = Math.min(...ahead.slice(0, n).map(x => x + 360)); i >= 0; i--) front[i] = low = Math.min(low, ahead[i])
  const edge = i => 180 - Math.abs(wrapLongitude(ring[i][0] - meridian))
  let start = -1
  for (let i = 0; i < n; i++)
    if (behind[i] === ahead[i] && front[i] === ahead[i] && (start < 0 || edge(i) < edge(start))) start = i
  if (start < 0) return ring
  const [lon] = ring[start], pole = chosen ?? (ring.reduce((sum, p) => sum + p[1], 0) < 0 ? -90 : 90)
  const back = [0, 90, 180, 270].map(d => [wrapLongitude(lon - turned * d), pole])
  return [...ring.slice(start, n), ...ring.slice(0, start + 1), ...back, [lon, pole], ring[start]]
}

const middle = ring => ring.reduce((sum, p) => sum + p[1], 0) / ring.length

// The solver refuses anything else with a reason of its own.
const closed = ring => Array.isArray(ring) && ring.length > 3 && ring.every(p => {
  try { return position(p) } catch { return false }
})

const world = { width: 256, height: 256 }
export function solveGeo(engine, data, { type: projection, surface }, distance) {
  // Precondition the ordinate so Rust can perform identical seam and hole
  // handling in every projection, including both poles.
  const flat = projection === "equirectangular" || !!surface
  const globe = !!surface?.facing, meridian = surface?.meridian ?? 0
  function input(p) {
    if (!flat) return p
    const [lon, lat] = position(p)
    return [meridian ? wrapLongitude(lon - meridian) : lon, Math.atan(Math.sinh(lat * Math.PI / 180)) * 180 / Math.PI]
  }
  // Undo it for a sheet, which measures degrees from its middle meridian.
  const relative = ([x, y]) => [x / 256 * 360 - 180, (.5 - y / 256) * 360]
  const { areas, points, lines } = data
  const sites = new Map(points.map(p => [p.id, p]))
  const endpoint = key => {
    if (typeof key !== "string") return position(key)
    const site = sites.get(key)
    if (!site) throw RangeError("Missing route endpoint " + key)
    return site.position
  }
  const geometry = []
  const solve = (chart, records, owners) => {
    if (!records.length) return
    for (const mark of engine.solve({ chart, plot: world, data: records }).marks) {
      const row = Number(mark.key[0]), id = owners[row]
      // The solver splits a polygon at the date line. A globe has no such edge.
      if (globe && mark.shape === "polygon" && geometry.at(-1)?.row === row) continue
      geometry.push({ ...mark, id, key: [id, ...mark.key], ...(surface && { row, degrees: degreesOf(mark, row) }) })
    }
  }
  const polygons = [], regions = [], outlines = []
  for (const a of areas) for (const given of a.polygons) {
    const around = given.map(ring => closed(ring) && closeOverPole(ring, meridian) !== ring)
    const hole = around[0] && given.find((_, i) => i && around[i])
    const pole = hole ? middle(hole) > middle(given[0]) ? 90 : -90 : undefined
    const rings = given.map((ring, i) => around[i] ? closeOverPole(ring, meridian, pole) : ring)
    polygons.push({ id: String(polygons.length), rings: flat ? rings.map(ring => ring.map(input)) : rings, value: a.value ?? 0 })
    regions.push(a.id)
    outlines.push({ filled: rings, drawn: given })
  }
  // A globe has no edge at the date line. Keep each polygon whole there.
  const degreesOf = (mark, row) => mark.shape === "point" ? points[row].position :
    globe ? outlines[row] : mark.rings.map(ring => ring.map(relative))
  if (!distance) solve("choropleth", polygons, regions)
  const paths = [], routes = [], endpoints = new Map()
  if (distance && lines.length > 1024) throw RangeError("Too many cartogram links")
  for (const row of lines) {
    const stops = [row.from, ...row.via, row.to].map(endpoint)
    if (flat && !surface && stops.some(p => Math.abs(p[1]) > 85.0511287798066))
      throw RangeError("Split polar routes within the great-circle solver’s latitude range")
    endpoints.set(row.id, stops)
    if (distance) continue
    for (let i = 1; i < stops.length; i++) {
      paths.push({ id: String(paths.length), from: stops[i-1], to: stops[i] })
      routes.push(row.id)
    }
  }
  if (surface && paths.length > 1024) throw RangeError("too many routes")
  if (surface) for (const [i, { from, to }] of paths.entries()) {
    // The solver works on a square that ends before the poles. These maps do not.
    const path = greatCircle(from, to), id = routes[i]
    for (const [part, degrees] of (globe ? [path] : splitAt(path, meridian)).entries())
      geometry.push({ role: "route", shape: "path", id, key: [id, String(i), String(part)], degrees })
  } else if (!distance) solve("flow-map", paths, routes)
  if (!distance) solve("proportional-symbol-map", points.map((r, i) => ({
    id: String(i), position: input(r.position), value: r.value ?? 0
  })), points.map(p => p.id))
  const readings = []
  for (const layer of layers) for (const r of data[layer]) {
    const { id, label, value } = r
    const stops = endpoints.get(id)
    const target = v => typeof v === "string" ? sites.get(v).label : v.join(", ")
    const route = stops && target(r.from) + " → " + target(r.to)
    const location = stops ? stops.map(p => p.join(", ")).join(" → ") : r.position?.join(", ")
    const detail = route ? route + " · " + location : location ?? (value === null ? "No measurement" : "Region")
    const reference = stops ?? r.position ?? id
    const bindings = { geographicReference: ["WGS84", layer, JSON.stringify(reference)] }
    if (value !== null) bindings.encodedValue = [layer, "value"]
    if (stops) {
      const ends = [r.from, r.to].map(v => JSON.stringify(v))
      bindings.directedLinks = ends
      if (typeof r.from === "string" && typeof r.to === "string") bindings.linkedItems = ends
      if (value !== null) bindings.transferAmounts = ["lines", "value"]
    }
    const subject = route && value !== null ? label + " · " + route : label
    readings.push({ id, layer, label, value, detail, bindings, cells: [subject, value ?? route ?? location ?? null] })
  }
  // A single numerical column across e.g. area rates, passengers and cost
  // would allow a meaningless cross-unit extreme. Preserve typed layer
  // values in the snapshot and label mixed readings in the shared table.
  const measured = new Set(readings.filter(r => r.value !== null).map(r => r.layer))
  if (measured.size > 1) for (const r of readings) {
    if (r.value !== null) r.cells[1] = r.layer + " · " + r.value
  }
  return { geometry, readings }
}
