/**
 * Split line and area series at x breakpoints.
 *
 * Runs after the line, area or stacked area scene is built, so path and stack
 * geometry are untouched: each series node becomes one clone per x interval,
 * clipped to that interval and styled for it. The clip is the node's
 * `clipRect`, which the canvas renderers, the SVG serializer, resize, and hit
 * testing honor.
 */
import type { Datum } from "../../charts/shared/datumTypes"
import { seriesSelectionDatum } from "../../store/selectionProvenance"
import type { AreaSceneNode, LineSceneNode, Style } from "../types"
import type { XYSceneContext } from "./types"

/** Where a series changes style along x, and the style of each part. */
export interface XStyleSegments {
  /** Sorted, unique, finite cuts in the pipeline's x space (epoch ms on a time axis). */
  breakpoints: readonly number[]
  /** The complete series style for the part that contains data-space `x`. */
  styleAt: (sampleDatum: Datum, group: string, x: number) => Style
}

/** Far enough outside any plot to leave the outer edges and y axis unclipped. */
const OVERSCAN = 1e6

function sameStyle(a: Style, b: Style): boolean {
  const aKeys = Object.keys(a) as Array<keyof Style>
  if (aKeys.length !== Object.keys(b).length) return false
  return aKeys.every((key) => a[key] === b[key])
}

/**
 * A series style with no color of its own takes its group's: an area for its
 * fill and stroke, a line for its stroke. These are the rules
 * `resolvePipelineAreaStyle` and `resolvePipelineLineStyle` apply to an
 * unsplit series. They are repeated here rather than imported: the pipeline's
 * style resolvers load with every XY chart, and this module loads only with
 * line and area charts.
 */
function withGroupColor(
  style: Style,
  group: string,
  resolveGroupColor: (group: string) => string | null,
  line: boolean
): Style {
  if (!style || !group || (line ? style.stroke : style.fill)) return style
  const color = resolveGroupColor(group)
  if (!color) return style
  return line ? { ...style, stroke: color } : { ...style, fill: color, stroke: style.stroke || color }
}

function copyPath(path: [number, number][]): [number, number][] {
  return path.map((point): [number, number] => [point[0], point[1]])
}

type SeriesNode = AreaSceneNode | LineSceneNode
type ClipRect = NonNullable<SeriesNode["clipRect"]>

/**
 * Replace each series node with one node per x interval. Returns the input
 * array unchanged when the frame has no `xStyleSegments`.
 */
export function segmentSeriesNodesByX<Node extends SeriesNode>(
  ctx: Pick<XYSceneContext, "scales" | "config" | "resolveGroupColor">,
  nodes: Node[],
  groups: ReadonlyArray<{ key: string; data: Datum[] }>
): Node[] {
  const segments = ctx.config.xStyleSegments
  if (!segments || nodes.length === 0) return nodes
  const rowsByGroup = new Map(groups.map((group) => [group.key, group.data]))
  const samples = new Map<string, Datum>()
  const scaleX = ctx.scales.x
  // One rounded pixel per cut, shared by both neighbors: an unrounded shared
  // edge is antialiased twice and shows as a hairline.
  const cuts = segments.breakpoints
    .map((value) => ({ value, px: Math.round(scaleX(value)) }))
    .filter((cut) => Number.isFinite(cut.px))
    .sort((a, b) => a.px - b.px)

  const out: Node[] = []
  for (const node of nodes) {
    const line = node.type === "line"
    const top = node.type === "line" ? node.path : node.topPath
    if (top.length < 2) {
      out.push(node)
      continue
    }
    let minX = Infinity
    let maxX = -Infinity
    for (const [x] of top) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
    }
    const group = node.group ?? ""
    // The same sample datum the unsplit builders style a series from.
    let sample = samples.get(group)
    if (!sample) {
      sample = seriesSelectionDatum(rowsByGroup.get(group) ?? [])
      samples.set(group, sample)
    }
    const seriesSample = sample
    const styleFor = (fromPx: number, toPx: number): Style =>
      withGroupColor(
        segments.styleAt(seriesSample, group, Number(scaleX.invert((fromPx + toPx) / 2))),
        group,
        ctx.resolveGroupColor,
        line
      )

    // Parts in pixel order, so a reversed x scale needs no special case.
    const inside = cuts.filter((cut) => cut.px > minX && cut.px < maxX)
    const parts: Array<{ from: number; to: number; cut?: number; style: Style }> = []
    let from = minX
    let lowerCut: number | undefined
    for (let i = 0; i <= inside.length; i++) {
      const to = i < inside.length ? inside[i].px : maxX
      const style = styleFor(from, to)
      const previous = parts[parts.length - 1]
      // Neighbors that resolve to the same style stay one part.
      if (previous && sameStyle(previous.style, style)) previous.to = to
      else parts.push({ from, to, cut: lowerCut, style })
      from = to
      lowerCut = i < inside.length ? inside[i].value : undefined
    }

    if (parts.length === 1) {
      // No cut inside this series: it still takes the style for where it sits.
      out.push({ ...node, style: parts[0].style })
      continue
    }
    parts.forEach((part, index) => {
      const first = index === 0
      const last = index === parts.length - 1
      const left = first ? -OVERSCAN : part.from
      const right = last ? OVERSCAN : part.to
      const clip = { x: left, y: -OVERSCAN, width: right - left, height: OVERSCAN * 2 }
      const clone: SeriesNode = {
        ...node,
        style: part.style,
        clipRect: node.clipRect ? intersectClip(node.clipRect, clip) : clip
      }
      if (!first) {
        // Resize and path transitions rewrite points in place, so every part
        // after the first owns its own arrays.
        if (clone.type === "line") {
          clone.path = copyPath(clone.path)
        } else {
          clone.topPath = copyPath(clone.topPath)
          clone.bottomPath = copyPath(clone.bottomPath)
        }
        // One series, one row in the data table and one live-region entry.
        clone.accessibleDatum = []
        clone._transitionKey = `${line ? "lx" : "ax"}:${group || "_default"}:${part.cut}`
      }
      out.push(clone as Node)
    })
  }
  return out
}

function intersectClip(a: ClipRect, b: ClipRect): ClipRect {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  }
}

/** {@link segmentSeriesNodesByX} for area nodes. */
export const segmentAreaNodesByX: (
  ctx: Pick<XYSceneContext, "scales" | "config" | "resolveGroupColor">,
  nodes: AreaSceneNode[],
  groups: ReadonlyArray<{ key: string; data: Datum[] }>
) => AreaSceneNode[] = segmentSeriesNodesByX
