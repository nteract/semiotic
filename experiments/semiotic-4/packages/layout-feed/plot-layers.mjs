import { observeSize } from "./observe-size.mjs"

// Author-owned DOM lives outside the painter. Keep the element stable across
// changes of data, furniture, camera and CSS size, including focused controls.
export function plotLayers(surface) {
  const doc = surface.ownerDocument, win = doc.defaultView
  const layers = new Map()
  let plot, camera, observer
  function align() {
    if (!layers.size) return
    if (layers.has("background") && !surface.style.position) surface.style.position = "relative"
    const { width, height } = plot
    const { zoom, x, y } = camera
    const k = 2 ** zoom
    const style = win.getComputedStyle(surface)
    const w = parseFloat(style.width), h = parseFloat(style.height)
    const sx = w / width, sy = h / height
    for (const { clip, world } of layers.values()) {
      Object.assign(clip.style, { left: style.left === "auto" ? "0px" : style.left,
        top: style.top === "auto" ? "0px" : style.top, width: w + "px", height: h + "px" })
      Object.assign(world.style, { width: width + "px", height: height + "px",
        transform: "matrix(" + [k * sx, 0, 0, k * sy, x * sx, y * sy].join(",") + ")" })
    }
  }
  return {
    update(size, view) { plot = size; camera = view; align() },
    get(side) {
      if (side !== "foreground" && side !== "background") throw TypeError("Expected foreground or background")
      if (layers.has(side)) return layers.get(side).world
      const clip = doc.createElement("div"), world = doc.createElement("div")
      clip.dataset.plotLayer = side
      clip.style.cssText = "position:absolute;overflow:clip;pointer-events:none"
      world.style.transformOrigin = "0 0"
      clip.append(world)
      if (side === "background") {
        surface.before(clip)
      } else surface.after(clip)
      layers.set(side, { clip, world })
      if (!observer) {
        observer = observeSize(surface, align)
        if (!observer) win.addEventListener("resize", align)
      }
      align()
      return world
    },
    dispose() {
      observer?.disconnect()
      win.removeEventListener("resize", align)
      for (const { clip } of layers.values()) clip.remove()
      layers.clear()
    }
  }
}
