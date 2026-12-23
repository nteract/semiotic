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

export function project(scene, camera, Path) {
  const { zoom, x, y } = camera
  if (!zoom && !x && !y) return scene
  const k = 2 ** zoom
  const matrix = { a: k, d: k, e: x, f: y }
  const { width, height } = scene.plot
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
    const box = transform(row.box)
    const visible = box.left < width && box.top < height && box.left + box.width > 0 && box.top + box.height > 0
    const left = Math.max(0, box.left), top = Math.max(0, box.top)
    const w = Math.min(width, box.left + box.width) - left, h = Math.min(height, box.top + box.height) - top
    const parts = row.parts.map(place)
    return { ...row, parts, items: parts.filter(part => part.d), selectable: visible,
      box: visible ? { left, top, width: w, height: h } : box,
      shape: visible ? { kind: "rect", x: left, y: top, width: w, height: h } : null }
  })
  return { ...scene, rows, background: scene.background.map(place), foreground: scene.foreground.map(place) }
}
