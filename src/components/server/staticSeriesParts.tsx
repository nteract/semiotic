import {
  Children,
  cloneElement,
  isValidElement,
  type ReactNode,
  type SVGProps
} from "react"
import {
  xySceneNodeToSVG,
  createXYSceneSVGRenderer
} from "../stream/SceneToSVGXY"
import { sharedSeriesPaths } from "../stream/sharedSeriesPaths"
import type { AreaSceneNode, LineSceneNode, SceneNode } from "../stream/types"
import { createSeriesPathCutter } from "./cutSeriesPath"

export function isSplitSeries(node: SceneNode): node is (
  AreaSceneNode | LineSceneNode
) & {
  clipRect: NonNullable<AreaSceneNode["clipRect"]>
} {
  return (
    (node.type === "area" || node.type === "line") &&
    !!node.clipRect &&
    !!sharedSeriesPaths(node.type === "line" ? node.path : node.topPath)
  )
}

type Rect = { x: number; y: number; width: number; height: number }

/** Reuse the SVG painter for gradients, hit targets, threshold colors, and
 * theme styles. Only its built-in series geometry changes in this mode. */
export function createStandaloneSeriesRenderer(
  idPrefix: string | undefined,
  hoverRadius: number,
  plotWidth: number,
  plotHeight: number
) {
  const ordinary = createXYSceneSVGRenderer(idPrefix, hoverRadius)
  const cut = createSeriesPathCutter()
  return (node: SceneNode, index: number) => {
    if (!isSplitSeries(node)) return ordinary(node, index)
    const { x, y, width, height } = node.clipRect
    if (width <= 0 || height <= 0) return null
    // Passing no reference table emits real paths for the fill and stroke.
    const element = xySceneNodeToSVG(
      { ...node, clipRect: undefined },
      index,
      idPrefix,
      hoverRadius
    )
    const bands = new Map<string, Rect>()
    function cutMark(child: ReactNode): ReactNode {
      if (!isValidElement<SVGProps<SVGElement>>(child)) return child
      const props = child.props
      // The area painter can also give the top stroke horizontal color bands.
      // Represent those plot-sized viewports directly, preserving stroke caps.
      if (child.type === "clipPath" && props.id) {
        const rect = Children.only(props.children)
        if (isValidElement<Rect>(rect) && rect.type === "rect") {
          bands.set(`url(#${props.id})`, rect.props)
          return null
        }
      }
      if (child.type === "path" && props.d) {
        const strokeRadius = Number(props.strokeWidth ?? 0) / 2
        const part = cut(props.d, x, x + width, !!props.strokeDasharray, strokeRadius)
        const band = props.clipPath && bands.get(props.clipPath)
        const mark = cloneElement(child, {
          d: part.d,
          strokeDashoffset: part.dashOffset,
          clipPath: band ? undefined : props.clipPath
        })
        return band ? (
          <svg
            {...band}
            viewBox={`${band.x} ${band.y} ${band.width} ${band.height}`}
            overflow="hidden"
          >
            {mark}
          </svg>
        ) : (
          mark
        )
      }
      // Gradient stops, hatch patterns and their painted shapes are definitions.
      if (
        child.type === "linearGradient" ||
        child.type === "pattern" ||
        !props.children
      )
        return child
      return cloneElement(child, {}, Children.map(props.children, cutMark))
    }
    const mark = cutMark(element)
    // A vertical step on a cut belongs to both centerlines. Each interval
    // paints only its own half of the stroke, including its joins and caps.
    const left = Math.max(0, x)
    const right = Math.min(plotWidth, x + width)
    const top = Math.max(0, y)
    const bottom = Math.min(plotHeight, y + height)
    if (right <= left || bottom <= top) return null
    return (
      <svg
        key={index}
        x={left}
        y={top}
        width={right - left}
        height={bottom - top}
        viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
        overflow="hidden"
      >
        {mark}
      </svg>
    )
  }
}
