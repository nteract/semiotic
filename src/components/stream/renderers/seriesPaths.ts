import { area, line } from "d3-shape"
import type { AreaSceneNode, CurveType, LineSceneNode, StreamLayout } from "../types"
import { resolveCurveFactory } from "./canvasRenderHelpers"
import type { SharedSeriesPaths } from "../sharedSeriesPaths"

type Points = [number, number][]

/** Intersect the reveal animation with the part's interval in one saved state. */
export function clipCanvasSeries(
  ctx: CanvasRenderingContext2D,
  { _introClipFraction, clipRect }: Pick<LineSceneNode, "_introClipFraction" | "clipRect">,
  layout: StreamLayout
): boolean {
  const reveal = _introClipFraction !== undefined && _introClipFraction < 1
  if (!reveal && !clipRect) return false
  ctx.save()
  if (reveal) {
    ctx.beginPath()
    ctx.rect(0, 0, layout.width * _introClipFraction, layout.height)
    ctx.clip()
  }
  if (clipRect) {
    ctx.beginPath()
    ctx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height)
    ctx.clip()
  }
  return true
}

/** Whole-series coordinates keep a gradient continuous across styled parts. */
export function areaGradientSpan({ fillGradientSpan, topPath, bottomPath }: AreaSceneNode): [number, number] {
  if (fillGradientSpan) return fillGradientSpan
  let top = Infinity
  let bottom = -Infinity
  for (const [, y] of topPath) top = Math.min(top, y)
  for (const [, y] of bottomPath) bottom = Math.max(bottom, y)
  return [top, bottom]
}

function curvedStroke(curve: CurveType | undefined) {
  const factory = resolveCurveFactory(curve)
  return factory && line<[number, number]>().curve(factory)
}

/** Append the top edge to the current canvas path so fills can close it to their baseline. */
export function traceSeriesStroke(ctx: CanvasRenderingContext2D, points: Points, curve?: CurveType): void {
  const generator = curvedStroke(curve)
  if (generator) generator.context(ctx)(points)
  else {
    ctx.moveTo(points[0][0], points[0][1])
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1])
  }
}

export function seriesStrokeD(points: Points, curve: CurveType | undefined, shared?: SharedSeriesPaths): string {
  if (shared?.strokeD !== undefined) return shared.strokeD
  const generator = curvedStroke(curve)
  const d = generator ? generator(points) ?? "" : "M" + points.join("L")
  if (shared) shared.strokeD = d
  return d
}

function curvedArea({ curve, topPath, bottomPath }: AreaSceneNode) {
  const factory = resolveCurveFactory(curve)
  if (!factory || topPath.length < 2 || bottomPath.length < 2) return null
  return area<[number, number]>().x(p => p[0]).y0((_p, i) => bottomPath[i][1]).y1(p => p[1]).curve(factory)
}

export function traceSeriesArea(ctx: CanvasRenderingContext2D, node: AreaSceneNode): void {
  ctx.beginPath()
  const generator = curvedArea(node)
  if (generator) generator.context(ctx)(node.topPath)
  else {
    traceSeriesStroke(ctx, node.topPath)
    for (let i = node.bottomPath.length - 1; i >= 0; i--) ctx.lineTo(node.bottomPath[i][0], node.bottomPath[i][1])
    ctx.closePath()
  }
}

export function seriesAreaD(node: AreaSceneNode, shared?: SharedSeriesPaths): string {
  if (shared?.areaD !== undefined) return shared.areaD
  const generator = curvedArea(node)
  const d = generator ? generator(node.topPath) ?? ""
    : "M" + node.topPath.join("L") + "L" + [...node.bottomPath].reverse().join("L") + "Z"
  if (shared) shared.areaD = d
  return d
}
