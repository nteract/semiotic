"use client"
import { isTextTickLabel } from "./axisTickUtils"
import { useThemeSelector } from "../store/ThemeStore"
import type { Datum } from "../charts/shared/datumTypes"
import * as React from "react"
import { useMemo, useRef, useId } from "react"
import type { OrdinalColumn, OrdinalScales } from "./ordinalTypes"
import type { AnnotationContext } from "../realtime/types"
import type { ReactNode } from "react"
import type { LegendLayout, LegendValue } from "../types/legendTypes"
import { renderLegendFromConfig } from "./legendRenderer"
import { createDefaultAnnotationRules, renderAnnotationPass } from "../charts/shared/annotationRules"
import type { OnObservationCallback } from "../store/ObservationStore"
import {
  useAnnotationActivationOptions,
  type OnAnnotationActivateCallback
} from "../charts/shared/annotationActivation"
import { prepareFrameAnnotations, type AutoPlaceAnnotations } from "../recipes/annotationLayout"
import { filterAnnotationsByStatus } from "../charts/shared/annotationStatusFilter"
import type { AxisExtentMode } from "../charts/shared/axisExtent"
import { RadarAxes } from "./RadarAxes"
import { ordinalValueTicks } from "./ordinalAxisTicks"
import { SVGChartTitle } from "./SVGChartTitle"
import {
  overlayAccessibleDescription,
  overlayAccessibleIds,
  overlayAccessibleTitle
} from "./overlayAccessibleText"
import {
  axisTitleRoom,
  resolveOrdinalAxisChrome,
} from "../legendLayout"
import { resolveHorizontalTickLabelShift } from "./svgOverlayUtils"

interface OrdinalSVGOverlayProps {
  width: number
  height: number
  totalWidth: number
  totalHeight: number
  margin: { top: number; right: number; bottom: number; left: number }
  scales: OrdinalScales | null
  columns?: Record<string, OrdinalColumn>

  // Axes
  showAxes?: boolean
  showCategoryTicks?: boolean
  oLabel?: string
  rLabel?: string
  oFormat?: (d: string, index?: number) => string | React.ReactNode
  rFormat?: (d: number) => string
  /** Custom tick values for the value (r) axis */
  rTickValues?: number[]
  /** Align first tick label to start, last to end */
  tickLabelEdgeAlign?: boolean
  /** Axis extent mode. "nice" (default) uses d3-scale's rounded
   *  tick generator. "exact" pins the first and last value-axis
   *  tick to the actual data min and max with equidistant
   *  intermediate ticks. Ignored for the categorical (o) axis;
   *  applies to the value (r) axis only. */
  axisExtent?: AxisExtentMode

  // Grid
  showGrid?: boolean

  // Title
  title?: string | ReactNode
  /** Accessible long description; wins over the title-derived `<desc>` suffix. */
  description?: string
  /** Prefix for `<title>`/`<desc>` ids so multiple charts on a page do not collide. */
  decorative?: boolean
  idPrefix?: string

  // Legend
  legend?: LegendValue
  legendHoverBehavior?: (item: { label: string } | null) => void
  legendClickBehavior?: (item: { label: string }) => void
  legendHighlightedCategory?: string | null
  legendIsolatedCategories?: Set<string>
  legendPosition?: "right" | "left" | "top" | "bottom"
  legendLayout?: LegendLayout

  // Foreground graphics
  foregroundGraphics?: ReactNode

  // Annotations
  annotations?: Datum[]
  onAnnotationActivate?: OnAnnotationActivateCallback
  onObservation?: OnObservationCallback
  chartId?: string
  chartType?: string
  autoPlaceAnnotations?: AutoPlaceAnnotations
  svgAnnotationRules?: (
    annotation: Datum,
    index: number,
    context: AnnotationContext
  ) => ReactNode
  annotationFrame?: number

  // Annotation context enrichment
  xAccessor?: string
  yAccessor?: string
  annotationData?: Datum[]

  /** When true, grid lines and axis baselines are also rendered by OrdinalSVGUnderlay. */
  underlayRendered?: boolean
  /** Whether an opaque canvas hides the SVG underlay and needs an overlay copy. */
  canvasObscuresUnderlay?: boolean

  children?: ReactNode
}

// ── OrdinalSVGUnderlay ──────────────────────────────────────────────────
// Renders ONLY grid lines and axis baseline lines behind the canvas.

interface OrdinalSVGUnderlayProps {
  width: number
  height: number
  totalWidth: number
  totalHeight: number
  margin: { top: number; right: number; bottom: number; left: number }
  scales: OrdinalScales | null
  showAxes?: boolean
  showGrid?: boolean
  rFormat?: (d: number) => string
  rTickValues?: number[]
  axisExtent?: AxisExtentMode
}

function ordinalGrid(
  ticks: { pixel: number }[], horizontal: boolean, width: number, height: number
) {
  return (
    <g className="ordinal-grid">
      {ticks.map(({ pixel }, i) => (
        <line key={i} x1={horizontal ? pixel : 0} y1={horizontal ? 0 : pixel}
          x2={horizontal ? pixel : width} y2={horizontal ? height : pixel}
          stroke="var(--semiotic-grid, #e0e0e0)" strokeWidth={1} />
      ))}
    </g>
  )
}

export function OrdinalSVGUnderlay(props: OrdinalSVGUnderlayProps) {
  const {
    width,
    height,
    totalWidth,
    totalHeight,
    margin,
    scales,
    showAxes,
    showGrid
  } = props
  const { rTickValues, axisExtent, rFormat } = props
  const isRadial = scales?.projection === "radial"
  const isHorizontal = scales?.projection === "horizontal"

  const valueTicks = useMemo(() => {
    if (!scales || isRadial || !showGrid) return []
    // Share value ticks (including repeated-label removal) with the overlay
    // and static renderer so grid lines stay under their labels.
    return ordinalValueTicks(scales, { width, height }, axisExtent, rTickValues, rFormat)
  }, [scales, isRadial, rTickValues, axisExtent, rFormat, showGrid, width, height])

  const hasGrid = showGrid && scales && !isRadial
  const hasBaselines = showAxes && scales && !isRadial

  if (!hasGrid && !hasBaselines) return null

  return (
    <svg
      role="presentation"
      width={totalWidth}
      height={totalHeight}
      overflow="visible"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        pointerEvents: "none",
        overflow: "visible"
      }}
    >
      <g transform={`translate(${margin.left},${margin.top})`}>
        {/* Grid lines */}
        {hasGrid && (
          ordinalGrid(valueTicks, isHorizontal, width, height)
        )}

        {hasBaselines && (
          <>
            <line x1={0} y1={0} x2={0} y2={height} stroke="var(--semiotic-border, #ccc)" strokeWidth={1} />
            <line x1={0} y1={height} x2={width} y2={height} stroke="var(--semiotic-border, #ccc)" strokeWidth={1} />
          </>
        )}
      </g>
    </svg>
  )
}



export function OrdinalSVGOverlay(props: OrdinalSVGOverlayProps) {
  const {
    width,
    height,
    totalWidth,
    totalHeight,
    margin,
    scales,
    columns,
    showAxes,
    showCategoryTicks: showCategoryTicksProp,
    oLabel,
    rLabel,
    oFormat,
    rFormat,
    showGrid,
    title,
    description,
    idPrefix,
    decorative = false,
    legend,
    legendHoverBehavior,
    legendClickBehavior,
    legendHighlightedCategory,
    legendIsolatedCategories,
    legendPosition = "right",
    legendLayout,
    foregroundGraphics,
    annotations,
    onAnnotationActivate,
    onObservation,
    chartId,
    chartType,
    autoPlaceAnnotations,
    svgAnnotationRules,
    annotationFrame: _annotationFrame,
    xAccessor: annXAccessor,
    yAccessor: annYAccessor,
    annotationData,
    underlayRendered,
    canvasObscuresUnderlay = true,
    children
  } = props
  const themeCohesion = useThemeSelector(state => state.theme.annotationCohesion)
  const annotationActivation = useAnnotationActivationOptions({
    onAnnotationActivate,
    onObservation,
    chartId,
    chartType
  })

  const isRadial = scales?.projection === "radial"
  const isHorizontal = scales?.projection === "horizontal"
  const showCategoryTicks = showCategoryTicksProp !== false
  const rendersUnderlayAboveCanvas = !underlayRendered || canvasObscuresUnderlay
  const legendAxisChrome = resolveOrdinalAxisChrome({
    showAxes,
    projection: isRadial ? "radial" : isHorizontal ? "horizontal" : "vertical",
    hasCategoryLabel: Boolean(oLabel),
    hasValueLabel: Boolean(rLabel),
  })
  const { bottomTitleOffset, leftAxisLabelMargin } = axisTitleRoom(
    margin, legend ? legendPosition : undefined, legendAxisChrome, legendLayout,
  )

  // Use actual column centers and retain labels that fit beside the previous
  // visible label, including uneven bands and zero-width columns.
  const categoryTicks = useMemo(() => {
    if (!showAxes || !showCategoryTicks || !scales || isRadial) return []
    const band = scales.o.bandwidth()
    const all = scales.o.domain().map((cat, index) => ({
      value: cat,
      pixel: columns?.[cat]?.middle ?? (scales.o(cat) ?? 0) + band / 2,
      label: oFormat ? oFormat(cat, index) : cat
    }))
    if (all.length <= 2) return all

    // Estimate each label independently, then compare adjacent label
    // footprints. Using the longest label for *both* sides of every gap
    // over-thins ordinary mixed-length category sets (for example,
    // Alpha/Beta/Gamma/Delta/Epsilon at 360px) even when the labels do fit.
    // A centered label occupies half of its footprint on either side of its
    // tick, so two adjacent labels need half of each footprint plus the
    // desired visual gap. ReactNode labels are rendered in a 60×24
    // foreignObject and cannot be measured here, so use that conservative
    // footprint.
    const footprint = (label: React.ReactNode): number => {
      if (isHorizontal) {
        return typeof label === "string" || typeof label === "number" ? 16 : 24
      }
      if (typeof label === "string" || typeof label === "number") {
        // 6.5 px/char mirrors SVGOverlay's deterministic SSR-safe estimate.
        return String(label).length * 6.5
      }
      return 60
    }
    const minimumGap = isHorizontal ? 0 : 6
    let lastPixel = -Infinity
    let lastFootprint = 0
    return all.filter((tick) => {
      const current = footprint(tick.label)
      if (tick.pixel - lastPixel < (lastFootprint + current) / 2 + minimumGap) return false
      lastPixel = tick.pixel
      lastFootprint = current
      return true
    })
  }, [showAxes, showCategoryTicks, scales, columns, oFormat, isRadial, isHorizontal])

  // Value ticks (linear scale) — custom rTickValues override d3 ticks
  const rTickValues = props.rTickValues
  const tickLabelEdgeAlign = props.tickLabelEdgeAlign
  const axisExtent = props.axisExtent
  const valueTicks = useMemo(() => {
    if ((!showAxes && !showGrid) || !scales || (isRadial && !(scales.radar && showGrid))) return []
    // Rounded mode shares its size-dependent count with domain construction.
    return ordinalValueTicks(scales, { width, height }, axisExtent, rTickValues, rFormat)
  }, [showAxes, showGrid, scales, rFormat, isRadial, rTickValues, axisExtent, width, height])

  // Persistent cache for sticky annotation positions
  const stickyPositionCacheRef = useRef<Map<number, { x: number; y: number }>>(new Map())

  // Clear sticky cache when annotation count changes to avoid mismatched indices.
  // We compare length (not reference) to avoid clearing on every render when
  // callers pass inline annotation arrays.
  const prevAnnotationsLenRef = useRef(annotations?.length ?? 0)
  const currentLen = annotations?.length ?? 0
  if (prevAnnotationsLenRef.current !== currentLen) {
    prevAnnotationsLenRef.current = currentLen
    stickyPositionCacheRef.current = new Map()
  }

  // Annotations
  const renderedAnnotations = useMemo(() => {
    if (!annotations || annotations.length === 0) return null
    const visibleAnnotations = filterAnnotationsByStatus(annotations)

    const defaultRules = createDefaultAnnotationRules("ordinal", annotationActivation)

    // Expose both ordinal (o) and range (r) scales properly.
    // For vertical bars: x = category center (o + bandwidth/2), y = value (r)
    // For horizontal bars: x = value (r), y = category center (o + bandwidth/2)
    const isHoriz = scales?.projection === "horizontal"
    type AnnotationAxisScale = NonNullable<NonNullable<AnnotationContext["scales"]>["x"]>
    const oCentered = scales?.o
      ? (((v: string) => (scales.o(v) ?? 0) + scales.o.bandwidth() / 2) as unknown as AnnotationAxisScale)
      : null

    const context: AnnotationContext = {
      scales: scales
        ? {
            x: isHoriz ? scales.r : oCentered || scales.r,
            y: isHoriz ? oCentered || scales.r : scales.r,
            time: scales.r,
            value: scales.r,
            o: scales.o,
          }
        : null,
      timeAxis: "x",
      xAccessor: annXAccessor,
      yAccessor: annYAccessor,
      width,
      height,
      data: annotationData,
      frameType: "ordinal",
      projection: isHoriz ? "horizontal" : "vertical",
      stickyPositionCache: stickyPositionCacheRef.current
    }

    const layoutAnnotations = prepareFrameAnnotations(visibleAnnotations, context, autoPlaceAnnotations, themeCohesion)

    // Dispatch → drop empty renders → apply emphasis hierarchy (shared with the
    // XY overlay). Falsy-node filtering matches the prior `.filter(Boolean)`.
    return renderAnnotationPass(layoutAnnotations, defaultRules, svgAnnotationRules, context)
  }, [annotations, autoPlaceAnnotations, themeCohesion, svgAnnotationRules, width, height, scales, annXAccessor, annYAccessor, annotationData, annotationActivation])

  const hasContent = showAxes || title || description || legend || foregroundGraphics || (renderedAnnotations && renderedAnnotations.length > 0) || showGrid || children
  const generatedId = useId()
  const { titleId, descId, labelledBy } = overlayAccessibleIds(idPrefix || chartId || generatedId)
  if (!hasContent) return null

  // Both axes share the same label and tick geometry. Orientation decides
  // which set of readings belongs on the left and which goes below the plot.
  function axis(category: boolean, ticks: { pixel: number; label: ReactNode }[], label?: string) {
    const left = category === isHorizontal
    const side = left ? "left" : "bottom"
    const zero = scales?.r(0) ?? height
    const baseline = category && zero >= 0 && zero <= height ? zero : height
    const border = "var(--semiotic-border, #ccc)"
    const tickStyle = { userSelect: "none", fontSize: "var(--semiotic-tick-font-size, 12px)" } as const
    const titleX = left ? 15 - leftAxisLabelMargin : width / 2
    const titleY = left ? height / 2 : height + bottomTitleOffset
    return (
      <g className={"semiotic-axis semiotic-axis-" + side} data-orient={side}>
        {rendersUnderlayAboveCanvas && (left
          ? <line x1={0} y1={0} x2={0} y2={height} stroke={border} strokeWidth={1} />
          : <line x1={0} y1={baseline} x2={width} y2={baseline} stroke={border} strokeWidth={1} />)}
        {rendersUnderlayAboveCanvas && !left && !category && zero > 1 && zero < width - 1 && (
          <line x1={zero} y1={0} x2={zero} y2={height} stroke={border} strokeWidth={1} strokeDasharray="4,4" />
        )}
        {ticks.map((tick, i) => {
          const align = !category && tickLabelEdgeAlign
          const anchor = left ? "end" : align && i === 0 ? "start" : align && i === ticks.length - 1 ? "end" : "middle"
          const shift = !left && !category && isTextTickLabel(tick.label)
            ? resolveHorizontalTickLabelShift(anchor, tick.pixel, tick.label, 12, { min: -margin.left, max: width + margin.right })
            : 0
          return (
            <g key={i} transform={"translate(" + (left ? 0 : tick.pixel) + "," + (left ? tick.pixel : height) + ")"}>
              <line x2={left ? -5 : undefined} y2={left ? undefined : 5} stroke={border} strokeWidth={1} />
              {isTextTickLabel(tick.label) ? (
                <text x={left ? -8 : shift || undefined} y={left ? undefined : 18}
                  textAnchor={anchor} dominantBaseline={left ? "middle" : undefined}
                  fill="var(--semiotic-text-secondary, #666)" className="semiotic-axis-tick"
                  fontSize={12} style={tickStyle}>{tick.label}</text>
              ) : (
                <foreignObject x={left ? -68 : -30} y={left ? -12 : 6} width={60} height={24} style={{ overflow: "visible" }}>
                  <div style={{ ...tickStyle, textAlign: left ? "right" : "center" }}>{tick.label}</div>
                </foreignObject>
              )}
            </g>
          )
        })}
        {label && (
          <text x={titleX} y={titleY} textAnchor="middle" fill="var(--semiotic-text, #333)"
            transform={left ? "rotate(-90, " + titleX + ", " + titleY + ")" : undefined}
            fontSize={12} className="semiotic-axis-label"
            style={{ userSelect: "none", fontSize: "var(--semiotic-axis-label-font-size, 12px)" }}>
            {label}
          </text>
        )}
      </g>
    )
  }

  return (
    <svg
      role={decorative ? "presentation" : "img"}
      data-semiotic-overlay=""
      aria-labelledby={decorative ? undefined : labelledBy}
      width={totalWidth}
      height={totalHeight}
      overflow="visible"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        pointerEvents: "none",
        overflow: "visible"
      }}
    >
      {!decorative && (
        <>
          <title id={titleId}>{overlayAccessibleTitle(title, "Ordinal Chart")}</title>
      <desc id={descId}>
        {overlayAccessibleDescription(title, description, {
          familyPhrase: "ordinal data visualization",
          fallback: "Ordinal data visualization"
        })}
      </desc>
        </>
      )}
      <g transform={`translate(${margin.left},${margin.top})`}>
        {/* Grid lines (skipped when underlayRendered — they're in OrdinalSVGUnderlay) */}
        {showGrid && scales && !isRadial && rendersUnderlayAboveCanvas && (
          ordinalGrid(valueTicks, isHorizontal, width, height)
        )}

        {/* Axes */}
        {showAxes && scales?.radar && (
          <g transform={"translate(" + width / 2 + "," + height / 2 + ")"}>
            <RadarAxes scales={scales} format={oFormat} showLabels={showCategoryTicks}
              ticks={valueTicks} />
          </g>
        )}
        {showAxes && scales && !isRadial && (
          <g className="ordinal-axes">
            {axis(true, categoryTicks, oLabel)}
            {axis(false, valueTicks, rLabel)}
          </g>
        )}

        {/* Annotations */}
        {renderedAnnotations}

        {/* Foreground graphics */}
        {foregroundGraphics}

        {children}
      </g>

      <SVGChartTitle title={title} totalWidth={totalWidth} marginTop={margin.top} />

      {/* Legend */}
      {renderLegendFromConfig({
        legend, totalWidth, totalHeight, margin, legendPosition, title,
        legendLayout,
        axisChrome: legendAxisChrome,
        legendHoverBehavior, legendClickBehavior, legendHighlightedCategory, legendIsolatedCategories,
      })}
    </svg>
  )
}
