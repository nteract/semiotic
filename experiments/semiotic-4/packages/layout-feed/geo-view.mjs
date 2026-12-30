import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { openGeo, geoColumns } from "./geo-frame.mjs"
import { customLayout } from "./geo-layout.mjs"
import { crossesBox } from "./geo-camera.mjs"
import { tileImages } from "./geo-interaction.mjs"
import { navigatePlot } from "./navigate-plot.mjs"
import { chartMembers, framePlot, openChartFrame, ruledRecords, splitFrameRequest } from "./chart-frame.mjs"
import { solverGeometry, paintSolverMark, inside } from "./solver-geometry.mjs"
import { regionColor, solverFurniture } from "./solver-furniture.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { readingPage } from "./readings.mjs"

function boxOf(shape) {
  if (shape.kind === "point") return { left: shape.x - shape.radius, top: shape.y - shape.radius,
    width: 2 * shape.radius, height: 2 * shape.radius }
  return { left: shape.x, top: shape.y, width: shape.width, height: shape.height }
}

// An arrow belongs to the route's hit target and points in its travel direction.
// Use a middle segment so the destination symbol cannot hide the arrow.
function arrow(Path, points, width) {
  let length = 0
  const lengths = points.slice(1).map(([x, y], i) => {
    const d = Math.hypot(x - points[i][0], y - points[i][1])
    length += d
    return d
  })
  const size = Math.max(6, width * 1.8)
  if (length < size * 3) return
  let t = length * .57
  for (const [i, d] of lengths.entries()) {
    if (!d || t > d) { t -= d; continue }
    const u = (points[i + 1][0] - points[i][0]) / d, v = (points[i + 1][1] - points[i][1]) / d
    const x = points[i][0] + t * u, y = points[i][1] + t * v
    const path = new Path()
    path.moveTo(x + size * u, y + size * v)
    path.lineTo(x - v * size * .68, y + u * size * .68)
    path.lineTo(x + v * size * .68, y - u * size * .68)
    path.closePath()
    return path
  }
}

// Labels borrow a symbol's identity and position. Keep text clear of every
// point and previously placed label, and fall back to the table on small maps.
function siteLabels(ctx, items, visible, scene, look) {
  const sites = items.filter(i => i.mark.shape === "point" && i.index !== undefined)
  if (sites.length > 256 || Math.min(scene.width, scene.height) < 100) return
  const routes = items.filter(i => i.mark.shape === "path" && i.mark.role !== "graticule")
  // A thick route ending at a tiny dot can block every label candidate
  // inside the route's clearance, even on an otherwise empty map.
  const clearance = routes.reduce((gap, item) => Math.max(gap, item.mark.stroke ?? 0), 0)
  const occupied = sites.map(i => i.box)
  ctx.save()
  ctx.font = "600 13px " + look.font("sans-serif")
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.lineJoin = "round"
  ctx.strokeStyle = look.ink("surface", "#ffffff")
  ctx.fillStyle = look.ink("text", "#173747")
  ctx.lineWidth = 4
  for (const { mark: { x, y, radius }, index, opacity = 1 } of sites) {
    ctx.globalAlpha = opacity
    const row = visible[index]
    const label = scene.origin ? row.label + " · " + row.value : row.label
    const w = ctx.measureText(label).width + 8
    const pad = Math.max(radius + 3, clearance + 2)
    const choices = [[x + pad, y - 10], [x - w - pad, y - 10]]
    if (x < scene.width / 2) choices.reverse()
    choices.push([x - w / 2, y - pad - 20], [x - w / 2, y + pad],
      [x - w, y - pad - 20], [x, y - pad - 20], [x - w, y + pad], [x, y + pad])
    for (const [left, top] of choices) {
      if (left < 0 || top < 0 || left + w > scene.width || top + 20 > scene.height) continue
      const overlaps = (b, gap) => b.left < left + w + gap && b.left + b.width > left - gap &&
        b.top < top + 20 + gap && b.top + b.height > top - gap
      if (occupied.some(b => overlaps(b, 0))) continue
      if (routes.some(r => {
        const g = Math.max(4, r.mark.stroke)
        return overlaps(r.box, g) && crossesBox(r.mark.points, left - g, top - g, w + 2 * g, 20 + 2 * g)
      })) continue
      ctx.strokeText(label, left + 4, top + 10)
      ctx.fillText(label, left + 4, top + 10)
      occupied.push({ left, top, width: w, height: 20 })
      break
    }
  }
  ctx.restore()
}

function prepare(scene, Path, frame) {
  const { data, marks, rows, tiles } = scene
  const regions = data.areas.filter(a => a.value !== null)
  const indices = new Map(regions.map((a, i) => [a.id, i]))
  const furniture = solverFurniture("choropleth", scene, regions, [])
  if (data.points.length) furniture.series.push({ label: "Places", fill: "#006e6b" })
  const routeIndex = furniture.series.length
  if (data.lines.length) furniture.series.push({ label: "Routes", fill: "#b24520" })
  furniture.records = ruledRecords(frame, () => rows.map(r => ({
    id: r.id, category: r.layer, value: r.value ?? undefined,
    mark: r.layer === "points" ? "point" : r.layer === "lines" ? "line" : "fill",
    radius: r.shape?.radius
  })))
  const table = rows.map((r, index) => ({
    ...r, index, items: [], anchorAtPointer: r.layer !== "points", box: r.shape && boxOf(r.shape)
  }))
  const visible = table.filter(r => r.shape)
  const byId = new Map(visible.map((r, i) => [r.id, i]))
  const items = marks.map(m => {
    const item = solverGeometry(Path, m)
    item.index = byId.get(m.id)
    item.region = indices.get(m.id)
    if (item.region !== undefined) item.plain = regionColor(regions[item.region].value, ...furniture.ramp.domain)
    if (m.role === "route") item.arrow = arrow(Path, m.points, m.stroke)
    if (item.index !== undefined) visible[item.index].items.push(item)
    return item
  })
  return { furniture, table, visible, items, tiles, routeIndex }
}

export function mountGeoFrame(container, request = {}, options = {}) {
  return mountGeography(container, request, options, "GeoFrame")
}

export async function mountGeoCustomChart(container, request = {}, options = {}) {
  const { layout, layoutConfig, ...settings } = request
  if (settings.origin !== undefined) throw TypeError("A custom map requires a geographic camera")
  const custom = customLayout(layout, layoutConfig)
  return mountGeography(container, settings, options, "GeoCustomChart", custom)
}

export async function mountGeography(container, request, options, component, custom) {
  const [shared, own] = splitFrameRequest(request)
  const { plot: stated, title = component, description, zoomable = false, pointLabels = false, tileURL, tileAttribution,
    animation, ...rest } = structuredClone(own)
  const animate = selectAnimation(options.animation, animation, shared.styleRules)
  if (typeof pointLabels !== "boolean") throw TypeError("Expected a boolean pointLabels setting")
  if (typeof zoomable !== "boolean") throw TypeError("Expected a boolean zoomable setting")
  if (tileURL !== undefined && (typeof tileURL !== "string" || !["{x}", "{y}", "{z}"].every(t => tileURL.includes(t))
      || typeof tileAttribution !== "string" || !tileAttribution.trim()))
    throw TypeError("Supply an XYZ tileURL and attribution")
  if (zoomable && rest.origin) throw TypeError("A distance cartogram cannot use map navigation")
  const plot = framePlot(shared, stated, { width: 640, height: 360 })
  const frame = await openChartFrame("geo-frame", shared, options, { furnished: true, plot })
  const Path = container.ownerDocument.defaultView.Path2D
  const listeners = new Set()
  let owner, view, members, scene, drawing, images, stop, motion, presentedRevision
  const fixedArrow = item => item.arrow && !motion?.hasDirection?.(item.mark)
  function paint(ctx, item, kind, look, retiring = false) {
    const { mark, index } = item
    const row = drawing.visible[index]
    const style = row && look.style(row.index)
    if (!retiring) styleItem(item, mark, style, look)
    paintSolverMark(ctx, item, kind, "sans-serif", look, item.opacity)
    if (fixedArrow(item)) {
      ctx.save()
      ctx.fillStyle = ctx.strokeStyle
      ctx.globalAlpha = (item.opacity ?? 1) * (item.style?.opacity ?? 1)
      ctx.fill(item.arrow)
      ctx.restore()
    }
  }
  function styleItem(item, mark, style, look) {
    if (mark.role === "region") {
      item.color = item.region === undefined ? look.ink("neutral", "#d8dedb") : look.heat(item.region, item.plain)
      item.style = { stroke: look.ink("surface", "#fff"), strokeWidth: 1, ...style }
    } else if (mark.role === "cost-ring" || mark.role === "graticule") {
      item.color = look.ink("grid", "#afbdc2")
      item.style = { strokeWidth: 1 }
    } else if (mark.role === "leader") {
      item.color = look.series(0, "#006e6b")
      item.style = { strokeWidth: mark.stroke, ...style }
    } else if (mark.role === "route") {
      item.color = look.series(drawing.routeIndex, "#b24520")
      item.style = { strokeWidth: mark.stroke, ...style }
    } else {
      item.color = look.series(0, "#006e6b")
      item.style = { stroke: look.ink("surface", "#fff"), strokeWidth: 1, ...style }
    }
  }
  function emphasize(ctx, index, kind, look) {
    for (const item of drawing.visible[index].items) {
      // Outlining the land keeps the ports and routes above it readable.
      if (item.mark.role !== "region") paint(ctx, item, kind, look)
      else {
        ctx.strokeStyle = look.ink(kind === "selected" ? "selection" : "cursor", "#182831")
        ctx.lineWidth = kind === "selected" ? look.selection.strokeWidth : look.sizes.outline
        ctx.globalAlpha = item.opacity ?? 1
        ctx.stroke(item.path)
        ctx.globalAlpha = 1
      }
    }
  }
  function draw(ctx, cursor, { look }) {
    for (const tile of drawing.tiles) {
      ctx.globalAlpha = tile.opacity ?? 1
      const img = images?.get(tile)
      if (img && !look.forced) ctx.drawImage(img, tile.x, tile.y, tile.width, tile.height)
      else {
        const [z, x, y] = tile.key
        ctx.fillStyle = look.ink("grid", (Number(x) + Number(y)) % 2 ? "#ecf3f4" : "#e3edee")
        ctx.fillRect(tile.x, tile.y, tile.width, tile.height)
        ctx.fillStyle = look.ink("muted", "#526770")
        ctx.font = "12px sans-serif"
        ctx.textAlign = "left"
        ctx.fillText([z, x, y].join("/"), tile.x + 8, tile.y + 17)
      }
    }
    ctx.globalAlpha = 1
    for (const item of drawing.exits ?? []) paint(ctx, item, false, look, true)
    for (const item of drawing.items) paint(ctx, item, false, look)
    motion?.flow?.(ctx, look)
    if (pointLabels) siteLabels(ctx, drawing.items, drawing.visible, scene, look)
    if (cursor >= 0) emphasize(ctx, cursor, "cursor", look)
  }
  function pick(ctx, x, y) {
    ctx.save()
    try {
      ctx.resetTransform()
      for (let i = drawing.items.length - 1; i >= 0; i--) {
        const item = drawing.items[i]
        if (item.index === undefined || item.opacity === 0) continue
        if (item.mark.shape === "path") {
          ctx.lineWidth = Math.max(6, item.style.strokeWidth)
          if (ctx.isPointInStroke(item.path, x, y) || (fixedArrow(item) && ctx.isPointInPath(item.arrow, x, y))) return item.index
        } else if (inside(ctx, item, x, y)) return item.index
      }
      return -1
    } finally { ctx.restore() }
  }
  function displayCells(row) {
    const [subject, reading] = row.cells
    if (row.value === null) return [subject, reading ?? "—"]
    // Mixed measurements have a layer-qualified semantic cell. Format the
    // underlying number so a label cannot hide it from the callback.
    const value = frame.word("value", row.value)
    return [subject, typeof reading === "string" ? row.layer + " · " + value : value]
  }
  function sample({ scene, visible, items, exits = [] }) {
    // One reading can have multiple pieces on either side of a seam.
    const rows = visible.map(row => ({ ...row, items: [] }))
    const tiles = [], layers = [], retiring = []
    for (const item of exits) {
      if (item.tile) tiles.push({ ...item.mark, opacity: item.opacity })
      else retiring.push(item)
    }
    for (const item of items) {
      if (item.tile) { tiles.push({ ...item.mark, opacity: item.opacity }); continue }
      layers.push(item)
      const row = rows[item.index]
      if (!row) continue
      row.items.push(item)
      if (item.mark.shape === "point" && row.items.length === 1) row.box = item.box
    }
    drawing = { ...drawing, scene, visible: rows, tiles, items: layers, exits: retiring }
    view.sample(rows)
  }
  function present(reset = false) {
    if (motion?.controller.paused && drawing && !reset) return
    drawing = prepare(scene, Path, frame)
    presentedRevision = scene.sourceRevision
    images?.set(drawing.tiles)
    view.present(drawing.visible, drawing.visible.length + " of " + drawing.table.length + " geographic records in view",
      drawing.furniture, members.source, drawing.table)
    if (motion) {
      const tiles = drawing.tiles.map(mark => ({ ...solverGeometry(Path, mark), tile: true }))
      motion.commit({ scene, geographic: !scene.origin, visible: drawing.visible, rows: [],
        items: [...tiles, ...drawing.items] }, reset, view)
    }
  }
  function update(method, ...args) {
    const previous = scene.view
    const next = owner[method === "replace" ? "reset" : method](...args)
    view.dismissPointer()
    scene = next
    if (["push", "replace", "reset"].includes(method)) members.changed(method === "reset")
    if (method === "resize") view.resize(scene.width, scene.height)
    // A direct manipulation must keep up with the pointer. Programmatic
    // changes of view or projection can transition between complete maps.
    present(!["push", "replace", "setView", "setProjection"].includes(method))
    if (!["push", "replace", "reset"].includes(method)) frame.observations.geometryChanged()
    const camera = scene.view
    if (camera && (camera.zoom !== previous.zoom || camera.center.some((v, i) => v !== previous.center[i]))) {
      for (const fn of listeners) fn(structuredClone(camera))
    }
  }
  function change(method, ...args) {
    update(method, ...args)
    return owner.snapshot()
  }
  function dispose() {
    listeners.clear()
    stop?.()
    motion?.dispose()
    images?.dispose()
    view?.dispose()
    owner?.dispose()
    frame.dispose()
  }
  try {
    owner = await openGeo({ ...rest, plot, title, ...(tileURL && { tiles: true }) },
      { source: options.source, sizes: size => frame.sizes(size), borrow: true, custom })
    scene = owner.snapshot()
    if (animate) {
      const { solverMotion } = await import("./solver-motion.mjs")
      motion = solverMotion(container, animate, options.animationSource, frame.sizes(plot), sample, () => {
        if (!drawing) return
        present(true)
        frame.observations.geometryChanged()
      }, !rest.origin)
      await motion.controller.ready
    }
    view = networkCanvasView(container, { name: "geoFrame", title, description, ...plot, frame,
      draw, emphasize, pick, columns: geoColumns, cells: displayCells,
      tip: row => [row.label, row.value == null ? null : frame.word("value", row.value), row.detail].filter(v => v != null).join(" · "),
      semantics: (offset, limit) => readingPage({ component, frameType: "geo", title,
        width: scene.width, height: scene.height, columns: geoColumns }, drawing.visible, offset, limit) })
    members = chartMembers(frame, view, () => scene.sourceRevision, () => present(true))
    images = tileImages(view.canvas, tileURL, tileAttribution, () => view.refresh())
    present()
    const chart = members.handle({
      contributorFrame: () => members.byId(scene.rows),
      ...owner,
      get animation() { return motion?.controller },
      get presentationError() { return motion?.controller.error ?? null },
      push: data => change(component === "GeoFrame" || component === "GeoCustomChart" ? "push" : "replace", data), reset: data => change("reset", data),
      setView: camera => change("setView", camera), setProjection: (value, camera) => change("setProjection", value, camera), fit: () => change("fit"),
      pan: (x, y) => change("pan", x, y), zoomBy: (d, p) => change("zoomBy", d, p),
      resize: plot => change("resize", plot),
      subscribeView(fn) { listeners.add(fn); return () => listeners.delete(fn) },
      semanticScene: (offset, limit) => owner.semanticScene(offset, limit, { ...members.place,
        presentation: motion && { geometry: "committed-target", presentedRevision, paused: motion.controller.paused } }, component),
      dispose
    })
    if (zoomable && frame.reading) stop = navigatePlot(view.canvas, {
      pan: (x, y) => update("pan", x, y), zoomBy: (d, p) => update("zoomBy", d, p), fit: () => update("fit")
    }, () => scene, "places")
    return chart
  } catch (error) { dispose(); throw error }
}

/** A named map can opt into a geographic context without changing the
 * complete-update convention of its solver mount. */
export async function mountGeoLayer(container, chart, component, request, options) {
  const { geo, data, ...settings } = request
  if (!geo || typeof geo !== "object" || Array.isArray(geo)) throw TypeError("Expected geo options")
  const { context = {}, ...camera } = structuredClone(geo)
  const layer = { choropleth: "areas", "proportional-symbol-map": "points", "flow-map": "lines",
    "distance-cartogram": "points" }[chart]
  if (layer && context[layer] !== undefined) throw TypeError("Duplicate " + layer + " layer")
  const distance = chart === "distance-cartogram", tile = chart === "tile-map"
  const origin = distance ? structuredClone(data.origin) : undefined
  function combine(rows) {
    if (distance && (rows.origin[0] !== origin[0] || rows.origin[1] !== origin[1]))
      throw TypeError("Remount to change the cost origin")
    return tile ? context : { ...context, [layer]: distance ? rows.rows : rows }
  }
  const owner = await mountGeography(container, { ...camera, ...settings, data: combine(data),
    ...(tile && { tiles: true, view: data }), ...(distance && { origin }) }, options, component)
  const { push, reset } = owner
  owner.push = rows => tile ? owner.setView(rows) : push(combine(rows))
  owner.reset = rows => tile ? owner.setView(rows) : reset(combine(rows))
  return owner
}
