import type * as React from "react"
import { clamp } from "../utils/clamp"
import type { Viewport } from "./besideTooltipPlacement"
import { besideTooltip } from "./loadBesideTooltip"
import { useLazyFrameEngine } from "../stream/useLazyFrameEngine"
import { useThemeSelector, type SemioticTheme } from "../store/ThemeStore"
import { useRef, useState, useLayoutEffect, useReducer } from "react"
import { flushSync } from "react-dom"
import {
  defaultTooltipStyle,
  hasOwnTooltipChrome,
  hasTooltipContent,
  useTooltipChrome,
  useRenderedRootOwnsChrome
} from "./tooltipChrome"

interface FlippingTooltipProps {
  /** X position within the chart area (relative to margin.left) */
  x: number
  /** Y position within the chart area (relative to margin.top) */
  y: number
  /** Chart area width (excluding margins) */
  containerWidth: number
  /** Chart area height (excluding margins) */
  containerHeight: number
  /** Chart margins */
  margin: { left: number; top: number; right: number; bottom: number }
  /** Tooltip content */
  children: React.ReactNode
  /** The callback owns chrome independently of its returned element tree. */
  contentOwnsChrome?: boolean
  /** CSS class name for the wrapper */
  className?: string
  /** z-index (default 1) */
  zIndex?: number
  /** Allow a beside tooltip to extend beyond the frame. Geo frames clip by default. */
  overflowsFrame?: boolean
  /**
   * The hover's place in its run, written to `data-semiotic-hover-run`:
   * `"first"` for the hover that started a run, `"continuing"` after. CSS can
   * animate the tooltip in on the first and leave the rest still.
   */
  hoverRun?: "first" | "continuing"
}

export type TooltipPosition = { left: number; top: number; flipX: boolean; flipY: boolean }
export type PositionInput = Pick<FlippingTooltipProps, "x" | "y" | "containerWidth" | "containerHeight" | "margin" | "overflowsFrame"> & {
  width: number
  height: number
}

export function containTooltip({ x, y, containerWidth, containerHeight, width, height }: PositionInput): TooltipPosition {
  const flipX = containerWidth - x < width + 12
  const flipY = containerHeight - y < height + 12
  return {
    left: clamp(x + (flipX ? -width - 12 : 12), 0, containerWidth - width),
    top: clamp(y + (flipY ? -height - 4 : 4), 0, containerHeight - height),
    flipX, flipY,
  }
}

/**
 * True when the tooltip content's root element looks like the
 * consumer is handling chrome themselves. Signals (any one is enough):
 *
 *   1. Component-type `ownsChrome: true` (for components that paint
 *      chrome internally — avoids double-wrap).
 *   2. An inline `background` / `backgroundColor` on `style`.
 *   3. `data-semiotic-tooltip-chrome` for CSS-class-only chrome
 *      where the background is defined outside the React element.
 *
 * These read the React element before it renders. After rendering,
 * `FlippingTooltip` also reads the DOM: a single rendered root element
 * carrying `data-semiotic-tooltip-chrome` owns chrome however many
 * components produced it.
 *
 * **`.semiotic-tooltip` class alone is NOT ownership.** Charts and
 * examples repeatedly return `<div className="semiotic-tooltip">…</div>`
 * without a background (expecting a global CSS rule or theme var that
 * is missing or transparent). Treating the class as ownership was the
 * transparent-tooltip regression. Shared helpers that truly own chrome
 * pass `defaultTooltipStyle` (inline background) or `ownsChrome`.
 *
 * When none of these fire, `FlippingTooltip` paints `defaultTooltipStyle`
 * on its wrapper so the tooltip can never come out chrome-less.
 */
export const hasOwnChrome = hasOwnTooltipChrome

/**
 * Viewport-aware tooltip wrapper that flips horizontally and vertically,
 * then clamps to the chart area when neither side has enough room.
 *
 * On first render, uses a heuristic (similar to the old 70%/30% thresholds).
 * After measuring the actual tooltip size via ref, repositions precisely to
 * prevent clipping against container edges.
 *
 * Placement is exposed on the wrapper as `data-placement` (`"pending"`
 * before measurement, then `"placed"`) and `data-flip-x` / `data-flip-y`.
 * A consumer CSS `transition` on `left`/`top` eases same-side moves only:
 * the first placement and any flip set an inline `transition: none`, so the
 * tooltip never glides in from the pointer or swings across it.
 * `data-semiotic-hover-run` is `"first"` on the hover that starts a run and
 * `"continuing"` after, so an entrance animation can play once per run.
 *
 * Defensive behaviors:
 *
 *   - **Empty content guard.** Null, false and other React-empty callback
 *     results suppress the wrapper as well as its content.
 *   - **Chrome guarantee.** If the rendered tooltip content does not declare
 *     chrome ownership, the wrapper applies `defaultTooltipStyle` so the
 *     tooltip always has a visible background, padding, and shadow.
 *   - **Non-finite position guard.** Returns `null` when `x` or `y` is
 *     `NaN` / `Infinity`. The frame's hover plumbing can occasionally
 *     produce a non-finite hit-test result during a scale rebuild or
 *     when a custom layout emits a degenerate vertex; without the
 *     guard, React throws `'NaN' is an invalid value for the 'top' css
 *     style property` and the entire frame stops rendering.
 */
export function FlippingTooltip({
  x,
  y,
  containerWidth,
  containerHeight,
  margin,
  children,
  contentOwnsChrome = false,
  className = "stream-frame-tooltip",
  zIndex = 1,
  overflowsFrame = true,
  hoverRun,
  placement,
}: FlippingTooltipProps & {
  placement?: NonNullable<SemioticTheme["tooltip"]>["placement"]
}) {
  const themeChrome = useTooltipChrome()
  const [viewport, setViewport] = useState<Viewport>()
  const { left: marginLeft, top: marginTop } = margin
  // Position guard. The early-return form (before hooks) tripped React's
  // "static flag" hook-order check when y oscillated between NaN and a
  // finite number (the hover handler can emit either as a frame transitions
  // through a degenerate hit-test). Treat the guard as a render-time
  // decision instead so the hooks always run in the same order, and emit
  // null at the very end when the position is unusable.
  const active = Number.isFinite(x) && Number.isFinite(y) && hasTooltipContent(children)
  const themePlacement = useThemeSelector(state => state.theme.tooltip?.placement)
  const beside = (placement ?? themePlacement) === "beside" && active
  const [, refresh] = useReducer(n => n + 1, 0)
  const pending = useLazyFrameEngine(beside, besideTooltip, "beside tooltip placement", refresh)
  const visible = active && !pending.current
  const policy = beside ? besideTooltip.get() : null

  const ref = useRef<HTMLDivElement>(null)
  const declaresChrome =
    themeChrome === "none" || contentOwnsChrome || hasOwnTooltipChrome(children)
  const rendersOwnChrome = useRenderedRootOwnsChrome(
    ref,
    !declaresChrome && visible
  )
  const ownsChrome = declaresChrome || rendersOwnChrome
  const [measured, setMeasured] = useState<{
    width: number
    height: number
    ownsChrome: boolean
  } | null>(null)

  // Measure once on mount/container changes, then let ResizeObserver report
  // actual content-box changes. Depending directly on `children` made a fresh
  // tooltip React element re-run this layout effect after every parent hover
  // render. In browsers, fractional layout jitter could then alternate the
  // measured width by a tiny amount and synchronously set state forever.
  // Dropping fallback chrome changes the box, so each size records the chrome
  // it was taken with and a chrome change re-measures before the first paint.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      // Placement uses untransformed chart pixels. This wrapper is border-box,
      // so its computed dimensions preserve fractional sizes without inheriting
      // an ancestor's CSS scale from the viewport bounding rectangle.
      const style = getComputedStyle(el)
      let width = parseFloat(style.width)
      let height = parseFloat(style.height)
      // Avoid a second layout read when computed dimensions already suffice.
      if (!width || !height) {
        const rect = el.getBoundingClientRect()
        width = width || rect.width
        height = height || rect.height
      }
      if (!Number.isFinite(width) || !Number.isFinite(height)) return
      setMeasured((prev) => {
        // Sub-pixel text/layout jitter does not affect flip placement. Treat
        // differences below half a CSS pixel as the same size so an observer
        // cannot create a measurement → render → measurement feedback loop.
        if (
          prev &&
          prev.ownsChrome === ownsChrome &&
          Math.abs(prev.width - width) < 0.5 &&
          Math.abs(prev.height - height) < 0.5
        ) {
          return prev
        }
        return { width, height, ownsChrome }
      })
    }

    measure()
    const stop = policy?.observe(el, marginLeft, marginTop, setViewport)

    // Observer callbacks run after browser layout and before paint. Commit the
    // re-placement synchronously so a content-size change never paints one
    // frame at the previous box; a plain state update would land after paint.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => flushSync(measure))
    observer?.observe(el)
    return () => {
      observer?.disconnect()
      stop?.()
    }
  }, [className, containerWidth, containerHeight, visible, ownsChrome, policy, marginLeft, marginTop])

  // The placement of the last committed render. Read during render and
  // written after commit, so a StrictMode double render compares against the
  // same value.
  const committedPlacement = useRef<{ flipX: boolean; flipY: boolean } | null>(null)

  // A size taken under the other chrome describes a different box, so the
  // tooltip stays unplaced until the current box is measured.
  const size = measured?.ownsChrome === ownsChrome ? measured : null

  const position = policy?.position ?? containTooltip
  const box = size ? position({
    x, y, width: size.width, height: size.height, containerWidth, containerHeight, margin, overflowsFrame
  }, viewport) : null
  const { left, top, flipX, flipY } = box ?? { left: x, top: y, flipX: false, flipY: false }
  const tx = x > containerWidth * 0.7 ? "calc(-100% - 12px)" : "12px"
  const ty = y < containerHeight * 0.3 ? "4px" : "calc(-100% - 4px)"
  const transform = box ? "none" : `translate(${tx}, ${ty})`

  // Chrome auto-apply: if the rendered content's root already carries
  // explicit chrome, the user/helper handled it — don't double up.
  // Otherwise apply `defaultTooltipStyle` to the wrapper itself so the
  // tooltip is never transparent. Prefer intrinsic width, capped to the plot
  // width so block content can wrap before placement is measured. Border-box
  // sizing includes the default chrome's padding in this cap.
  const previous = committedPlacement.current
  // A consumer's CSS transition should only ease moves along the same side.
  // The first measured placement and every flip jump instead.
  const instantMove = !box || !previous ||
    previous.flipX !== box.flipX || previous.flipY !== box.flipY
  useLayoutEffect(() => {
    committedPlacement.current = box
  })

  const compositeClassName = ownsChrome
    ? className
    : `${className} semiotic-tooltip`.trim()
  // Late guard return: bail AFTER all hooks have run so the hook call
  // order stays stable across re-renders. An earlier early-return form
  // (before useRef / useState / useLayoutEffect) tripped React's
  // "Expected static flag was missing" check whenever y oscillated
  // between NaN and a finite number.
  if (!visible) return null
  return (
    <div
      ref={ref}
      className={compositeClassName}
      data-placement={box ? "placed" : "pending"}
      data-flip-x={flipX}
      data-flip-y={flipY}
      data-semiotic-hover-run={hoverRun}
      style={{
        ...(!ownsChrome && defaultTooltipStyle),
        position: "absolute",
        left: margin.left + left,
        top: margin.top + top,
        transform,
        transition: instantMove ? "none" : undefined,
        pointerEvents: "none",
        zIndex,
        width: "max-content",
        maxWidth: ownsChrome
          ? containerWidth
          : `min(${containerWidth}px, ${defaultTooltipStyle.maxWidth})`,
        boxSizing: "border-box"
      }}
    >
      {children}
    </div>
  )
}
