/**
 * The outline a physics body mark paints, as a fill-pattern region. Mirrors
 * the geometry `drawBody` and `physicsBodySVG` trace, so cells fit the drawn
 * mark.
 */
import { roundedRectRegion, type FillRegion } from "./region"

interface BodyLike {
  x: number
  y: number
  shape: { type: "circle"; radius: number } | { type: "aabb"; width: number; height: number }
}

export function physicsBodyFillRegion(input: unknown, mark: string, radius: number): FillRegion {
  const body = input as BodyLike
  if (mark === "pill" || mark === "square" || body.shape.type === "aabb") {
    const aabb = body.shape.type === "aabb" ? body.shape : null
    const width = mark === "pill" ? radius * 2.4 : aabb ? aabb.width : radius * 1.7
    const height = mark === "pill" ? radius * 1.35 : aabb ? aabb.height : radius * 1.7
    const corner = mark === "pill" ? height / 2 : Math.min(4, width / 4)
    return roundedRectRegion(body.x - width / 2, body.y - height / 2, width, height, {
      tl: corner,
      tr: corner,
      br: corner,
      bl: corner
    })
  }
  if (mark === "diamond" || mark === "faceted" || mark === "hexagon" || mark === "triangle") {
    const sides = mark === "triangle" ? 3 : mark === "diamond" ? 4 : 6
    const ring: number[] = []
    for (let i = 0; i < sides; i++) {
      // The same vertices as `physicsPolygonVertices`.
      const angle = (2 * Math.PI * i) / sides - Math.PI / 2
      ring.push(body.x + Math.cos(angle) * radius, body.y + Math.sin(angle) * radius)
    }
    return { kind: "polygon", rings: [ring], anchor: [body.x, body.y] }
  }
  return { kind: "circle", cx: body.x, cy: body.y, r: radius }
}
