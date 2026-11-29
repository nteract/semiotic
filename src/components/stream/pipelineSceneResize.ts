import { shareSeriesPaths, sharedSeriesPaths } from "./sharedSeriesPaths"
import type { SceneNode, StreamLayout, StreamScales } from "./types"

/** Remap settled, proportional geometry. The store excludes pixel-sized layouts. */
export function remapXYScene(
  scene: SceneNode[],
  scales: StreamScales,
  previous: StreamLayout,
  layout: StreamLayout
): StreamScales {
  const wRatio = layout.width / previous.width
  const hRatio = layout.height / previous.height
  const scaled = new Set<[number, number][]>()
  function scalePath(points: [number, number][]) {
    if (scaled.has(points)) return
    scaled.add(points)
    for (const point of points) {
      point[0] *= wRatio
      point[1] *= hRatio
    }
    if (sharedSeriesPaths(points)) shareSeriesPaths(points)
  }
  for (const node of scene) {
    if ((node.type === "line" || node.type === "area") && node.clipRect) {
      node.clipRect = {
        x: node.clipRect.x * wRatio,
        y: node.clipRect.y * hRatio,
        width: node.clipRect.width * wRatio,
        height: node.clipRect.height * hRatio
      }
    }
    switch (node.type) {
      case "line":
        scalePath(node.path)
        break
      case "area":
        scalePath(node.topPath)
        scalePath(node.bottomPath)
        if (node.strokeColorBands) {
          node.strokeColorBands = node.strokeColorBands.map((band) => ({
            ...band,
            y: band.y * hRatio,
            height: band.height * hRatio
          }))
        }
        break
      case "point":
      case "symbol":
      case "glyph":
        // Mark size is authored in pixels; only the position follows scales.
        node.x *= wRatio
        node.y *= hRatio
        break
      case "rect":
      case "heatcell":
        node.x *= wRatio
        node.y *= hRatio
        node.w *= wRatio
        node.h *= hRatio
        if (node.type === "rect" && node.hitSlot) {
          node.hitSlot = [node.hitSlot[0] * wRatio, node.hitSlot[1] * wRatio]
        }
        break
    }
  }

  // Copy the resolved scales rather than reconstructing them from config:
  // preserve temporal inference, log semantics, inverted Y and arrowOfTime.
  return {
    x: scales.x.copy().range(scales.x.range().map((x) => x * wRatio)),
    y: scales.y.copy().range(scales.y.range().map((y) => y * hRatio))
  }
}
