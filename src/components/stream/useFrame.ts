/**
 * useFrame shares motion preferences, responsive sizing, theme tracking,
 * logical time, scheduling, pointer coalescing, and accessibility IDs across
 * the five Stream Frames.
 *
 * Family-specific stores, hit testing, and scene construction remain in the
 * frame. Frames own returned refs and supply their defaults. Scheduler and
 * pointer callbacks remain stable; graphics resolve from current props and
 * scales. See useFrame.test.ts for the shared behavior contracts.
 */
"use client"

import type * as React from "react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useId } from "react"
import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { useThemeSelector } from "../store/ThemeStore"
import type { SemioticTheme } from "../store/themeCore"
import { useReducedMotion } from "./useMediaPreferences"
import { useResponsiveSize } from "./useResponsiveSize"
import { introSignature, resolveAnimateConfig } from "./pipelineTransitionUtils"
import type { AnimateProp, ResolvedIntro } from "./pipelineTransitionUtils"
import type { TransitionConfig } from "./types"
import {
  clearCSSColorCache,
  subscribeToCSSColorInvalidation
} from "./renderers/resolveCSSColor"
import { subscribeToFillPatternEngine } from "./fillPattern/runtime"
import type { HoverPointerCoords } from "./hoverUtils"
import { FrameRuntime, type FrameClock, type FrameRandom } from "./FrameRuntime"
import { reserveFrameChromeMargin } from "./titleLayout"
import {
  clampLegendReservation,
  reserveBottomAxisTitle,
  reserveLegendMargin,
  type AxisChromeInput,
} from "../legendLayout"
import type { LegendLayout, LegendValue } from "../types/legendTypes"

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect

/**
 * The public scheduling surface `useFrame` accepts. Existing injected
 * schedulers may invoke callbacks immediately; retain that compatibility
 * while the browser default defers them to an animation frame.
 */
export interface FrameScheduler {
  requestAnimationFrame(callback: FrameRequestCallback): number
  cancelAnimationFrame(handle: number): void
}

const browserFrameScheduler: FrameScheduler = {
  // `requestAnimationFrame` is a Window API. Prefer `window` when it exists
  // rather than retaining a host at module evaluation time.
  requestAnimationFrame: (callback) => (
    typeof window === "undefined" ? globalThis : window
  ).requestAnimationFrame(callback),
  cancelAnimationFrame: (handle) => (
    typeof window === "undefined" ? globalThis : window
  ).cancelAnimationFrame(handle),
}

// ── Margin handling ─────────────────────────────────────────────────────────

/**
 * Frame-supplied margin defaults. Each Stream Frame has its own — XY's
 * differs from Ordinal's, Network has both a default and a CENTERED variant
 * for radial chart types. The hook accepts the resolved default and
 * shallow-merges user margin on top.
 */
export interface FrameMargin {
  top: number
  right: number
  bottom: number
  left: number
}

// ── Foreground / background graphics ────────────────────────────────────────

/**
 * Foreground/background graphics can be a ReactNode (rendered as-is) or a
 * function that receives the current `{ size, margin }` and returns one.
 * The function form lets users place chrome relative to the chart area.
 */
export type FrameGraphicsProp =
  ReactNode
  | ((ctx: { size: number[]; margin: FrameMargin }) => ReactNode)

function resolveGraphics(
  graphics: FrameGraphicsProp | undefined,
  size: number[],
  margin: FrameMargin,
): ReactNode {
  if (typeof graphics === "function") {
    return (graphics as (ctx: { size: number[]; margin: FrameMargin }) => ReactNode)({ size, margin })
  }
  return graphics
}

// ── Hook input / output ─────────────────────────────────────────────────────

export interface UseFrameInput {
  /** Resolved size `[width, height]`. Each frame defaults its `size` prop
   *  before calling, so this is never undefined. */
  sizeProp: [number, number]
  /** Frame's `responsiveWidth` prop. */
  responsiveWidth: boolean | undefined
  /** Frame's `responsiveHeight` prop. */
  responsiveHeight: boolean | undefined
  /** Frame's user-supplied margin (always partial — each side optional).
   *  Matches the `margin?:` prop type on every Stream Frame. */
  userMargin: Partial<FrameMargin> | undefined
  /** Frame's family-default margin. Shallow-merged with `userMargin`. */
  marginDefault: FrameMargin
  /**
   * Visual title rendered by the frame's SVG chrome. A title reserves a small
   * top strip before plot geometry is calculated so compact caller margins do
   * not place marks directly beneath the title.
   */
  title?: ReactNode
  /** Optional legend; a top-positioned legend reserves its first row. */
  legend?: unknown
  /** Legend placement used for shared top-chrome clearance. */
  legendPosition?: "right" | "left" | "top" | "bottom"
  /** Shared legend metrics used to reserve direct-frame plot space. */
  legendLayout?: LegendLayout
  /** Axis chrome adjacent to the legend, when the frame has axes. */
  axisChrome?: AxisChromeInput
  /** A chart HOC already calculated the legend-aware margin. */
  legendMarginReserved?: boolean
  /** Frame's `foregroundGraphics` prop. */
  foregroundGraphics?: FrameGraphicsProp
  /** Frame's `backgroundGraphics` prop. */
  backgroundGraphics?: FrameGraphicsProp
  /** Frame's `animate` prop. */
  animate?: AnimateProp
  /** Frame's `transition` prop (legacy / explicit form). */
  transitionProp?: TransitionConfig
  /**
   * Optional rAF seam for deterministic frame tests or an embedding runtime.
   * It owns both render scheduling and pointer-move coalescing. Omit it to
   * use the browser's `requestAnimationFrame` / `cancelAnimationFrame`.
   */
  frameScheduler?: FrameScheduler
  /** Monotonic wall-clock seam used by the frame runtime. */
  clock?: FrameClock
  /** Injectable random seam. A serializable `seed` takes effect when omitted. */
  random?: FrameRandom
  /** Serializable deterministic random seed for frame-local stochastic work. */
  seed?: number
  /** Freeze logical frame time while paused. Opt-in so existing frame families retain their policy. */
  paused?: boolean
  /** Freeze logical frame time while the document is hidden. Opt-in per frame family. */
  suspendWhenHidden?: boolean
  /**
   * Frame's `dirtyRef` (the flag that forces a full canvas redraw on the
   * next paint). When provided, useFrame installs a theme-change effect
   * that bumps it to `true`, clears the CSS-var cache, and queues a
   * render for the next paint.
   *
   * `dirtyRef` is optional and owned by the frame (not the hook) because its initial
   * value differs — only `StreamXYFrame` inits to `false`; Ordinal,
   * Network, and Geo all init to `true` (required for first-paint
   * timing on those three).
   */
  themeDirtyRef?: React.MutableRefObject<boolean>
  /**
   * Skip the mount-time invalidation while retaining later theme-change
   * repaints. Useful for frames that synchronously paint their initial settled
   * state and would otherwise queue a redundant animation frame on mount.
   */
  skipInitialThemeInvalidation?: boolean
}

export interface UseFrameResult {
  /** Reduced-motion preference at last render (for re-render gating). */
  reducedMotion: boolean
  /** Reduced-motion ref-mirror so render closures see the latest value
   *  without depending on it. */
  reducedMotionRef: React.MutableRefObject<boolean>
  /** Ref to attach to the responsive container. */
  responsiveRef: ReturnType<typeof useResponsiveSize>[0]
  /** Resolved size `[width, height]` accounting for `responsiveWidth/Height`. */
  size: [number, number]
  /** Effective margin (`marginDefault` ⊕ `userMargin`). */
  margin: FrameMargin
  /** Plot width after margins, with a one-pixel minimum for layout. */
  adjustedWidth: number
  /** Plot height after margins, with a one-pixel minimum for layout. */
  adjustedHeight: number
  /** Resolved foreground (function-or-node, evaluated). */
  resolvedForeground: ReactNode
  /** Resolved background (function-or-node, evaluated). */
  resolvedBackground: ReactNode
  /** Current theme from the ThemeStore — re-renders on theme change. */
  currentTheme: SemioticTheme
  /** Resolved transition config from `animate`/`transition` props. */
  transition: ReturnType<typeof resolveAnimateConfig>["transition"]
  /**
   * The intro to run on first render, or `false` for none. Stable across
   * renders while its settings are unchanged, so it can sit in a store config.
   */
  introEnabled: ResolvedIntro | false
  /** Stable id for the AccessibleDataTable region (hash-suffixed). */
  tableId: string
  /** Shared logical clock, pause/visibility policy, and RNG seam for this host. */
  frameRuntime: FrameRuntime

  // ── rAF-coalesced render scheduling ──────────────────────────────────
  // The frame body assigns its render closure to `renderFnRef.current`;
  // calling `scheduleRender()` queues a single rAF that invokes it. A
  // second `scheduleRender()` while a rAF is already pending is a no-op
  // (coalescing). The scheduler releases the token immediately before an
  // rAF-driven render runs. Frame render closures also reset
  // `rafRef.current = null` at the start because hydration can invoke them
  // synchronously, outside this scheduler callback. That lets either path
  // call `scheduleRender()` itself — e.g. to continue an animation — without
  // being silently coalesced into a frame that's already running.
  //
  // The hook installs an unmount effect that cancels any pending rAF —
  // frames no longer need their own cancel-on-unmount for this ref
  // (other unmount cleanup like move-coalesce or adapter teardown stays
  // frame-local).

  /** Token of the pending rAF, or `null` if none. `0` is a valid token. */
  rafRef: React.MutableRefObject<number | null>
  /** Frame assigns its render closure here. */
  renderFnRef: React.MutableRefObject<() => void>
  /** Queue a render on the next animation frame. Coalesces. */
  scheduleRender: () => void
  /** Cancel a queued render, if any. Direct/hydration paints use this before
   * taking over so a stale rAF cannot race a synchronous frame. */
  cancelRender: () => void
  /** Run a queued render synchronously, if one is pending. A fresh client
   * mount calls this from a layout effect so the first displayed frame
   * already includes the scene and its SVG overlay. */
  flushRender: () => void

  // ── Hover / pointer event coalescing ─────────────────────────────────
  // Pointer events fire faster than the display refreshes — sometimes
  // 240Hz on hi-fi mice. Each pointermove triggers a hit test and a
  // tooltip re-render; coalescing into one-per-rAF keeps the hover path
  // bounded at the display refresh rate.
  //
  // Frame body assigns the family-specific handler bodies to
  // `hoverHandlerRef.current` (called with HoverPointerCoords on each
  // coalesced event) and `hoverLeaveRef.current` (called on
  // pointerleave; e.g. clears tooltip state). Wire the canvas to
  // `onPointerMove` and `onPointerLeave` returned here.
  //
  // The hook owns: rAF coalescing, cleanup of the pending move on
  // unmount, and the pendingMoveCoordsRef nullification on leave.

  /** Frame assigns its hover handler closure here. Refresh updates presentation
   *  after a scene rebuild without replaying pointer callbacks. */
  hoverHandlerRef: React.MutableRefObject<(coords: HoverPointerCoords, refresh?: boolean) => void>
  /** Frame assigns its pointer-leave closure here. */
  hoverLeaveRef: React.MutableRefObject<() => void>
  /** Stable callback to attach to canvas's onPointerMove (or onMouseMove).
   *  Captures the coords and queues a single rAF to drain into hoverHandlerRef. */
  onPointerMove: (e: { clientX: number; clientY: number; pointerType?: string }) => void
  /** Process a queued move before a newer synchronous activation changes state. */
  flushPointerMove: (event?: Pick<React.MouseEvent, "clientX" | "clientY" | "nativeEvent">) => void
  /** Stable callback to attach to canvas's onPointerLeave (or onMouseLeave).
   *  Cancels any pending hover rAF and invokes hoverLeaveRef. */
  onPointerLeave: (event?: { type: string }) => void
  /** Last pointer position over the frame. Frames use this to refresh
   *  geometry-derived presentation while marks animate under a stationary
   *  pointer; reading/writing the ref never schedules work by itself. */
  pointerStateRef: React.MutableRefObject<{
    inside: boolean
    clientX: number
    clientY: number
    pointerType?: string
  }>
}

/**
 * Bundles the universally-shared setup boilerplate that opens every
 * Stream Frame. Stores and scene construction remain family-specific.
 */
export function useFrame(input: UseFrameInput): UseFrameResult {
  // ── Reduced motion + ref-mirror ───────────────────────────────────────
  // The ref-mirror pattern lets render closures read the latest value
  // without rebinding (useReducedMotion subscribes via media query, so it
  // updates on system pref change without remounting).
  const reducedMotion = useReducedMotion()
  const reducedMotionRef = useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion

  // ── Responsive sizing ─────────────────────────────────────────────────
  const [responsiveRef, size] = useResponsiveSize(
    input.sizeProp,
    input.responsiveWidth,
    input.responsiveHeight,
  )
  const sizeWidth = size[0]
  const sizeHeight = size[1]
  // `useResponsiveSize` may return a fresh tuple with unchanged dimensions.
  // Keep legend geometry stable in that case so the memoized margin remains a
  // stable dependency for frame rendering work.
  const legendSize = useMemo<[number, number]>(
    () => [sizeWidth, sizeHeight],
    [sizeWidth, sizeHeight],
  )

  // ── Margin merge + adjusted dimensions ────────────────────────────────
  // Memoized so frames using `margin` as a useMemo dependency don't loop.
  const hasTitle = Boolean(input.title)
  const margin = useMemo<FrameMargin>(() => {
    // The top-legend floor belongs to the legend reservation (here, or in the
    // chart when `legendMarginReserved`), so the compact-frame cap below can
    // shrink it like any other legend side. Flooring it here first would put
    // it in the baseline the cap never goes below.
    const resolved = reserveFrameChromeMargin(
      { ...input.marginDefault, ...input.userMargin },
      hasTitle,
    )
    reserveBottomAxisTitle(resolved, input.axisChrome)
    if (input.legend && !input.legendMarginReserved) {
      const baseline = { ...resolved }
      const position = input.legendPosition ?? "right"
      reserveLegendMargin(resolved, {
        legend: input.legend as LegendValue,
        position,
        size: legendSize,
        hasTitle,
        legendLayout: input.legendLayout,
        axisChrome: input.axisChrome,
      })
      clampLegendReservation(resolved, baseline, legendSize, position)
    }
    return resolved
  }, [
    input.marginDefault,
    input.userMargin,
    input.legend,
    input.legendPosition,
    input.legendLayout,
    input.axisChrome,
    input.legendMarginReserved,
    hasTitle,
    legendSize,
  ])
  // Keep layouts nondegenerate when chrome consumes the available space.
  const adjustedWidth = Math.max(1, size[0] - margin.left - margin.right)
  const adjustedHeight = Math.max(1, size[1] - margin.top - margin.bottom)

  // ── Foreground / background resolution ────────────────────────────────
  const resolvedForeground = resolveGraphics(input.foregroundGraphics, size, margin)
  const resolvedBackground = resolveGraphics(input.backgroundGraphics, size, margin)

  // ── Theme tracking ────────────────────────────────────────────────────
  // The selector subscribes to `state.theme`, so a theme change anywhere
  // re-renders the frame. The frame typically also feeds this into a
  // theme-change effect that calls clearCSSColorCache + scheduleRender.
  const currentTheme = useThemeSelector(
    (s: { theme: SemioticTheme }) => s.theme,
  )

  // ── Animate → transition resolution ───────────────────────────────────
  const { transition, intro } = resolveAnimateConfig(input.animate, input.transitionProp)
  const introKey = introSignature(intro)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `introKey` is the value identity of `intro`; its schedule compares by identity
  const introEnabled = useMemo<ResolvedIntro | false>(() => intro ?? false, [introKey, intro?.schedule])

  // ── Stable table id ───────────────────────────────────────────────────
  // useId is stable across renders, hydration-safe, and unique per instance.
  // The `semiotic-table-` prefix gives the SkipToTableLink something readable.
  const reactId = useId()
  const tableId = `semiotic-table-${reactId}`

  // ── Logical time, visibility, and seeded randomness ──────────────────
  // Construct once so the logical clock and seeded generator retain state
  // across React renders. `configure` only replaces sources when their
  // identity/seed changes; it never replays elapsed hidden/paused wall time.
  const frameRuntimeRef = useRef<FrameRuntime | null>(null)
  if (!frameRuntimeRef.current) {
    const initiallyVisible = input.suspendWhenHidden
      ? typeof document === "undefined" || !document.hidden
      : true
    frameRuntimeRef.current = new FrameRuntime({
      clock: input.clock,
      random: input.random,
      seed: input.seed,
      paused: input.paused,
      visible: initiallyVisible,
    })
  }
  const frameRuntime = frameRuntimeRef.current
  frameRuntime.configure({ clock: input.clock, random: input.random, seed: input.seed })

  // ── rAF-coalesced render scheduling ──────────────────────────────────
  // Owned here so any future tweak to the coalescing semantics (deferred
  // commits, scheduler integration, etc.) is one source of truth.
  // `0` is a valid requestAnimationFrame token, so pending state must use a
  // distinct sentinel, independent of the host's choice of handle values.
  const rafRef = useRef<number | null>(null)
  const frameSchedulerRef = useRef<FrameScheduler>(input.frameScheduler ?? browserFrameScheduler)
  frameSchedulerRef.current = input.frameScheduler ?? browserFrameScheduler
  const pendingRafSchedulerRef = useRef<FrameScheduler | null>(null)
  const synchronouslyRenderingRef = useRef(false)
  const renderFnRef = useRef<() => void>(() => {})
  const scheduleRender = useCallback(() => {
    // A deterministic scheduler is allowed to invoke its callback before
    // `requestAnimationFrame` returns. A frame that requests continuation
    // during that synchronous render must not recurse indefinitely; browser
    // callbacks remain free to queue their normal next frame.
    if (rafRef.current !== null || synchronouslyRenderingRef.current) return
    const scheduler = frameSchedulerRef.current
    // Browsers always invoke rAF asynchronously, but an injected host may
    // flush synchronously. Do not write its already-fired
    // handle back into `rafRef` after the callback has cleared it.
    let firedSynchronously = false
    let requestReturned = false
    const handle = scheduler.requestAnimationFrame(() => {
      firedSynchronously = true
      const synchronous = !requestReturned
      if (synchronous) synchronouslyRenderingRef.current = true
      rafRef.current = null
      pendingRafSchedulerRef.current = null
      try {
        // A browser animation frame runs outside React's lifecycle. Commit the
        // overlay state this paint sets (scales, annotations, HTML marks)
        // before the browser displays the canvas it just drew. A scheduler
        // that fires before returning runs in its caller's context instead.
        if (synchronous) renderFnRef.current()
        else flushSync(renderFnRef.current)
      } finally {
        if (synchronous) synchronouslyRenderingRef.current = false
      }
    })
    requestReturned = true
    if (!firedSynchronously) {
      rafRef.current = handle
      pendingRafSchedulerRef.current = scheduler
    }
  }, [])
  const cancelRender = useCallback(() => {
    if (rafRef.current === null) return
    const scheduler = pendingRafSchedulerRef.current ?? frameSchedulerRef.current
    scheduler.cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    pendingRafSchedulerRef.current = null
  }, [])
  const flushRender = useCallback(() => {
    if (rafRef.current === null) return
    cancelRender()
    renderFnRef.current()
  }, [cancelRender])

  // Pausing records elapsed active time before the freeze. The layout effect
  // prevents a queued paint from advancing an animation after a committed
  // paused prop change.
  useIsomorphicLayoutEffect(() => {
    frameRuntime.setPaused(input.paused === true)
  }, [frameRuntime, input.paused])

  useEffect(() => {
    if (!input.suspendWhenHidden || typeof document === "undefined") {
      frameRuntime.setVisible(true)
      return
    }
    const updateVisibility = () => frameRuntime.setVisible(!document.hidden)
    updateVisibility()
    document.addEventListener("visibilitychange", updateVisibility)
    return () => document.removeEventListener("visibilitychange", updateVisibility)
  }, [frameRuntime, input.suspendWhenHidden])

  // Cancel any pending rAF on unmount. Frames may still install their own
  // unmount cleanup for things the hook doesn't own (pointermove
  // coalescing, DataSourceAdapter teardown), but the rafRef cleanup is
  // now centralized.
  useEffect(() => cancelRender, [cancelRender])

  // ── Pointer event coalescing (hover handler) ──────────────────────────
  const hoverHandlerRef = useRef<(coords: HoverPointerCoords, refresh?: boolean) => void>(() => {})
  const hoverLeaveRef = useRef<() => void>(() => {})
  const pointerStateRef = useRef({
    inside: false,
    clientX: 0,
    clientY: 0,
    pointerType: undefined as string | undefined
  })
  const pendingMoveCoordsRef = useRef<HoverPointerCoords | null>(null)
  const moveRafRef = useRef<number | null>(null)
  const pendingMoveSchedulerRef = useRef<FrameScheduler | null>(null)
  const flushPendingMove = useCallback(() => {
    const coords = pendingMoveCoordsRef.current
    pendingMoveCoordsRef.current = null
    if (coords) hoverHandlerRef.current(coords)
  }, [])
  const onPointerMove = useCallback((e: { clientX: number; clientY: number; pointerType?: string }) => {
    const coords = { clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType }
    Object.assign(pointerStateRef.current, coords).inside = true
    pendingMoveCoordsRef.current = coords
    if (moveRafRef.current === null) {
      const scheduler = frameSchedulerRef.current
      let firedSynchronously = false
      const handle = scheduler.requestAnimationFrame(() => {
        firedSynchronously = true
        moveRafRef.current = null
        pendingMoveSchedulerRef.current = null
        flushPendingMove()
      })
      if (!firedSynchronously) {
        moveRafRef.current = handle
        pendingMoveSchedulerRef.current = scheduler
      }
    }
  }, [flushPendingMove])
  const flushPointerMove = useCallback((event?: Pick<React.MouseEvent, "clientX" | "clientY" | "nativeEvent">) => {
    // Touch pointers leave the surface before their compatibility click.
    // Re-hit the final activation position so tap-to-inspect detail persists.
    if (event && (event.nativeEvent as PointerEvent).pointerType === "touch") {
      onPointerMove({ clientX: event.clientX, clientY: event.clientY, pointerType: "touch" })
    }
    if (moveRafRef.current !== null) {
      const scheduler = pendingMoveSchedulerRef.current ?? frameSchedulerRef.current
      scheduler.cancelAnimationFrame(moveRafRef.current)
      moveRafRef.current = null
      pendingMoveSchedulerRef.current = null
    }
    flushPendingMove()
  }, [flushPendingMove, onPointerMove])
  const onPointerLeave = useCallback((event?: { type: string }) => {
    // Chromium can dispatch a compatibility mouseleave after a touch click.
    // Only a real pointer leave or explicit dismissal should clear tap detail.
    if (event?.type === "mouseleave" && pointerStateRef.current.pointerType === "touch") return
    pointerStateRef.current.inside = false
    pendingMoveCoordsRef.current = null
    flushPointerMove()
    hoverLeaveRef.current()
  }, [flushPointerMove])

  // WCAG 1.4.13: Escape dismisses a pointer tooltip without moving the
  // pointer, as leaving the frame does. The next pointer move shows it again.
  useEffect(() => {
    if (typeof document === "undefined") return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && pointerStateRef.current.inside) onPointerLeave()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [onPointerLeave])

  // Cleanup pending hover rAF on unmount alongside the render-rAF cancel.
  useEffect(() => {
    return () => {
      pendingMoveCoordsRef.current = null
      flushPointerMove()
    }
  }, [flushPointerMove])

  // ── Theme-change effect ───────────────────────────────────────────────
  // When the theme changes (currentTheme reference changes), invalidate
  // the per-canvas CSS-var color cache, force a full redraw on the next
  // paint, and schedule that paint. Identical pattern across all four
  // frames; only installed when the frame opts in by
  // passing themeDirtyRef.
  //
  // Note: `clearCSSColorCache` accepts an optional canvas argument that
  // it doesn't use (the cache is global, keyed on a version counter).
  // Both the canvas-arg and argless call sites in the four frames
  // reduced to a single global counter bump; we use the argless form.
  const themeDirtyRef = input.themeDirtyRef
  const didRunThemeEffectRef = useRef(false)
  useIsomorphicLayoutEffect(() => {
    if (!themeDirtyRef) return
    const initialRun = !didRunThemeEffectRef.current
    didRunThemeEffectRef.current = true
    if (initialRun && input.skipInitialThemeInvalidation) return
    clearCSSColorCache()
    themeDirtyRef.current = true
    scheduleRender()
  }, [currentTheme, input.skipInitialThemeInvalidation, scheduleRender, themeDirtyRef])

  // A scoped CSS override or external color-scheme/class toggle can change
  // canvas paints without changing ThemeStore. The shared CSS-color observer
  // invalidates its cache and notifies only frames in the affected DOM branch;
  // this subscription supplies the missing repaint for already-settled frames.
  useEffect(() => {
    if (!themeDirtyRef) return
    return subscribeToCSSColorInvalidation(
      () => responsiveRef.current,
      () => {
        themeDirtyRef.current = true
        scheduleRender()
      }
    )
  }, [responsiveRef, scheduleRender, themeDirtyRef])

  // The fill-pattern engine loads on first use. A frame that painted outlines
  // while waiting repaints its retained scene once the engine is ready.
  useEffect(() => {
    if (!themeDirtyRef) return
    return subscribeToFillPatternEngine(() => {
      themeDirtyRef.current = true
      scheduleRender()
    })
  }, [scheduleRender, themeDirtyRef])

  // A fill pattern with `motion` holds still under reduced motion and stops
  // asking for frames. Turning the preference off repaints once, which starts
  // it moving again (and turning it on repaints the still frame).
  const motionPreferenceSeen = useRef(reducedMotion)
  useEffect(() => {
    if (!themeDirtyRef || motionPreferenceSeen.current === reducedMotion) return
    motionPreferenceSeen.current = reducedMotion
    themeDirtyRef.current = true
    scheduleRender()
  }, [reducedMotion, scheduleRender, themeDirtyRef])

  return {
    reducedMotion,
    reducedMotionRef,
    responsiveRef,
    size,
    margin,
    adjustedWidth,
    adjustedHeight,
    resolvedForeground,
    resolvedBackground,
    currentTheme,
    transition,
    introEnabled,
    tableId,
    frameRuntime,
    rafRef,
    renderFnRef,
    scheduleRender,
    cancelRender,
    flushRender,
    hoverHandlerRef,
    hoverLeaveRef,
    onPointerMove,
    flushPointerMove,
    onPointerLeave,
    pointerStateRef,
  }
}
