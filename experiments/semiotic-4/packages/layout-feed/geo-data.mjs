// One source record may produce many Rust marks (islands, waypoints,
// date-line splits). Internal keys never escape as observation IDs.
import { encode } from "./engine.mjs"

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

const world = { width: 256, height: 256 }
export function solveGeo(engine, data, projection, distance) {
  // Precondition the ordinate so Rust can perform identical seam and hole
  // handling in either cylindrical projection, including both poles.
  const flat = projection === "equirectangular"
  function input(p) {
    if (!flat) return p
    const [lon, lat] = position(p)
    return [lon, Math.atan(Math.sinh(lat * Math.PI / 180)) * 180 / Math.PI]
  }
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
      const id = owners[Number(mark.key[0])]
      geometry.push({ ...mark, id, key: [id, ...mark.key] })
    }
  }
  const polygons = [], regions = []
  for (const a of areas) for (const rings of a.polygons) {
    polygons.push({ id: String(polygons.length), rings: flat ? rings.map(ring => ring.map(input)) : rings, value: a.value ?? 0 })
    regions.push(a.id)
  }
  if (!distance) solve("choropleth", polygons, regions)
  const paths = [], routes = [], endpoints = new Map()
  if (distance && lines.length > 1024) throw RangeError("Too many cartogram links")
  for (const row of lines) {
    const stops = [row.from, ...row.via, row.to].map(endpoint)
    if (flat && stops.some(p => Math.abs(p[1]) > 85.0511287798066))
      throw RangeError("Split polar routes within the great-circle solver’s latitude range")
    endpoints.set(row.id, stops)
    if (distance) continue
    for (let i = 1; i < stops.length; i++) {
      paths.push({ id: String(paths.length), from: stops[i-1], to: stops[i] })
      routes.push(row.id)
    }
  }
  if (!distance) solve("flow-map", paths, routes)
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
