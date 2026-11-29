import type { Datum } from "../../charts/shared/datumTypes"
/**
 * Realtime histogram bar scene builder.
 *
 * Builds binned bars with optional category stacking. Maintains stable
 * category order via barColors keys + alphabetical fallback to prevent
 * flicker when bins partially exit the sliding window.
 *
 * Dependencies: BinAccumulator (computeBins), SceneGraph (buildRectNode)
 * Consumed by: PipelineStore.buildSceneNodes (chartType "bar")
 */
import type { RectSceneNode, Style } from "../types"
import { computeBins, type Bin } from "../../realtime/BinAccumulator"
import { baseBinSize } from "../pipelineDomainResolution"
import type { PlannedBin } from "./barBins"
import { buildRectNode } from "../SceneGraph"
import type { XYSceneContext } from "./types"
import { normalizeValueBands, valueBandSegments } from "./valueBands"
import type { HatchFill } from "../../charts/shared/hatchFill"
import { resolveExplicitColor } from "../../charts/shared/colorUtils"
import {
  attachSelectionProvenance,
  requestsSelectionProvenance
} from "../../store/selectionProvenance"

export interface BarSceneResult {
  nodes: RectSceneNode[]
  /** Sorted bin boundary values (edges of all bins) for data-driven brush snapping */
  binBoundaries: number[]
}

export function buildBarScene(
  ctx: XYSceneContext,
  data: Datum[]
): BarSceneResult {
  const binSize = baseBinSize(ctx.config.binSize)
  if (!binSize) return { nodes: [], binBoundaries: [] }

  // A scale plan (zoned axis, ladder sizes, means) has already binned the rows.
  const bins: Map<number, Bin & Partial<PlannedBin>> = ctx.barBins ?? computeBins(
    data,
    ctx.getX,
    ctx.getY,
    binSize,
    ctx.getCategory,
    // Hover producers also need source rows, even without a consuming selection.
    !!ctx.config.trackHoverRows || requestsSelectionProvenance(ctx.config.areaStyle),
    ctx.config.binAlign
  )
  if (bins.size === 0) return { nodes: [], binBoundaries: [] }

  // Establish stable category order (instance-scoped cache on ctx)
  let categoryOrder: string[] | null = null
  if (ctx.getCategory) {
    const allCategories = new Set<string>()
    for (const bin of bins.values()) {
      for (const cat of bin.categories.keys()) {
        allCategories.add(cat)
      }
    }
    const colorKeys = ctx.config.barColors
      ? Object.keys(ctx.config.barColors)
      : []
    const listed = new Set(colorKeys)
    const unlisted = Array.from(allCategories)
      .filter((c) => !listed.has(c))
      .sort()
    const activeKeys = colorKeys.filter((k) => allCategories.has(k))
    const cacheKey = activeKeys.join("\0") + "\x01" + unlisted.join("\0")
    if (ctx.barCategoryCache && ctx.barCategoryCache.key === cacheKey) {
      categoryOrder = ctx.barCategoryCache.order
    } else {
      categoryOrder = [...activeKeys, ...unlisted]
      ctx.barCategoryCache = { key: cacheKey, order: categoryOrder }
    }
  }

  const nodes: RectSceneNode[] = []
  const scales = ctx.scales
  const [domainMin, domainMax] = scales.x.domain() as [number, number]

  // ── Resolve style inputs once per scene build ────────────────────────
  // Precedence for stacked fill: barColors[cat] > barStyle.fill >
  // themeSemantic.primary > #4e79a7. areaStyle is applied last below.
  //   (barStyle.fill is the user's "default fill for categories not in the
  //    colors map" — matches the intent when a user passes both colors={} and
  //    a fill/stroke object on the same chart)
  // Precedence for unstacked fill: barStyle.fill > themeSemantic.primary > #007bff
  // Stroke/strokeWidth flow from barStyle directly (no hardcoded stroke).
  const barStyle = ctx.config.barStyle
  const themePrimary = ctx.config.themeSemantic?.primary
  const userGap = barStyle?.gap
  // A bar narrowed by `widthRatio` already stands clear of its neighbours.
  const ratio = typeof barStyle?.widthRatio === "number" && barStyle.widthRatio > 0
    ? Math.min(1, barStyle.widthRatio)
    : null
  const gap = typeof userGap === "number" && userGap >= 0 ? userGap : ratio === null ? 1 : 0
  const minWidth = barStyle?.minWidth ?? 0
  const maxWidth = barStyle?.maxWidth ?? Infinity
  const rounded = barStyle?.roundedTop && barStyle.roundedTop > 0 ? barStyle.roundedTop : 0
  /** Round the end of a bar that points away from the baseline. */
  const roundTip = (node: RectSceneNode, tipY: number, baseY: number) => {
    if (!rounded) return
    node.roundedTop = rounded
    node.roundedEdge = tipY <= baseY ? "top" : "bottom"
  }
  const strokeStyle: {
    stroke?: string
    strokeWidth?: number
    opacity?: number
    cursor?: Style["cursor"]
  } = {}
  if (barStyle?.stroke) strokeStyle.stroke = barStyle.stroke
  if (typeof barStyle?.strokeWidth === "number")
    strokeStyle.strokeWidth = barStyle.strokeWidth
  if (typeof barStyle?.opacity === "number")
    strokeStyle.opacity = barStyle.opacity
  if (barStyle?.cursor) strokeStyle.cursor = barStyle.cursor
  const valueBands = normalizeValueBands(barStyle?.valueBands)

  for (const bin of bins.values()) {
    const clampedStart = Math.max(bin.start, domainMin)
    const clampedEnd = Math.min(bin.end, domainMax)
    if (clampedStart >= clampedEnd) continue

    const rawX0 = scales.x(clampedStart)
    const rawX1 = scales.x(clampedEnd)
    const rawWidth = Math.abs(rawX1 - rawX0)
    const effectiveGap = rawWidth > gap + 1 ? gap : 0
    const slot = Math.max(rawWidth - effectiveGap, 1)
    // With a ratio, the bar is centered in its bin and never wider than it.
    // The ratio is of a whole bin, so a bin cut at a zone edge (or joined
    // with a cut one) draws a bar as wide as its neighbours'.
    const whole = bin.size !== undefined && clampedEnd > clampedStart
      ? (rawWidth * bin.size) / (clampedEnd - clampedStart)
      : slot
    const barWidth = ratio === null
      ? slot
      : Math.min(slot, Math.max(minWidth, Math.min(maxWidth, whole * ratio)))
    const x0 = Math.min(rawX0, rawX1) + (ratio === null ? effectiveGap / 2 : (rawWidth - barWidth) / 2)
    if (barWidth <= 0) continue
    // A narrowed bar leaves gaps a pointer would fall through, so the whole
    // bin column answers for it.
    const hitSlot: RectSceneNode["hitSlot"] = ratio === null ? undefined : [Math.min(rawX0, rawX1), rawWidth]
    // Planned bins carry their zone, and a key that survives a sliding zone
    // edge and tells one bin size from another.
    const zoned = bin.zone !== undefined ? { zone: bin.zone } : undefined
    const plannedKey = bin.gridStart !== undefined
      ? `:${bin.zone ?? ""}:${bin.size}:${bin.gridStart}`
      : null

    if (categoryOrder && bin.categories.size > 0) {
      // One breakdown per bin, shared by its segments: stack order (bottom to
      // top), zero values skipped as rendering skips them, each entry carrying
      // its category's rows and the array carrying the whole bin's.
      const categories = attachSelectionProvenance(
        categoryOrder.flatMap((category) => {
          const value = bin.categories.get(category) || 0
          return value === 0
            ? []
            : [attachSelectionProvenance({ category, value }, bin.categoryRows?.get(category))]
        }),
        bin.rows
      )
      let cumulativeBase = 0
      let outermost: { node: RectSceneNode; tipY: number; baseY: number } | null = null
      for (const { category: cat, value: catVal } of categories) {
        const yBottom = scales.y(cumulativeBase)
        const yTop = scales.y(cumulativeBase + catVal)
        const rectY = Math.min(yBottom, yTop)
        const rectH = Math.abs(yBottom - yTop)

        const fill =
          (ctx.config.barColors
            ? resolveExplicitColor(ctx.config.barColors, cat)
            : undefined) ??
          barStyle?.fill ??
          themePrimary ??
          "#4e79a7"
        const datum = attachSelectionProvenance(
          {
            binStart: bin.start,
            binEnd: bin.end,
            total: bin.total,
            category: cat,
            categoryValue: catVal,
            categories,
            ...zoned
          },
          bin.categoryRows?.get(cat)
        )
        const datumStyle = ctx.config.areaStyle?.(datum) ?? {}
        const node = buildRectNode(
          x0,
          rectY,
          barWidth,
          rectH,
          { fill, ...strokeStyle, ...datumStyle },
          datum,
          cat
        )
        if (plannedKey) node._transitionKey = `rz:${cat}${plannedKey}`
        if (hitSlot) node.hitSlot = hitSlot
        nodes.push(node)
        // Only the segment furthest from the baseline rounds.
        outermost = { node, tipY: yTop, baseY: yBottom }
        cumulativeBase += catVal
      }
      if (outermost) roundTip(outermost.node, outermost.tipY, outermost.baseY)
    } else {
      const yZero = scales.y(0)
      const yTop = scales.y(bin.total)
      const rectY = Math.min(yZero, yTop)
      const rectH = Math.abs(yZero - yTop)

      const fill = barStyle?.fill || themePrimary || "#007bff"
      const datum = attachSelectionProvenance(
        { binStart: bin.start, binEnd: bin.end, total: bin.total, ...zoned },
        bin.rows
      )
      const datumStyle = ctx.config.areaStyle?.(datum) ?? {}
      const node = buildRectNode(
        x0,
        rectY,
        barWidth,
        rectH,
        { fill, ...strokeStyle, ...datumStyle },
        datum
      )
      if (plannedKey) node._transitionKey = `rz:${plannedKey}`
      if (hitSlot) node.hitSlot = hitSlot
      roundTip(node, yTop, yZero)
      if (valueBands) {
        // One mark per bin: the bands only change how its fill is painted.
        // A CanvasPattern base can't be split; its bands fall back to `fill`.
        const styleFill = node.style.fill
        const baseFill = typeof styleFill === "string" ||
          (typeof styleFill === "object" && styleFill !== null && (styleFill as { type?: unknown }).type === "hatch")
          ? styleFill as string | HatchFill
          : undefined
        const segments = valueBandSegments(valueBands, 0, bin.total, baseFill)
        if (segments.length > 0) {
          node.fillBands = segments.map((segment) => ({
            y0: scales.y(segment.from),
            y1: scales.y(segment.to),
            fill: segment.fill ?? fill,
          }))
        }
      }
      nodes.push(node)
    }
  }

  // Extract sorted bin boundaries (unique edges) for data-driven brush snapping
  const boundarySet = new Set<number>()
  for (const bin of bins.values()) {
    boundarySet.add(bin.start)
    boundarySet.add(bin.end)
  }
  const binBoundaries = Array.from(boundarySet).sort((a, b) => a - b)

  return { nodes, binBoundaries }
}
