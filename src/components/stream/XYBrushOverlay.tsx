/**
 * XYBrushOverlay — d3-brush SVG overlay for XY frames.
 *
 * Renders a transparent SVG positioned above the canvas. Supports x, y, and
 * xy brush dimensions, bin snapping, and streaming brush tracking (shrinks/
 * clears the brush as data scrolls past the selected range).
 *
 * Key design decisions:
 *   - d3-brush lifecycle depends on [width, height, dimension, snap, binSize, snapDuring]
 *     only — scales and binBoundaries are read from refs to avoid teardown mid-drag.
 *   - Bin snapping keeps the x range on a bin grid: the binBoundaries edges (found
 *     by binary search), else every multiple of binSize.
 *   - A drag snaps out to whole bins on "end" events by default. Set snapDuring=true
 *     to also snap during drag (the "brush" event). A keyboard step moves an end to
 *     the edge nearest the usual 5% step, and at least one bin.
 *   - Streaming tracking guards against y-only dimension (no x-domain to track).
 *   - isProgrammaticMoveRef prevents re-entrant brush events from .move() calls.
 *   - A controlled `extent` moves the brush whenever it, the scales or the plot
 *     change, and again after each gesture or keyboard step (so the caller's
 *     value wins), but never mid-drag. Programmatic moves report nothing.
 *   - `onBrushEnd` fires once per pointer release, keyboard step or reset that
 *     changed the selection.
 *
 * Consumed by: StreamXYFrame (rendered when brush prop is set).
 */
import * as React from "react"
import { useRef, useLayoutEffect, useEffect, useMemo, useState } from "react"
import { select as d3Select } from "d3-selection"
import { brush as d3Brush, brushX as d3BrushX, brushY as d3BrushY, type BrushBehavior, type D3BrushEvent } from "d3-brush"
import type { StreamScales } from "./types"
import { resolveBinBoundaries } from "./binBoundaries"
import { useBrushAccessibility, type BrushKeyboardAction } from "./brushAccessibility"
import { applyBrushSelectionStyle } from "./brushTheme"
import { invertHeatmapBandValue, projectHeatmapBandDataValue } from "./heatmapBandTicks"
import type { XYBrushEndMeta, XYBrushExtent, XYBrushExtentInput } from "./xyBrushTypes"
import { axisEndMeta, pixelRange, rangeOf, sameRange } from "./brushControl"

export interface XYBrushOverlayProps {
  tabIndex?: number
  width: number
  height: number
  totalWidth: number
  totalHeight: number
  margin: { top: number; right: number; bottom: number; left: number }
  dimension: "x" | "y" | "xy"
  scales: StreamScales | null
  onBrush: (extent: { x: [number, number]; y: [number, number] } | null) => void
  binSize?: number
  snap?: "continuous" | "bin"
  /** Sorted bin boundary values for data-driven snapping (overrides uniform grid math when snap="bin"). Defensively sorted internally. */
  binBoundaries?: readonly number[]
  /** When true, snap during drag (not just on release). Default false. */
  snapDuring?: boolean
  streaming?: boolean
  /** Controlled selection: the brush moves to it, `null` clears it. Unset leaves the brush uncontrolled. */
  extent?: XYBrushExtentInput | null
  /** Called once per pointer release, keyboard step or reset that changed the selection. */
  onBrushEnd?: (extent: XYBrushExtent | null, meta: XYBrushEndMeta) => void
}

type Dimension = XYBrushOverlayProps["dimension"]
type BrushSelection = [number, number] | [[number, number], [number, number]]

function dataEndpoint(
  scale: { (value: number): number; invert: (pixel: number) => number; domain: () => unknown[] },
  endpoint: 0 | 1
): number {
  const edge = scale.domain()[endpoint]
  const pixel = scale(edge instanceof Date ? edge.getTime() : Number(edge))
  const value = invertHeatmapBandValue(scale, pixel) as number | Date
  return value instanceof Date ? value.getTime() : value
}

function boundedRange(
  range: [number, number],
  domain: [number, number],
  direction: -1 | 1,
  resize: boolean,
): [number, number] {
  const [minimum, maximum] = [Math.min(...domain), Math.max(...domain)]
  const amount = (maximum - minimum) / 20
  let [start, end] = range
  if (resize) {
    if (direction < 0) start = Math.max(minimum, start - amount)
    else end = Math.min(maximum, end + amount)
  } else {
    const width = end - start
    start = Math.max(minimum, Math.min(maximum - width, start + direction * amount))
    end = start + width
  }
  return [start, end]
}

/** The bin edges a `snap: "bin"` brush keeps its x range on. */
interface BinGrid {
  /** The last edge at or before a value (the first edge for a value before it). */
  floor(value: number): number
  /** The first edge at or after a value (the last edge for a value past it). */
  ceil(value: number): number
  /** The edge nearest a value, the earlier one on a tie. */
  nearest(value: number): number
  /** The edge one bin after (`1`) or before (`-1`) an edge, or the edge itself at the grid's end. */
  step(edge: number, direction: -1 | 1): number
}

/** Explicit edges (sorted here, since the searches need ascending order), else every multiple of `binSize`. */
function binGrid(boundaries: readonly number[] | undefined, binSize: number | undefined): BinGrid | null {
  const edges = resolveBinBoundaries(boundaries)
  if (edges) {
    const at = (index: number) => edges[Math.max(0, Math.min(edges.length - 1, index))]
    // The index of the last edge at or before a value; -1 before the first.
    const below = (value: number) => {
      let lo = -1, hi = edges.length - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (edges[mid] <= value) lo = mid
        else hi = mid - 1
      }
      return lo
    }
    const floor = (value: number) => at(below(value))
    const ceil = (value: number) => {
      const index = below(value)
      return edges[index] === value ? value : at(index + 1)
    }
    return {
      floor,
      ceil,
      nearest: (value) => {
        const [before, after] = [floor(value), ceil(value)]
        return value - before <= after - value ? before : after
      },
      step: (edge, direction) => at(below(edge) + direction),
    }
  }
  if (!binSize || binSize <= 0) return null
  return {
    floor: (value) => Math.floor(value / binSize) * binSize,
    ceil: (value) => Math.ceil(value / binSize) * binSize,
    nearest: (value) => Math.ceil(value / binSize - 0.5) * binSize,
    step: (edge, direction) => edge + direction * binSize,
  }
}

/**
 * A keyboard step on a bin grid. The range first widens to whole bins, as a drag snaps. Each end
 * the plain step moved then goes to the edge nearest where it landed, and at least one bin on, so a
 * step shorter than a bin still moves; neither passes the edges around the domain. An end the step
 * left alone stays put.
 */
function stepOnGrid(
  grid: BinGrid,
  range: [number, number],
  stepped: [number, number],
  direction: -1 | 1,
  domain: [number, number]
): [number, number] {
  const [minimum, maximum] = [Math.min(...domain), Math.max(...domain)]
  // Rounding in a clamped step or a pixel round trip moves an end by far less than this.
  const slack = Math.max(Math.abs(minimum), Math.abs(maximum), maximum - minimum) * 1e-14
  const whole: [number, number] = [grid.floor(range[0] + slack), grid.ceil(range[1] - slack)]
  const end = (index: 0 | 1) => {
    if ((stepped[index] - range[index]) * direction <= slack) return whole[index]
    const target = grid.nearest(stepped[index])
    const next = (target - whole[index]) * direction > 0 ? target : grid.step(whole[index], direction)
    return Math.min(grid.ceil(maximum), Math.max(grid.floor(minimum), next))
  }
  const snapped: [number, number] = [end(0), end(1)]
  if (snapped[0] === snapped[1]) {
    // Both ends chose one edge. Keep the leading end there and include the
    // adjacent bin behind it, so a narrow selection can still advance.
    if (direction > 0) snapped[0] = Math.max(grid.floor(minimum), grid.step(snapped[1], -1))
    else snapped[1] = Math.min(grid.ceil(maximum), grid.step(snapped[0], 1))
  }
  return snapped[0] < snapped[1] ? snapped : whole
}

/** The d3 brush selection that draws `extent`; `null` when its brushed axis is missing or unplaceable. */
function selectionOf(
  s: StreamScales,
  extent: XYBrushExtentInput,
  dimension: Dimension,
  width: number,
  height: number
): BrushSelection | null {
  const x = pixelRange(s.x, extent.x, width)
  const y = pixelRange(s.y, extent.y, height)
  if (!x || !y || (dimension !== "y" && !extent.x) || (dimension !== "x" && !extent.y)) return null
  return dimension === "x" ? x : dimension === "y" ? y : [[x[0], y[0]], [x[1], y[1]]]
}

/** The data extent a d3 brush selection covers; the unbrushed axis spans the plot. */
function extentOf(
  s: StreamScales,
  selection: BrushSelection,
  dimension: Dimension,
  width: number,
  height: number
): XYBrushExtent {
  const [[px0, py0], [px1, py1]] = dimension === "x"
    ? [[(selection as [number, number])[0], 0], [(selection as [number, number])[1], height]]
    : dimension === "y"
      ? [[0, (selection as [number, number])[0]], [width, (selection as [number, number])[1]]]
      : selection as [[number, number], [number, number]]
  return { x: rangeOf(s.x, [px0, px1], false), y: rangeOf(s.y, [py0, py1], true) }
}

/** Whether a selection reaches the start / end of the brushed axis (x, or y for a y brush). */
function endMeta(
  source: XYBrushEndMeta["source"],
  selection: BrushSelection | null,
  dimension: Dimension,
  width: number,
  height: number
): XYBrushEndMeta {
  if (!selection || dimension !== "xy") {
    return axisEndMeta(source, selection as [number, number] | null, dimension === "y" ? height : width, dimension === "y")
  }
  const [[left], [right]] = selection as [[number, number], [number, number]]
  return axisEndMeta(source, [left, right], width, false)
}

function sameExtent(a: XYBrushExtent | null, b: XYBrushExtent | null): boolean {
  if (!a || !b) return a === b
  return sameRange(a.x, b.x) && sameRange(a.y, b.y)
}

export function XYBrushOverlay({
  width,
  height,
  totalWidth,
  totalHeight,
  margin,
  dimension,
  scales,
  onBrush,
  binSize,
  snap,
  binBoundaries,
  snapDuring,
  streaming,
  extent: controlledExtent,
  onBrushEnd,
  tabIndex = 0
}: XYBrushOverlayProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  // d3-brush's `BrushBehavior` is generic over the datum bound to the
  // brush group selection. We don't bind data to the group, so
  // `unknown` is the right datum type at the seam.
  const brushRef = useRef<BrushBehavior<unknown> | null>(null)

  const onBrushRef = useRef(onBrush)
  onBrushRef.current = onBrush
  const onBrushEndRef = useRef(onBrushEnd)
  onBrushEndRef.current = onBrushEnd
  const controlledExtentRef = useRef(controlledExtent)
  controlledExtentRef.current = controlledExtent
  const controlled = controlledExtent !== undefined
  // The selection when the current pointer gesture began; null between gestures.
  const gestureRef = useRef<{ from: XYBrushExtent | null } | null>(null)
  // Bumped after a gesture or keyboard step so a controlled brush re-syncs to
  // the caller's value in the same render as any update the change caused.
  const [syncTick, setSyncTick] = useState(0)
  const scalesRef = useRef(scales)
  scalesRef.current = scales
  const grid = useMemo(() => (snap === "bin" ? binGrid(binBoundaries, binSize) : null), [snap, binBoundaries, binSize])
  const gridRef = useRef(grid)
  gridRef.current = grid

  const isProgrammaticMoveRef = useRef(false)
  const activeBrushExtentRef = useRef<{ x: [number, number]; y: [number, number] } | null>(null)

  const handleKeyboardAction = (action: BrushKeyboardAction) => {
    const s = scalesRef.current
    const brush = brushRef.current
    if (!s || !brush || !svgRef.current) return
    const g = d3Select(svgRef.current).select<SVGGElement>(".brush-g")
    const previous = activeBrushExtentRef.current
    if (action.type === "clear") {
      isProgrammaticMoveRef.current = true
      g.call(brush.move, null)
      isProgrammaticMoveRef.current = false
      activeBrushExtentRef.current = null
      onBrushRef.current(null)
      if (previous) onBrushEndRef.current?.(null, endMeta("keyboard", null, dimension, width, height))
      if (controlledExtentRef.current !== undefined) setSyncTick((tick) => tick + 1)
      return
    }

    const xDomain: [number, number] = [dataEndpoint(s.x, 0), dataEndpoint(s.x, 1)]
    const yDomain: [number, number] = [dataEndpoint(s.y, 0), dataEndpoint(s.y, 1)]
    const existing = previous
    let xRange: [number, number] = existing?.x ?? [
      xDomain[0] + (xDomain[1] - xDomain[0]) * 0.4,
      xDomain[0] + (xDomain[1] - xDomain[0]) * 0.6,
    ]
    let yRange: [number, number] = existing?.y ?? [
      yDomain[0] + (yDomain[1] - yDomain[0]) * 0.4,
      yDomain[0] + (yDomain[1] - yDomain[0]) * 0.6,
    ]
    const horizontal = action.direction === "left" || action.direction === "right"
    const direction = action.direction === "left" || action.direction === "down" ? -1 : 1
    if (horizontal && dimension !== "y") {
      const stepped = boundedRange(xRange, xDomain, direction, action.resize)
      xRange = grid ? stepOnGrid(grid, xRange, stepped, direction, xDomain) : stepped
    }
    if (!horizontal && dimension !== "x") yRange = boundedRange(yRange, yDomain, direction, action.resize)
    if ((horizontal && dimension === "y") || (!horizontal && dimension === "x")) return

    const extent = { x: xRange, y: yRange }
    const selection = selectionOf(s, extent, dimension, width, height)
    if (!selection) return
    isProgrammaticMoveRef.current = true
    g.call(brush.move, selection)
    isProgrammaticMoveRef.current = false
    activeBrushExtentRef.current = extent
    onBrushRef.current(extent)
    if (!sameExtent(previous, extent)) {
      onBrushEndRef.current?.(extent, endMeta("keyboard", selection, dimension, width, height))
    }
    if (controlledExtentRef.current !== undefined) setSyncTick((tick) => tick + 1)
  }
  const brushA11y = useBrushAccessibility({
    label: dimension === "xy" ? "Two-dimensional data range brush" : `${dimension.toUpperCase()} data range brush`,
    onAction: handleKeyboardAction,
  })

  useLayoutEffect(() => {
    if (!svgRef.current) return

    // Type the brush group selection as `SVGGElement` so the
    // brush's typed `move` / behavior call signatures resolve.
    const g = d3Select(svgRef.current).select<SVGGElement>(".brush-g")

    const brushFn =
      dimension === "x"
        ? d3BrushX()
        : dimension === "y"
          ? d3BrushY()
          : d3Brush()

    brushFn.extent([[0, 0], [width, height]])

    brushFn.on("start", () => {
      if (!isProgrammaticMoveRef.current) gestureRef.current = { from: activeBrushExtentRef.current }
    })

    /** The end of a pointer gesture: report a changed selection, then let a controlled brush re-sync. */
    const finishGesture = (extent: XYBrushExtent | null, selection: BrushSelection | null) => {
      const gesture = gestureRef.current
      gestureRef.current = null
      if (gesture && !sameExtent(gesture.from, extent)) {
        onBrushEndRef.current?.(extent, endMeta("pointer", selection, dimension, width, height))
      }
      if (controlledExtentRef.current !== undefined) setSyncTick((tick) => tick + 1)
    }

    brushFn.on("brush end", (event: D3BrushEvent<unknown>) => {
      if (isProgrammaticMoveRef.current) return

      const s = scalesRef.current
      if (!s) return

      if (!event.selection) {
        activeBrushExtentRef.current = null
        onBrushRef.current(null)
        if (event.type === "end") finishGesture(null, null)
        return
      }

      let selection = event.selection as BrushSelection
      const covered = extentOf(s, selection, dimension, width, height)
      let xRange = covered.x
      const yRange = covered.y

      // Snap out to whole bins: on "end" always, on "brush" only when snapDuring is true
      const grid = gridRef.current
      const shouldSnap = grid && dimension !== "y" &&
        (event.type === "end" || (event.type === "brush" && snapDuring))
      if (shouldSnap) {
        xRange = [grid.floor(xRange[0]), grid.ceil(xRange[1])]
        const snappedPx0 = projectHeatmapBandDataValue(s.x, xRange[0])
        const snappedPx1 = projectHeatmapBandDataValue(s.x, xRange[1])
        if (snappedPx0 != null && snappedPx1 != null) {
          isProgrammaticMoveRef.current = true
          if (dimension === "x") {
            selection = [snappedPx0, snappedPx1]
            g.call(brushFn.move, selection)
          } else if (dimension === "xy") {
            const sel = event.selection as [[number, number], [number, number]]
            selection = [[snappedPx0, sel[0][1]], [snappedPx1, sel[1][1]]]
            g.call(brushFn.move, selection)
          }
          isProgrammaticMoveRef.current = false
        }
      }

      const extent = { x: xRange, y: yRange }
      activeBrushExtentRef.current = extent
      onBrushRef.current(extent)
      if (event.type === "end") finishGesture(extent, selection)
    })

    g.call(brushFn)
    brushRef.current = brushFn

    applyBrushSelectionStyle(g.select(".selection"), 0.15)

    return () => {
      brushFn.on("start brush end", null)
      brushRef.current = null
    }
  }, [width, height, dimension, snap, binSize, snapDuring])

  // Controlled selection: move the brush to the caller's extent (or clear it),
  // never mid-drag, without reporting the move.
  const [cx0, cx1] = controlledExtent?.x ?? []
  const [cy0, cy1] = controlledExtent?.y ?? []
  const cleared = controlledExtent === null
  useEffect(() => {
    const brush = brushRef.current
    const target = controlledExtentRef.current
    if (target === undefined || !scales || !brush || !svgRef.current || gestureRef.current) return
    const selection = target ? selectionOf(scales, target, dimension, width, height) : null
    isProgrammaticMoveRef.current = true
    d3Select(svgRef.current).select<SVGGElement>(".brush-g").call(brush.move, selection)
    isProgrammaticMoveRef.current = false
    activeBrushExtentRef.current = selection ? extentOf(scales, selection, dimension, width, height) : null
  }, [controlled, cleared, cx0, cx1, cy0, cy1, scales, syncTick, width, height, dimension, snap, binSize, snapDuring])

  // Streaming brush tracking: reposition brush as scale domain shifts
  useEffect(() => {
    if (!streaming || !scales || !brushRef.current || !activeBrushExtentRef.current) return
    if (!svgRef.current) return
    // Streaming tracking only applies when we have an x-brush (x or xy dimension)
    if (dimension === "y") return

    const ext = activeBrushExtentRef.current
    const visibleMin = dataEndpoint(scales.x, 0)

    const g = d3Select(svgRef.current).select<SVGGElement>(".brush-g")

    // Brush fully off-screen (scrolled away)
    if (ext.x[1] <= visibleMin) {
      isProgrammaticMoveRef.current = true
      g.call(brushRef.current.move, null)
      isProgrammaticMoveRef.current = false
      activeBrushExtentRef.current = null
      onBrushRef.current(null)
      return
    }

    // Determine effective left edge (shrink if partially off-screen)
    let effectiveMin = ext.x[0]
    let extentChanged = false

    if (ext.x[0] < visibleMin) {
      // Up to the first bin edge still in view
      effectiveMin = gridRef.current ? gridRef.current.ceil(visibleMin) : visibleMin
      if (effectiveMin >= ext.x[1]) {
        isProgrammaticMoveRef.current = true
        g.call(brushRef.current.move, null)
        isProgrammaticMoveRef.current = false
        activeBrushExtentRef.current = null
        onBrushRef.current(null)
        return
      }
      extentChanged = true
    }

    const px0 = projectHeatmapBandDataValue(scales.x, effectiveMin)
    const px1 = projectHeatmapBandDataValue(scales.x, ext.x[1])
    if (px0 == null || px1 == null) return

    isProgrammaticMoveRef.current = true
    if (dimension === "x") {
      g.call(brushRef.current.move, [px0, px1])
    } else {
      const py0 = projectHeatmapBandDataValue(scales.y, ext.y[1])
      const py1 = projectHeatmapBandDataValue(scales.y, ext.y[0])
      if (py0 == null || py1 == null) {
        isProgrammaticMoveRef.current = false
        return
      }
      g.call(brushRef.current.move, [[px0, py0], [px1, py1]])
    }
    isProgrammaticMoveRef.current = false

    if (extentChanged) {
      const newExtent = { x: [effectiveMin, ext.x[1]] as [number, number], y: ext.y }
      activeBrushExtentRef.current = newExtent
      onBrushRef.current(newExtent)
    }
  }, [scales, streaming, dimension, snap, binSize])

  return (
    <svg
      ref={svgRef}
      width={totalWidth}
      height={totalHeight}
      {...brushA11y.svgProps}
      tabIndex={tabIndex}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        pointerEvents: "all"
      }}
    >
      <title>{brushA11y.svgProps["aria-label"]}</title>
      <desc id={brushA11y.descriptionId}>{brushA11y.description}</desc>
      <g className="brush-g" transform={`translate(${margin.left},${margin.top})`} />
    </svg>
  )
}
