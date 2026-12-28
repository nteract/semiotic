import { loadChartSolvers } from "./solvers.mjs"
import { fields, mergeGeo, position, solveGeo } from "./geo-data.mjs"
import { camera, fitView, graticule, placeWorld, prepareWorld, readProjection } from "./geo-camera.mjs"
import { declaredFrames } from "./declared-frames.mjs"
import { layoutGeo } from "./geo-layout.mjs"
import { readingPage, strokeBox } from "./readings.mjs"

export { geoAreas } from "./geo-data.mjs"

export const geoColumns = ["Geographic observation", "Reading"]
const defaults = { point: 4, symbol: 16, edge: 2 }

function tileLayout(engine, plot, view) {
  const zoom = Math.max(0, Math.floor(view.zoom))
  const ratio = 2 ** (view.zoom - zoom)
  const width = Math.max(1, plot.width / ratio), height = Math.max(1, plot.height / ratio)
  if (width > 16384 || height > 16384 || (width / 256 + 2) * (height / 256 + 2) > 512)
    throw RangeError("Too many visible tiles")
  const tiles = engine.solve({ chart: "tile-map", plot: { width, height }, data: { center: view.center, zoom } })
  return tiles.marks.map(m => ({ ...m,
    x: (m.x - width / 2) * ratio + plot.width / 2, y: (m.y - height / 2) * ratio + plot.height / 2,
    width: m.width * ratio, height: m.height * ratio }))
}

function plotSize(plot) {
  fields(plot, ["width", "height"], "plot")
  if (![plot.width, plot.height].every(n => n >= 1 && n <= 16384 && Number.isFinite(n)))
    throw RangeError("Expected map dimensions from 1 to 16384")
  return { width: plot.width, height: plot.height }
}

function markBox(m, w, h) {
  if (m.shape === "point") return { kind: "point", x: m.x, y: m.y, radius: m.radius }
  let left = w, top = h, right = 0, bottom = 0
  for (const [x, y] of m.points ?? m.rings[0]) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  const bounds = { left, top, width: right - left, height: bottom - top }
  const box = m.shape === "path" ? strokeBox(bounds, m.stroke, { width: w, height: h }) : bounds
  return { kind: "rect", x: box.left, y: box.top, width: box.width, height: box.height }
}

function readingRows(readings, marks, { width, height }) {
  const shapes = new Map()
  for (const m of marks) {
    if (!m.id) continue
    const shape = markBox(m, width, height)
    // Give each source one visible anchor, never a midpoint in the ocean
    // between disconnected copies of the same place.
    const distance = Math.hypot(shape.x + (shape.width ?? 0) / 2 - width / 2,
      shape.y + (shape.height ?? 0) / 2 - height / 2)
    const prior = shapes.get(m.id)
    const leader = m.role === "leader"
    if (!prior || (prior.leader === leader ? distance < prior.distance : prior.leader))
      shapes.set(m.id, { distance, shape, leader })
  }
  return readings.map(r => ({ ...r, shape: shapes.get(r.id)?.shape ?? null }))
}

function cartogram(engine, plot, origin, data, readings, sizes) {
  if (data.areas.length || data.points.some(r => r.value === null))
    throw TypeError("A cartogram needs a cost for every point and cannot carry geographic areas")
  const inset = Math.min(sizes.point + 1, (Math.min(plot.width, plot.height) - 1) / 2)
  const inner = { width: plot.width - inset * 2, height: plot.height - inset * 2 }
  const rows = data.points.map(({ id, value, position }) => ({ id, value, position }))
  const scene = engine.solve({ chart: "distance-cartogram", data: { origin, rows }, plot: inner })
  const sites = new Map(), marks = []
  for (const m of scene.marks) {
    m.x += inset
    m.y += inset
    if (m.role === "place") {
      m.id = m.key[0]
      m.radius = sizes.point
      sites.set(m.id, [m.x, m.y])
    } else marks.push(m)
  }
  for (const route of data.lines) {
    if (route.via.length || !sites.has(route.from) || !sites.has(route.to))
      throw TypeError("Cartogram links must use named endpoints without waypoints")
    if (route.value === 0) continue
    marks.push({ id: route.id, role: "route", key: [route.id], shape: "path", closed: false,
      points: [sites.get(route.from), sites.get(route.to)], stroke: sizes.edge })
  }
  marks.push(...scene.marks.filter(m => m.id))
  const costs = readings.map(r => r.layer === "points" ? { ...r, detail: "Cost from " + origin + " · site " + r.detail,
    bindings: { ...r.bindings, encodedValue: ["cost", ...origin] } } : r)
  return { marks, scales: scene.scales, rows: readingRows(costs, marks, plot) }
}

/** The same retained source and camera serve both headless and Canvas owners. */
export async function openGeo(request = {}, options = {}) {
  fields(request, ["plot", "title", "data", "projection", "view", "fitPadding", "tiles", "origin", "graticule"], "GeoFrame")
  const { data = {}, plot = { width: 640, height: 360 }, title = "GeoFrame", projection = "mercator",
    fitPadding = .1, tiles = false, origin, view, graticule: lines = false } = structuredClone(request)
  function mapFor(value) {
    const map = readProjection(value)
    if (tiles && map.type !== "mercator") throw TypeError("XYZ tiles require Mercator")
    return map
  }
  let current = mapFor(projection)
  if (typeof lines !== "boolean") throw TypeError("Expected a boolean graticule setting")
  if (origin !== undefined) {
    position(origin)
    if (view || tiles || lines || current.type !== "mercator") throw TypeError("A cartogram cannot share a map camera")
  }
  if (typeof tiles !== "boolean") throw TypeError("Expected a boolean tiles setting")
  const initial = mergeGeo(null, data)
  const engine = await loadChartSolvers(options.source)
  let initialZoom = view?.zoom
  let state, disposed = false, awaitingData = !view && !origin
  const active = () => { if (disposed) throw Error("GeoFrame is disposed") }
  function build(next, plot, view, revision, solved, previousFit, map = current) {
    const size = plotSize(plot)
    const sizes = options.sizes?.(size) ?? defaults
    if (!solved) {
      solved = solveGeo(engine, next, map, !!origin)
      solved.world = prepareWorld(solved, map)
    }
    const fitted = previousFit ?? fitView(size, solved.world, fitPadding, map)
    if (tiles) fitted.zoom = Math.max(0, fitted.zoom)
    let drawing, lens
    if (origin) drawing = cartogram(engine, size, origin, next, solved.readings, sizes)
    else {
      view = view ?? fitted
      if (tiles && view.zoom < 0) throw RangeError("Tile zoom starts at zero")
      lens = camera(size, map, view)
      const repeat = tiles || lens.scale >= size.width
      const scale = tiles ? Math.max(.5, Math.min(4, 2 ** ((view.zoom - (initialZoom ?? view.zoom)) / 2))) : 1
      let marks = placeWorld(solved.world, lens, size, solved.readings,
        scale === 1 ? sizes : { ...sizes, point: sizes.point * scale, symbol: sizes.symbol * scale }, repeat)
      if (options.custom) marks = layoutGeo(options.custom, next, marks, size, view, lens)
      marks = [...graticule(size, map, lens, lines, repeat), ...marks]
      drawing = { marks, rows: readingRows(solved.readings, marks, size), scales: [],
        tiles: tiles ? tileLayout(engine, size, view) : [] }
    }
    return { solved, lens, fitted, scene: { chart: "geo-frame", version: 1, ...size, projection: origin ? "distance" : map.value,
      view: origin ? null : view, origin, sourceRevision: revision, data: next, tiles: [], ...drawing } }
  }
  function snapshot() { active(); return structuredClone(state.scene) }
  // Internal draws borrow the scene. Avoid copying every GeoJSON coordinate
  // during a drag. Only a public snapshot leaves this ownership boundary.
  const result = () => options.borrow ? state.scene : snapshot()
  function source(patch, reset) {
    active()
    const { scene } = state
    const next = mergeGeo(reset ? null : scene.data, patch)
    state = build(next, { width: scene.width, height: scene.height }, awaitingData ? undefined : scene.view, scene.sourceRevision + 1)
    if (state.scene.rows.length) awaitingData = false
    return result()
  }
  function move(view, size) {
    active()
    const { scene, solved } = state
    state = build(scene.data, size ?? { width: scene.width, height: scene.height }, structuredClone(view), scene.sourceRevision, solved,
      size ? undefined : state.fitted)
    if (!size) awaitingData = false
    return result()
  }
  function lens() {
    active()
    if (!state.lens) throw RangeError("A distance cartogram has no geographic camera")
    return state.lens
  }
  function semanticScene(offset, limit, place = {}, component = "GeoFrame") {
    active()
    const { width, height, sourceRevision, rows } = state.scene
    const table = rows.map(({ id, cells, shape }) => ({ id, cells, shape, missing: cells[1] === null ? ["value"] : [] }))
    return structuredClone(readingPage({ component, frameType: "geo", title, basis: "render", columns: geoColumns,
      width, height, ...place, scope: "geographic records", revision: sourceRevision }, table, offset, limit))
  }
  try { state = build(initial, plot, view, 0); initialZoom ??= state.scene.view?.zoom } catch (error) { engine.dispose(); throw error }
  if (state.scene.rows.length) awaitingData = false
  const handle = {
    snapshot, semanticScene,
    push(patch) { return source(patch, false) },
    reset(data) { return source(data, true) },
    setView(view) { lens(); if (!view) throw TypeError("Expected a map view"); return move(view) },
    setProjection(value, view) {
      lens()
      const map = mapFor(structuredClone(value)), { scene } = state
      state = build(scene.data, { width: scene.width, height: scene.height }, structuredClone(view), scene.sourceRevision, undefined, undefined, map)
      current = map
      // An empty map with no stated view fits the first data it is given.
      awaitingData = !view && !state.scene.rows.length
      return result()
    },
    fit() { lens(); return move(state.fitted) },
    pan(dx, dy) { return move(lens().pan(dx, dy)) },
    zoomBy(delta, anchor) {
      if (!Number.isFinite(delta)) throw TypeError("Expected a finite zoom change")
      return move(lens().zoomAt(tiles ? Math.max(-state.scene.view.zoom, delta) : delta, anchor))
    },
    resize(plot) { active(); return move(state.scene.view, plot) },
    project(p) { return lens().project(p) },
    invert(p) { return lens().invert(p) },
    semanticFrames() {
      active()
      const layers = []
      for (const layer of ["areas", "lines", "points"]) {
        const rows = state.scene.rows.filter(r => r.layer === layer)
        if (!rows.length) continue
        const facts = Object.keys(rows[0].bindings).filter(f => rows.every(row => Object.hasOwn(row.bindings, f)))
        layers.push({ id: layer, facts })
      }
      return declaredFrames(layers)
    },
    readingMarks() {
      active()
      return state.scene.rows.filter(r => r.shape).map(({ id, bindings }) =>
        ({ id, members: [id], bindings: structuredClone(bindings) }))
    },
    dispose() { if (!disposed) { engine.dispose(); state = undefined; disposed = true } }
  }
  return handle
}

export function createGeoFrame(request, options) {
  return openGeo(request, { source: options?.source })
}
