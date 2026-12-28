/**
 * Transition animation for XY pipeline scene nodes.
 *
 * Handles identity-based enter/update/exit transitions:
 *   - snapshotPositions: captures current scene state before rebuild
 *   - getNodeIdentity: stable key generation per node type
 *   - startTransition: sets up interpolation from old→new positions
 *   - advanceTransition: per-frame tick with easing
 *
 * Line/area path join lives in pipelinePathJoin.ts.
 * Consumed by: PipelineStore.computeScene (after decay/pulse)
 */
import { clamp } from "../utils/clamp"
import { snapSceneTargets } from "./pipelineSceneTargets"
import type {
  SceneNode,
  PointSceneNode,
  RectSceneNode,
  HeatcellSceneNode,
  CandlestickSceneNode,
  GlyphSceneNode,
  SymbolSceneNode,
  TransitionConfig,
  Style,
} from "./types"
import { computeEasing, computeRawProgress, lerp, now as getTimestamp, snapshotOpacity } from "./pipelineTransitionUtils"
import type { IntroMark, ResolvedIntro } from "./pipelineTransitionUtils"
import { introDuration, orderFractions, planIntroTimings, timedProgress, type IntroTimed } from "./introPlan"
import { sceneTravel } from "./transitionTravel"
import { resolveTravelDuration } from "./travelDuration"
import {
  advancePathNode,
  collectExitPathNodes,
  joinPathByIdentity,
  snapshotPathNode,
  snapPathNode,
  startPathTransition,
} from "./pipelinePathJoin"
import type {
  IntroPlot,
  IntroStart,
  PrevPath,
  PrevPosition,
  TransitionContext,
  TransitionState,
} from "./pipelineTransitionTypes"

export type { IntroPlot, IntroStart, PrevPath, PrevPosition, TransitionContext, TransitionState }
export { joinPathByIdentity }

// ── Identity ───────────────────────────────────────────────────────────

/**
 * Get a stable identity key for a scene node.
 *
 * Exit stubs (created during startTransition for scrolled-off nodes) have
 * `datum: null` and carry their original identity on `_transitionKey`. If a
 * new transition starts while exits are still in the scene, resolving their
 * identity via the datum-less fallback (e.g. `c:${index}`) would reshuffle
 * which exit matches which key on the next snapshot. Preferring the stored
 * `_transitionKey` keeps exits stable across overlapping transitions.
 */
export function getNodeIdentity(ctx: TransitionContext, node: SceneNode, index: number): string | null {
  if (node._transitionKey) return node._transitionKey
  switch (node.type) {
    case "point": {
      if (node.pointId) return `p:${node.pointId}`
      if (ctx.runtimeMode === "streaming" && node.datum) {
        const xVal = ctx.getX(node.datum)
        const yVal = ctx.getY(node.datum)
        if (ctx.getCategory) {
          const cat = ctx.getCategory(node.datum)
          return `p:${cat}:${xVal}:${yVal}`
        }
        if (xVal != null && yVal != null) return `p:${xVal}:${yVal}`
      }
      return `p:${index}`
    }
    case "glyph":
      // Custom layouts set pointId (the hit/annotation identity); fall back
      // to position in the tally so unkeyed unit charts still fade sanely.
      return node.pointId ? `g:${node.pointId}` : `g:${index}`
    case "symbol":
      return node.pointId ? `s:${node.pointId}` : `s:${index}`
    case "rect":
      return `r:${node.group || ""}:${node.datum?.binStart ?? node.datum?.category ?? index}`
    case "heatcell":
      return `h:${node.x}_${node.y}`
    case "candlestick":
      return node.datum == null ? `c:${index}` : `c:${ctx.getX(node.datum)}`
    case "line":
      return `l:${node.group || "_default"}`
    case "area":
      return `a:${node.group || "_default"}`
    default:
      return null
  }
}

// ── Opacity helpers ────────────────────────────────────────────────────

/** Transition opacity is independent of the authored fill/stroke channels. */
export function resolveMarkOpacity(style?: Style | null): number {
  return style?.opacity ?? 1
}

// ── Snapshot ────────────────────────────────────────────────────────────

/**
 * Snapshot current scene node positions before rebuild.
 */
export function snapshotPositions(
  ctx: TransitionContext,
  scene: SceneNode[],
  prevPositionMap: Map<string, PrevPosition>,
  prevPathMap: Map<string, PrevPath>
): void {
  prevPositionMap.clear()
  prevPathMap.clear()
  for (let i = 0; i < scene.length; i++) {
    const node = scene[i]
    const key = getNodeIdentity(ctx, node, i)
    if (!key) continue
    if (node.type === "point") {
      prevPositionMap.set(key, {
        x: node.x,
        y: node.y,
        r: node.r,
        ...snapshotOpacity(node.style),
      })
    } else if (node.type === "glyph") {
      // `r` carries the glyph's size so position AND scale interpolate.
      prevPositionMap.set(key, {
        x: node.x,
        y: node.y,
        r: node.size,
        ...snapshotOpacity(node.style),
        glyph: node.glyph,
      })
    } else if (node.type === "symbol") {
      // `r` carries the symbol's size, as it does for glyphs.
      prevPositionMap.set(key, {
        x: node.x,
        y: node.y,
        r: node.size,
        ...snapshotOpacity(node.style),
        symbol: { symbolType: node.symbolType, path: node.path, rotation: node.rotation },
      })
    } else if (node.type === "rect" || node.type === "heatcell") {
      prevPositionMap.set(key, {
        x: node.x,
        y: node.y,
        w: node.w,
        h: node.h,
        ...snapshotOpacity(node.style),
        ...(node.type === "rect" && key.startsWith("rz:") && {
          rect: { style: node.style, roundedTop: node.roundedTop, roundedEdge: node.roundedEdge, group: node.group }
        }),
      })
    } else if (node.type === "candlestick") {
      // `w` carries bodyWidth so the exit stub can render at the same width
      // the bar had before disappearing — otherwise exits would snap to the
      // default 6px regardless of the scene-computed value.
      prevPositionMap.set(key, {
        x: node.x,
        y: node.openY,
        w: node.bodyWidth,
        openY: node.openY,
        closeY: node.closeY,
        highY: node.highY,
        lowY: node.lowY,
        ...snapshotOpacity(node.style),
      })
    } else if (node.type === "line" || node.type === "area") {
      snapshotPathNode(ctx, node, key, prevPathMap)
    }
  }
}

// ── Start Transition ───────────────────────────────────────────────────

/**
 * After scene rebuild, set up transition from old to new positions.
 * Detects entering nodes (new, no prev match) and exiting nodes (prev, no new match).
 * Mutates scene and exitNodes in place. Returns updated state.
 */
export function startTransition(
  ctx: TransitionContext,
  transition: TransitionConfig,
  state: TransitionState,
  prevPositionMap: Map<string, PrevPosition>,
  prevPathMap: Map<string, PrevPath>,
  startTime = getTimestamp(),
  intro?: IntroStart
): TransitionState {
  let duration = intro?.duration ?? transition.duration ?? 300
  if (prevPositionMap.size === 0 && prevPathMap.size === 0) {
    // A plot-wide reveal moves no mark; it still needs a running clock.
    if (intro) state.activeTransition = { startTime: startTime + intro.delay, duration, intro: true }
    return state
  }

  // Clear any previously-appended exit nodes from the scene before processing
  if (state.exitNodes.length > 0) {
    const exitSet = new Set(state.exitNodes)
    state.scene = state.scene.filter(n => !exitSet.has(n))
    state.exitNodes = []
  }

  let hasChanges = false
  const matchedPrevKeys = new Set<string>()
  const matchedPrevPathKeys = new Set<string>()

  for (let i = 0; i < state.scene.length; i++) {
    const node = state.scene[i]
    const key = getNodeIdentity(ctx, node, i)
    if (!key) continue

    node._transitionKey = key

    if (node.type === "line" || node.type === "area") {
      if (startPathTransition(ctx, node, prevPathMap.get(key), matchedPrevPathKeys, key)) {
        hasChanges = true
      }
      continue
    }

    const prev = prevPositionMap.get(key)

    if (node.type === "point") {
      if (prev) {
        matchedPrevKeys.add(key)
        const target = { x: node.x, y: node.y, r: node.r }
        node._targetOpacity = resolveMarkOpacity(node.style)
        if (prev.x !== target.x || prev.y !== target.y || prev.r !== target.r) {
          node._targetX = target.x
          node._targetY = target.y
          node._targetR = target.r
          node.x = prev.x
          node.y = prev.y
          node.r = prev.r ?? node.r
          hasChanges = true
        }
      } else {
        node._targetOpacity = resolveMarkOpacity(node.style)
        node.style = { ...node.style, opacity: 0 }
        hasChanges = true
      }
    } else if (node.type === "glyph" || node.type === "symbol") {
      if (prev) {
        matchedPrevKeys.add(key)
        const target = { x: node.x, y: node.y, size: node.size }
        node._targetOpacity = resolveMarkOpacity(node.style)
        if (prev.x !== target.x || prev.y !== target.y || prev.r !== target.size) {
          node._targetX = target.x
          node._targetY = target.y
          node._targetR = target.size
          node.x = prev.x
          node.y = prev.y
          node.size = prev.r ?? node.size
          hasChanges = true
        }
      } else {
        node._targetOpacity = resolveMarkOpacity(node.style)
        node.style = { ...node.style, opacity: 0 }
        hasChanges = true
      }
    } else if (node.type === "rect") {
      if (prev) {
        matchedPrevKeys.add(key)
        if (ctx.snapX) {
          prev.x = node.x
          prev.w = node.w
        }
        const target = { x: node.x, y: node.y, w: node.w, h: node.h }
        node._targetOpacity = resolveMarkOpacity(node.style)
        if (prev.x !== target.x || prev.y !== target.y || prev.w !== target.w || prev.h !== target.h) {
          node._targetX = target.x
          node._targetY = target.y
          node._targetW = target.w
          node._targetH = target.h
          node.x = prev.x
          node.y = prev.y
          node.w = prev.w ?? node.w
          node.h = prev.h ?? node.h
          hasChanges = true
        }
      } else {
        node._targetOpacity = resolveMarkOpacity(node.style)
        node.style = { ...node.style, opacity: 0 }
        hasChanges = true
      }
    } else if (node.type === "heatcell") {
      if (prev) {
        matchedPrevKeys.add(key)
        const target = { x: node.x, y: node.y, w: node.w, h: node.h }
        node._targetOpacity = resolveMarkOpacity(node.style)
        if (prev.x !== target.x || prev.y !== target.y || prev.w !== target.w || prev.h !== target.h) {
          node._targetX = target.x
          node._targetY = target.y
          node._targetW = target.w
          node._targetH = target.h
          node.x = prev.x
          node.y = prev.y
          node.w = prev.w ?? node.w
          node.h = prev.h ?? node.h
          hasChanges = true
        }
      } else {
        node._targetOpacity = resolveMarkOpacity(node.style)
        node.style = { ...(node.style || {}), opacity: 0 }
        hasChanges = true
      }
    } else if (node.type === "candlestick") {
      if (prev && prev.openY != null) {
        matchedPrevKeys.add(key)
        const target = {
          x: node.x, openY: node.openY, closeY: node.closeY,
          highY: node.highY, lowY: node.lowY,
        }
        node._targetOpacity = resolveMarkOpacity(node.style)
        const moved = prev.x !== target.x
          || prev.openY !== target.openY
          || prev.closeY !== target.closeY
          || prev.highY !== target.highY
          || prev.lowY !== target.lowY
        if (moved) {
          node._targetX = target.x
          node._targetOpenY = target.openY
          node._targetCloseY = target.closeY
          node._targetHighY = target.highY
          node._targetLowY = target.lowY
          node.x = prev.x
          node.openY = prev.openY
          node.closeY = prev.closeY ?? node.closeY
          node.highY = prev.highY ?? node.highY
          node.lowY = prev.lowY ?? node.lowY
          hasChanges = true
        }
      } else {
        // Entering candlestick — fade in from 0
        node._targetOpacity = resolveMarkOpacity(node.style)
        node.style = { ...(node.style || {}), opacity: 0 }
        hasChanges = true
      }
    }
  }

  const pathExits = collectExitPathNodes(prevPathMap, matchedPrevPathKeys)
  if (pathExits.length) {
    state.exitNodes.push(...pathExits)
    hasChanges = true
  }

  // Detect exit discrete nodes: keys in prevPositionMap not matched in new scene
  for (const [key, prev] of prevPositionMap) {
    if (matchedPrevKeys.has(key)) continue
    const exit = {
      style: snapshotOpacity(prev), datum: null,
      _targetOpacity: 0, _transitionKey: key
    }
    if (key.startsWith("p:")) {
      const exitNode: PointSceneNode = {
        ...exit,
        type: "point", x: prev.x, y: prev.y, r: prev.r ?? 3,
      }
      state.exitNodes.push(exitNode)
    } else if (key.startsWith("g:") && prev.glyph) {
      // Exiting glyph fades out as itself, in the neutral exit ink the
      // other mark types use.
      const exitNode: GlyphSceneNode = {
        ...exit,
        type: "glyph", x: prev.x, y: prev.y, size: prev.r ?? 12,
        // Neutral ink for both role paints so accent parts fade out too rather
        // than vanishing (an undefined accent resolves to transparent).
        glyph: prev.glyph, color: "#999", accent: "#999",
      }
      state.exitNodes.push(exitNode)
    } else if (key.startsWith("s:") && prev.symbol) {
      const exitNode: SymbolSceneNode = {
        ...exit,
        type: "symbol", x: prev.x, y: prev.y, size: prev.r ?? 64,
        ...prev.symbol,
        style: { ...exit.style, fill: "#999" }
      }
      state.exitNodes.push(exitNode)
    } else if (key.startsWith("rz:") && prev.rect) {
      const exitNode: RectSceneNode = {
        ...exit,
        type: "rect", x: prev.x, y: prev.y, w: prev.w ?? 0, h: prev.h ?? 0,
        ...prev.rect,
        style: { ...prev.rect.style, ...exit.style }
      }
      state.exitNodes.push(exitNode)
    } else if (key.startsWith("r:")) {
      const exitNode: RectSceneNode = {
        ...exit,
        type: "rect", x: prev.x, y: prev.y, w: prev.w ?? 0, h: prev.h ?? 0,
        style: { ...exit.style, fill: "#999" }
      }
      state.exitNodes.push(exitNode)
    } else if (key.startsWith("h:")) {
      const exitNode: HeatcellSceneNode = {
        ...exit,
        type: "heatcell", x: prev.x, y: prev.y, w: prev.w ?? 0, h: prev.h ?? 0,
        fill: "#999"
      }
      state.exitNodes.push(exitNode)
    } else if (key.startsWith("c:")) {
      // Candlestick exit: hold prev geometry and fade to zero.
      const openY = prev.openY ?? prev.y
      const exitNode: CandlestickSceneNode = {
        ...exit,
        type: "candlestick",
        x: prev.x,
        openY,
        closeY: prev.closeY ?? openY,
        highY: prev.highY ?? openY,
        lowY: prev.lowY ?? openY,
        bodyWidth: prev.w ?? 6,
        upColor: "#999", downColor: "#999", wickColor: "#999",
        wickWidth: 1, isUp: true,
      }
      state.exitNodes.push(exitNode)
    }
    hasChanges = true
  }

  // Append exit nodes
  if (state.exitNodes.length > 0) {
    state.scene = [...state.scene, ...state.exitNodes]
  }

  if (intro) {
    // Every mark gets its own style object, since a staggered intro writes a
    // different opacity to each; then the starting frame is baked so the
    // first paint never shows the final state.
    for (const node of state.scene) {
      if (node._transitionKey && node.style) node.style = { ...node.style }
    }
    state.activeTransition = {
      startTime: startTime + intro.delay,
      duration,
      intro: true,
      ...((intro.stagger > 0 || typeof intro.schedule === "function") && { staged: true as const })
    }
    // With no duration there is no first frame to hold: land on the final
    // state. (Progress at the start time would be 0 / 0.)
    advanceTransition(
      duration > 0 ? state.activeTransition.startTime : Infinity, transition, state, prevPositionMap, prevPathMap
    )
  } else if (hasChanges) {
    // Farther-moving marks take longer. An intro's duration is settled by
    // the store, which knows the plot it crosses.
    if (transition.travelDuration) {
      duration = resolveTravelDuration(transition.travelDuration, sceneTravel(state.scene), duration)
    }
    state.activeTransition = {
      startTime,
      duration
    }
  }

  return state
}

// ── Advance Transition ─────────────────────────────────────────────────

/**
 * Advance the transition animation. Returns true if still animating.
 * Mutates scene nodes in place.
 */
export function advanceTransition(
  now: number,
  transition: TransitionConfig,
  state: TransitionState,
  prevPositionMap: Map<string, PrevPosition>,
  prevPathMap: Map<string, PrevPath>
): boolean {
  if (!state.activeTransition) return false

  const rawT = computeRawProgress(now, state.activeTransition)
  const easing = transition.easing
  const t = computeEasing(rawT, easing)
  // A staggered or scheduled intro gives each mark its own progress;
  // everything else shares one.
  const staged = state.activeTransition.staged

  for (const node of state.scene) {
    const key = node._transitionKey
    if (node.type === "line" || node.type === "area") {
      advancePathNode(
        node,
        staged ? timedProgress(rawT, key ? prevPathMap.get(key) : undefined, easing) : t
      )
      continue
    }
    const prev = key ? prevPositionMap.get(key) : undefined
    const tn = staged ? timedProgress(rawT, prev, easing) : t
    if (node._targetOpacity !== undefined) {
      const opacity = clamp(lerp(prev ? (prev.opacity ?? 1) : 0, node._targetOpacity, tn), 0, 1)
      if (node.type === "heatcell" || node.type === "candlestick") {
        node.style = { ...(node.style || {}), opacity }
      } else {
        node.style.opacity = opacity
      }
    }
    if (node._targetX === undefined || !prev) continue
    node.x = lerp(prev.x, node._targetX, tn)
    if (node.type === "candlestick") {
      if (prev.openY !== undefined && prev.closeY !== undefined) {
        // Match the physical ends of the body when the open and close exchange ends.
        const reverse = (prev.openY > prev.closeY) !== (node._targetOpenY! > node._targetCloseY!)
        node.openY = lerp(reverse ? prev.closeY : prev.openY, node._targetOpenY!, tn)
        node.closeY = lerp(reverse ? prev.openY : prev.closeY, node._targetCloseY!, tn)
      }
      if (prev.highY !== undefined) node.highY = lerp(prev.highY, node._targetHighY!, tn)
      if (prev.lowY !== undefined) node.lowY = lerp(prev.lowY, node._targetLowY!, tn)
      continue
    }
    node.y = lerp(prev.y, node._targetY!, tn)
    if (node.type === "point") {
      if (node._targetR !== undefined && prev.r !== undefined) node.r = Math.max(0, lerp(prev.r, node._targetR, tn))
    } else if (node.type === "glyph" || node.type === "symbol") {
      // `_targetR` carries the target size (see snapshotPositions).
      if (node._targetR !== undefined && prev.r !== undefined) node.size = Math.max(0, lerp(prev.r, node._targetR, tn))
    } else {
      if (prev.w !== undefined) node.w = Math.max(0, lerp(prev.w, node._targetW!, tn))
      if (prev.h !== undefined) node.h = Math.max(0, lerp(prev.h, node._targetH!, tn))
    }
  }

  if (rawT >= 1) {
    // Snap to targets and clear transition fields
    for (const node of state.scene) {
      if (node._targetOpacity !== undefined) {
        const finalOpacity = node._targetOpacity
        node.style = { ...(node.style || {}), opacity: finalOpacity === 0 ? 0 : finalOpacity }
        node._targetOpacity = undefined
      }
      if (node.type === "line" || node.type === "area") {
        snapPathNode(node)
        continue
      }
      if (node.type === "point") {
        if (node._targetX === undefined) continue
        node.x = node._targetX
        node.y = node._targetY!
        if (node._targetR !== undefined) node.r = node._targetR
        node._targetX = undefined
        node._targetY = undefined
        node._targetR = undefined
      } else if (node.type === "glyph" || node.type === "symbol") {
        if (node._targetX === undefined) continue
        node.x = node._targetX
        node.y = node._targetY!
        // `_targetR` carries the target size (see snapshotPositions).
        if (node._targetR !== undefined) node.size = node._targetR
        node._targetX = undefined
        node._targetY = undefined
        node._targetR = undefined
      } else if (node.type === "rect") {
        if (node._targetX === undefined) continue
        node.x = node._targetX
        node.y = node._targetY!
        node.w = node._targetW!
        node.h = node._targetH!
        node._targetX = undefined
        node._targetY = undefined
        node._targetW = undefined
        node._targetH = undefined
      } else if (node.type === "heatcell") {
        if (node._targetX === undefined) continue
        node.x = node._targetX
        node.y = node._targetY!
        node.w = node._targetW!
        node.h = node._targetH!
        node._targetX = undefined
        node._targetY = undefined
        node._targetW = undefined
        node._targetH = undefined
      } else if (node.type === "candlestick") {
        if (node._targetX === undefined) continue
        node.x = node._targetX
        if (node._targetOpenY !== undefined) node.openY = node._targetOpenY
        if (node._targetCloseY !== undefined) node.closeY = node._targetCloseY
        if (node._targetHighY !== undefined) node.highY = node._targetHighY
        if (node._targetLowY !== undefined) node.lowY = node._targetLowY
        node._targetX = undefined
        node._targetOpenY = undefined
        node._targetCloseY = undefined
        node._targetHighY = undefined
        node._targetLowY = undefined
      }
    }

    // Remove exit nodes from scene
    if (state.exitNodes.length > 0) {
      const exitSet = new Set(state.exitNodes)
      state.scene = state.scene.filter(n => !exitSet.has(n))
      state.exitNodes = []
    }
    state.activeTransition = null
    return false
  }

  return true
}

// ── Intro ──────────────────────────────────────────────────────────────

/** Where a mark sits in the stagger order, before normalizing. */
function introOrderValue(node: SceneNode, index: number, order: "x" | "y" | "index"): number {
  if (order === "index") return index
  const horizontal = order === "x"
  switch (node.type) {
    case "rect":
    case "heatcell":
      return horizontal ? node.x + node.w / 2 : node.y + node.h / 2
    case "candlestick":
      return horizontal ? node.x : (node.highY + node.lowY) / 2
    case "line":
      return node.path[0]?.[horizontal ? 0 : 1] ?? 0
    case "area":
      return node.topPath[0]?.[horizontal ? 0 : 1] ?? 0
    default:
      return horizontal ? node.x : node.y
  }
}

const copyPath = (path: [number, number][]): [number, number][] =>
  path.map((p) => [p[0], p[1]] as [number, number])

/**
 * Seed the "previous" state an intro animates from. An intro is an ordinary
 * transition whose starting state is invented: `kind` chooses that state per
 * mark type, and a kind a mark cannot perform falls back to the mark's own.
 *
 * `"reveal"` seeds nothing: every mark keeps its final state and the frame
 * wipes the plot in.
 *
 * A stagger or a schedule also gives each mark its start and span. Returns the
 * intro's duration when a schedule or a travel scale sets it.
 */
export function synthesizeIntro(
  ctx: TransitionContext,
  scene: SceneNode[],
  intro: ResolvedIntro,
  baseline: number,
  prevPositionMap: Map<string, PrevPosition>,
  prevPathMap: Map<string, PrevPath>,
  plot: IntroPlot = { width: 0, height: 0 }
): number | undefined {
  prevPositionMap.clear()
  prevPathMap.clear()
  const kind = intro.kind
  const order = intro.order ?? "x"
  const { duration, travelled } = introDuration(intro, order, plot)
  if (kind === "reveal") return travelled
  const fade = kind === "fade"
  const scale = kind === "scale"
  const scheduled = typeof intro.schedule === "function"
  const timed = intro.stagger > 0 || scheduled
  const keys: string[] = []
  const orderValues: number[] = []
  const marks: IntroMark[] = []

  for (let i = 0; i < scene.length; i++) {
    const node = scene[i]
    const key = getNodeIdentity(ctx, node, i)
    if (!key) continue
    if (timed) {
      keys.push(key)
      orderValues.push(introOrderValue(node, i, order))
      if (scheduled) {
        marks.push({
          type: node.type,
          u: 0,
          index: 0,
          x: introOrderValue(node, i, "x"),
          y: introOrderValue(node, i, "y"),
          group: (node as { group?: string }).group,
          datum: (node as { datum?: unknown }).datum
        })
      }
    }
    const opacity = node.style?.opacity ?? 1

    if (node.type === "point") {
      prevPositionMap.set(key, { x: node.x, y: node.y, r: fade ? node.r : 0, opacity: 0 })
    } else if (node.type === "symbol" || node.type === "glyph") {
      // Glyphs fade unless asked to scale; symbols scale like points.
      const grows = node.type === "symbol" ? !fade : scale
      prevPositionMap.set(key, { x: node.x, y: node.y, r: grows ? 0 : node.size, opacity: 0 })
    } else if (node.type === "rect") {
      if (fade) {
        prevPositionMap.set(key, { x: node.x, y: node.y, w: node.w, h: node.h, opacity: 0 })
      } else if (scale) {
        prevPositionMap.set(key, {
          x: node.x + node.w * 0.05, y: node.y + node.h * 0.05,
          w: node.w * 0.9, h: node.h * 0.9, opacity: 0
        })
      } else {
        // A log value axis has no pixel for zero: grow from the bar's own base.
        const base = Number.isFinite(baseline) ? baseline : node.y + node.h
        prevPositionMap.set(key, { x: node.x, y: base, w: node.w, h: 0, opacity })
      }
    } else if (node.type === "heatcell") {
      prevPositionMap.set(key, scale
        ? { x: node.x + node.w * 0.05, y: node.y + node.h * 0.05, w: node.w * 0.9, h: node.h * 0.9, opacity: 0 }
        : { x: node.x, y: node.y, w: node.w, h: node.h, opacity: 0 })
    } else if (node.type === "candlestick") {
      // Grows up from its low end; `fade` keeps the geometry.
      const base = (value: number) => (fade ? value : node.lowY)
      prevPositionMap.set(key, {
        x: node.x, y: base(node.openY), w: node.bodyWidth,
        openY: base(node.openY), closeY: base(node.closeY),
        highY: base(node.highY), lowY: node.lowY,
        opacity: fade ? 0 : opacity
      })
    } else if (node.type === "line") {
      // Draw from left: use the actual path, revealed by a clip fraction 0→1.
      if (!fade) node._introClipFraction = 0
      prevPathMap.set(key, {
        path: copyPath(node.path),
        pathIds: node.pathIds?.slice(),
        opacity: fade ? 0 : node.style.opacity
      })
    } else if (node.type === "area") {
      if (!fade) node._introClipFraction = 0
      prevPathMap.set(key, {
        topPath: copyPath(node.topPath),
        bottomPath: copyPath(node.bottomPath),
        pathIds: node.pathIds?.slice(),
        opacity: fade ? 0 : node.style.opacity
      })
    }
  }

  if (!timed) return travelled
  orderFractions(orderValues)
  const entries: IntroTimed[] = []
  for (let i = 0; i < keys.length; i++) {
    const entry = prevPositionMap.get(keys[i]) ?? prevPathMap.get(keys[i])
    if (!entry) continue
    entry.u = orderValues[i]
    if (scheduled) {
      marks[i].u = orderValues[i]
      entry.mark = marks[i]
    }
    entries.push(entry)
  }
  const planned = planIntroTimings(
    entries,
    { stagger: intro.stagger, schedule: scheduled ? intro.schedule : undefined, order, width: plot.width, height: plot.height },
    duration
  )
  return scheduled ? planned.duration : travelled
}

/**
 * The XY transition engine as one value, so `PipelineStore` can load it on
 * demand (`pipelineTransitionEngine.ts`) instead of retaining it in every
 * XY chart's bundle. Transitions only run when `transition`/`animate` is set.
 */
export const xyTransitionEngine = {
  snapSceneTargets,
  snapshotPositions,
  startTransition,
  advanceTransition,
  getNodeIdentity,
  synthesizeIntro
}
