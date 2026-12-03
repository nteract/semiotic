import { createElement, type ReactNode } from "react"
import { useOptionalNetworkPerspective } from "../../stream/networkPerspectiveContext"
import type { GlyphDef } from "../../stream/glyphDef"
import type { AtlasNode } from "./types"
import type { PrepareBraidSteps } from "./motifBraidLayout"

export interface MotifBraidStep {
  node: AtlasNode
  step: number
  prefixId: string
  partition?: string
}

export interface MotifBraidStepOptions {
  /** Style the scene glyph. Width and height declare a custom renderer's centered hit and fit bounds. */
  stepStyle?: (step: MotifBraidStep) => {
    fill?: string
    accent?: string
    glyph?: GlyphDef
    size?: number
    width?: number
    height?: number
  }
  /** Format the visible state label. */
  stepLabel?: (step: MotifBraidStep) => string
  /** Draw SVG in local coordinates centered at (0, 0). */
  renderStep?: (
    step: MotifBraidStep & {
      width: number
      height: number
      fill: string
      accent: string
    }
  ) => ReactNode
}

function StepCard({
  id,
  cx,
  cy,
  opacity,
  children
}: {
  id: string
  cx: number
  cy: number
  opacity: number
  children?: ReactNode
}) {
  const frame = useOptionalNetworkPerspective()
  const transform = frame?.rectTransform?.(id) ?? `translate(${cx} ${cy})`
  return createElement(
    "g",
    { transform, opacity, pointerEvents: "none" },
    children
  )
}

export function customBraidSteps(
  options: MotifBraidStepOptions
): PrepareBraidSteps | undefined {
  if (!options.stepStyle && !options.stepLabel && !options.renderStep) return
  return ({
    source,
    nodes,
    panelGroupsByIndex,
    partitions,
    glyphSize,
    defaultSize,
    selection
  }) => {
    const { stepStyle, stepLabel, renderStep } = options
    let maxWidth = defaultSize
    let maxHeight = maxWidth
    const steps = new Map<
      string,
      {
        step: MotifBraidStep
        style: ReturnType<NonNullable<typeof stepStyle>>
        width: number
        height: number
        size: number
      }
    >()
    const authored = new Map(source.map((node) => [node.id, node]))
    const dimension = (value: number | undefined, fallback: number) =>
      value != null && Number.isFinite(value) && value > 0 ? value : fallback
    panelGroupsByIndex.forEach((panel, index) => {
      for (const node of nodes) {
        if (!panel.some((group) => node.signatures.has(group.signature)))
          continue
        const step = {
          node: authored.get(node.state) ?? { id: node.state },
          step: node.depth,
          prefixId: node.id,
          partition: partitions[index]
        }
        const style = stepStyle?.(step) ?? {}
        const size = dimension(style.size, glyphSize.get(node.id)!)
        const width = dimension(renderStep && style.width, size)
        const height = dimension(renderStep && style.height, size)
        maxWidth = Math.max(maxWidth, width)
        maxHeight = Math.max(maxHeight, height)
        steps.set(`${index}:${node.id}`, { step, style, size, width, height })
      }
    })
    const overlays: ReactNode[] = []
    return {
      maxWidth,
      maxHeight,
      draw(mark, node, panelIndex) {
        const custom = steps.get(`${panelIndex}:${node.id}`)!
        const { step, style, size, width, height } = custom
        const text = stepLabel?.(step) ?? node.state
        const label = `${text} (step ${step.step})`
        const fill =
          style.fill ??
          (typeof mark.style.fill === "string" ? mark.style.fill : "#fff")
        const accent = style.accent ?? mark.accent!
        if (!renderStep)
          return {
            text,
            height: size,
            mark: {
              ...mark,
              label,
              size,
              glyph: style.glyph ?? mark.glyph,
              accent,
              style: { ...mark.style, fill }
            }
          }
        const { id, depth, datum, accessibleDatum, cx, cy } = mark
        overlays.push(
          createElement(
            StepCard,
            {
              key: id,
              id: id!,
              cx,
              cy,
              opacity:
                selection?.isActive && !selection.predicate(datum!) ? 0.2 : 1
            },
            renderStep({ ...step, fill, accent, width, height })
          )
        )
        return {
          text,
          height,
          mark: {
            id,
            depth,
            datum,
            accessibleDatum,
            label,
            type: "rect",
            x: cx - width / 2,
            y: cy - height / 2,
            w: width,
            h: height,
            style: { fill: "transparent", stroke: "none" }
          }
        }
      },
      finish: () =>
        overlays.length
          ? {
              overlays,
              perspective: "manual",
              restyle: undefined,
              restyleEdge: undefined
            }
          : {}
    }
  }
}
