import { getMinMax } from "../charts/shared/minMax"
import type { NetworkSceneNode } from "./networkTypes"
import { glyphPlacement } from "./glyphDef"
import { symbolPathString } from "./symbolPath"
import { forEachSvgPathPoint, normalizeSvgPath, serializeSvgPath } from "./svgPathTransform"

type Outline = { path: string; left: number; top: number; right: number; bottom: number }
const outlines = new WeakMap<NetworkSceneNode, Outline>()

/** Reuse the actual projected faces, including the walls below a slab or token. */
function outline(node: NetworkSceneNode): Outline {
  const cached = outlines.get(node)
  if (cached) return cached
  let path: string
  if (node.type === "rect") {
    path = node._hitPath?.pathD ?? `M${node.x} ${node.y}h${node.w}v${node.h}h${-node.w}Z`
  } else if (node.type === "glyph") {
    const box = glyphPlacement(node.glyph, node.size)
    path = `M${node.cx + box.offsetX} ${node.cy + box.offsetY}h${box.width}v${box.height}h${-box.width}Z`
  } else {
    if (node.type === "symbol") {
      const cos = Math.cos(node.rotation ?? 0)
      const sin = Math.sin(node.rotation ?? 0)
      path = serializeSvgPath(
        normalizeSvgPath(symbolPathString(node.symbolType, node.size, node.path)),
        (x, y) => [node.cx + cos * x - sin * y, node.cy + sin * x + cos * y]
      )
    } else {
      const r = node.type === "circle" ? node.r : node.outerR
      path = node.pathD ?? `M${node.cx - r} ${node.cy}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0Z`
    }
    for (const face of node.faces ?? []) path += face.pathD
  }
  const result = { path, left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  forEachSvgPathPoint(normalizeSvgPath(path), (x, y) => {
    result.left = Math.min(result.left, x)
    result.top = Math.min(result.top, y)
    result.right = Math.max(result.right, x)
    result.bottom = Math.max(result.bottom, y)
  })
  outlines.set(node, result)
  return result
}

/** Walk final paint order, including ground slabs even when no extras were loaded. */
export function occludingPaths(
  nodes: NetworkSceneNode[],
  mark: NetworkSceneNode,
  top: Array<[number, number]>
): string | undefined {
  const [x0, x1] = getMinMax(top, p => p[0])
  const [y0, y1] = getMinMax(top, p => p[1])
  let path = ""
  for (let i = nodes.indexOf(mark) + 1; i < nodes.length; i++) {
    const node = nodes[i]
    const { opacity, fill, fillOpacity } = node.style
    if (opacity === 0 || fillOpacity === 0 || fill === "transparent" || fill === "none") continue
    const cover = outline(node)
    if (cover.left < x1 && cover.right > x0 && cover.top < y1 && cover.bottom > y0) path += cover.path
  }
  return path || undefined
}
