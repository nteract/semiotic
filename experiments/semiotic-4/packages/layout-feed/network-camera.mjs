// Keep a solved graph in plot coordinates. Navigation only projects its
// cached paths, so it never re-runs a force solve or a user's layout.
export const home = Object.freeze({ zoom: 0, x: 0, y: 0 })

export function cameraMove(camera, dx, dy) {
  const x = camera.x + dx, y = camera.y + dy
  if (![x, y].every(v => Number.isFinite(v) && Math.abs(v) < 2 ** 30)) throw RangeError("Invalid network translation")
  return { ...camera, x, y }
}

export function magnify(camera, delta, anchor) {
  if (!Number.isFinite(delta) || !Array.isArray(anchor) || anchor.length !== 2 || !anchor.every(Number.isFinite))
    throw RangeError("Expected a finite zoom delta and [x, y] anchor")
  const zoom = Math.min(6, Math.max(-3, camera.zoom + delta))
  const by = 2 ** (zoom - camera.zoom)
  return cameraMove({ ...camera, zoom }, (anchor[0] - camera.x) * (1 - by), (anchor[1] - camera.y) * (1 - by))
}

// A stroke keeps its width in plot pixels as the camera moves. Clip each
// component before taking the union so disjoint offscreen pieces stay hidden.
export function footprint(items, plot, stroke) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const part of items) {
    const { box, line, strokeWidth } = part
    if (!line && part.fill === "none" && (!part.stroke || part.stroke === "none")) continue
    const pad = line || part.stroke && part.stroke !== "none" ? (strokeWidth ?? stroke) / 2 : 0
    const x = Math.max(0, box.left - pad), y = Math.max(0, box.top - pad)
    const x2 = Math.min(plot.width, box.left + box.width + pad)
    const y2 = Math.min(plot.height, box.top + box.height + pad)
    if (x2 <= x || y2 <= y) continue
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x2)
    bottom = Math.max(bottom, y2)
  }
  if (left === Infinity) return { box: { left: 0, top: 0, width: 0, height: 0 }, selectable: false, shape: null }
  const width = right - left, height = bottom - top
  return { box: { left, top, width, height }, selectable: true, shape: { kind: "rect", x: left, y: top, width, height } }
}

export function project(scene, camera, Path) {
  const { zoom, x, y } = camera
  if (!zoom && !x && !y) return scene
  const k = 2 ** zoom
  const matrix = { a: k, d: k, e: x, f: y }
  const transform = box => ({ left: box.left * k + x, top: box.top * k + y, width: box.width * k, height: box.height * k })
  function place(item) {
    if (item.text) {
      const t = item.text
      return { ...item, text: { ...t, size: t.size * k, x: t.x * k + x, y: t.y * k + y } }
    }
    const path = new Path()
    path.addPath(item.path, matrix)
    return { ...item, path, box: transform(item.box), transform: "translate(" + x + " " + y + ") scale(" + k + ")" }
  }
  const rows = scene.rows.map(row => {
    const parts = row.parts.map(place)
    const items = parts.filter(part => part.d)
    return { ...row, parts, items, ...footprint(items, scene.plot, scene.stroke) }
  })
  return { ...scene, rows, background: scene.background.map(place), foreground: scene.foreground.map(place) }
}
