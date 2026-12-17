/**
 * Transition animation for ordinal pipeline scene nodes.
 *
 * Handles identity-based enter/update/exit transitions:
 *   - getNodeKey: stable key per node, from its content rather than its index
 *   - snapshotPositions: captures the scene before a rebuild
 *   - startTransition: sets up interpolation from old to new positions
 *   - advanceTransition: per-frame tick with easing
 *
 * Intro synthesis lives in ordinalIntro.ts, in the same chunk.
 *
 * Loaded on demand (`ordinalTransitionEngine.ts`): only charts that set
 * `animate` or `transition` need it. Keep runtime imports to helpers the
 * ordinal store already uses and to lazy-only modules; a bundler hoists
 * anything else a lazy chunk takes from a shared module into the eager bundle
 * of every chart.
 */
import { clamp } from "../utils/clamp"
import { tickMotion } from "./tickTransition"
import { snapSceneTargets } from "./pipelineSceneTargets"
import type { OrdinalSceneNode, WedgeSceneNode } from "./ordinalTypes"
import type { TransitionConfig } from "./types"
import { computeEasing, computeRawProgress } from "./pipelineTransitionUtils"
import type { ResolvedIntro, TransitionOpacity } from "./pipelineTransitionUtils"
import type { IntroStart } from "./pipelineTransitionTypes"
import { timedProgress } from "./introPlan"
import { sceneTravel } from "./transitionTravel"
import { resolveTravelDuration } from "./travelDuration"
import { advanceFade, finishFades, synthesizeIntro as synthesizeIntroState } from "./ordinalIntro"
import type {
  OrdinalIntroGeometry,
  OrdinalIntroSeed,
  OrdinalPrevPosition,
  OrdinalTransitionContext,
  OrdinalTransitionState
} from "./ordinalTransitionTypes"

export type {
  OrdinalIntroGeometry,
  OrdinalIntroSeed,
  OrdinalPrevPosition,
  OrdinalTransitionContext,
  OrdinalTransitionState
}

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t

/** The opacity channels of a style, with the animated multiplier defaulted. */
function snapshotOpacity(style?: TransitionOpacity | null): TransitionOpacity {
  return {
    opacity: style?.opacity ?? 1,
    fillOpacity: style?.fillOpacity,
    strokeOpacity: style?.strokeOpacity
  }
}

// ── Identity ───────────────────────────────────────────────────────────

/** Build a stable identity key for a scene node based on its content, not array index */
export function getNodeKey(
  ctx: OrdinalTransitionContext,
  node: OrdinalSceneNode,
  keyCounts: Map<string, number>
): string | null {
  if (node.type === "point") {
    const cat = node.datum ? ctx.getO(node.datum) : ""
    const val = node.datum ? ctx.getR(node.datum) : 0
    const baseKey = `p:${cat}:${val}`
    const count = keyCounts.get(baseKey) || 0
    keyCounts.set(baseKey, count + 1)
    return `${baseKey}:${count}`
  } else if (node.type === "rect") {
    // Prefer the o-accessor (category) over a hard-coded `datum.category`
    // field. Cluster/grouped bars keep the raw row (e.g. `{ region, quarter }`)
    // and only bar/stack builders inject `category: col.name`. Without
    // getO(), every sub-bar in a group collapsed to `r:{group}:` and
    // legitimate rebuilds treated most bars as enter/exit animations.
    const cat = node.datum
      ? (node.datum.category != null && node.datum.category !== ""
        ? String(node.datum.category)
        : String(ctx.getO(node.datum) ?? ""))
      : ""
    const baseKey = `r:${node.group || ""}:${cat}`
    const count = keyCounts.get(baseKey) || 0
    keyCounts.set(baseKey, count + 1)
    return count === 0 ? baseKey : `${baseKey}:${count}`
  } else if (node.type === "wedge") {
    return `w:${node.category ?? ""}`
  }
  return null
}

// ── Snapshot ───────────────────────────────────────────────────────────

/** Snapshot current scene node positions before a rebuild. */
export function snapshotPositions(
  ctx: OrdinalTransitionContext,
  scene: OrdinalSceneNode[],
  prevPositionMap: Map<string, OrdinalPrevPosition>
): void {
  // A snapshot taken mid-intro drops the fade entries: settle those marks first.
  finishFades(scene, prevPositionMap)
  prevPositionMap.clear()
  const keyCounts = new Map<string, number>()
  for (let i = 0; i < scene.length; i++) {
    const node = scene[i]
    const key = getNodeKey(ctx, node, keyCounts)
    if (!key) continue
    if (node.type === "point") {
      prevPositionMap.set(key, {
        x: node.x,
        y: node.y,
        r: node.r,
        ...snapshotOpacity(node.style),
      })
    } else if (node.type === "rect") {
      prevPositionMap.set(key, {
        x: node.x,
        y: node.y,
        w: node.w,
        h: node.h,
        ...snapshotOpacity(node.style),
      })
    } else if (node.type === "wedge") {
      prevPositionMap.set(key, {
        x: node.cx, y: node.cy,
        startAngle: node.startAngle, endAngle: node.endAngle,
        innerRadius: node.innerRadius, outerRadius: node.outerRadius,
        ...snapshotOpacity(node.style)
      })
    }
  }
}

// ── Intro ──────────────────────────────────────────────────────────────

/** Seed the state the first scene animates in from, and time its marks. */
export function synthesizeIntro(
  ctx: OrdinalTransitionContext,
  scene: OrdinalSceneNode[],
  intro: ResolvedIntro,
  geometry: OrdinalIntroGeometry,
  prevPositionMap: Map<string, OrdinalPrevPosition>
): OrdinalIntroSeed {
  return synthesizeIntroState(ctx, scene, intro, geometry, prevPositionMap, getNodeKey)
}

// ── Start Transition ───────────────────────────────────────────────────

/**
 * After a scene rebuild, set up the transition from old to new positions.
 * Detects entering nodes (no previous match) and exiting nodes (previous, no
 * new match). Mutates `state` in place and returns it.
 *
 * With `intro`, the transition always starts and its first frame is baked, so
 * an opacity-only intro runs and the first paint never shows the final state.
 */
export function startTransition(
  ctx: OrdinalTransitionContext,
  transition: TransitionConfig,
  state: OrdinalTransitionState,
  prevPositionMap: Map<string, OrdinalPrevPosition>,
  startTime: number,
  intro?: IntroStart
): OrdinalTransitionState {
  let duration = intro?.duration ?? transition.duration ?? 300
  if (prevPositionMap.size === 0) {
    // A plot-wide reveal moves no mark; it still needs a running clock.
    if (intro) state.activeTransition = { startTime: startTime + intro.delay, duration, intro: true }
    return state
  }

  // Clear any previously-appended exit nodes from the scene
  if (state.exitNodes.length > 0) {
    const exitSet = new Set(state.exitNodes)
    state.scene = state.scene.filter(n => !exitSet.has(n))
    state.exitNodes = []
  }

  let hasChanges = false
  const matchedPrevKeys = new Set<string>()
  const keyCounts = new Map<string, number>()
  for (let i = 0; i < state.scene.length; i++) {
    const node = state.scene[i]
    const key = getNodeKey(ctx, node, keyCounts)
    if (!key) continue

    // Store stable key on node so advanceTransition can use it
    // even after exit nodes are appended to the scene
    node._transitionKey = key
    // An intro writes opacity in place, and a staggered one writes a different
    // value to each mark: give every mark its own style object first.
    if (intro) node.style = { ...node.style }

    const prev = prevPositionMap.get(key)

    if (node.type === "point") {
      if (prev) {
        matchedPrevKeys.add(key)
        // Animate the mark-wide multiplier, independently of fillOpacity.
        node._targetOpacity = node.style.opacity ?? 1
        if (prev.x !== node.x || prev.y !== node.y || (prev.r !== undefined && prev.r !== node.r)) {
          node._targetX = node.x
          node._targetY = node.y
          node._targetR = node.r
          node.x = prev.x
          node.y = prev.y
          if (prev.r !== undefined) node.r = prev.r
          hasChanges = true
        }
      } else {
        // Entering node — scale from r=0
        node._targetOpacity = node.style.opacity ?? 1
        node._targetR = node.r
        node.r = 0
        node.style = { ...node.style, opacity: 0 }
        hasChanges = true
      }
    } else if (node.type === "rect") {
      if (prev) {
        matchedPrevKeys.add(key)
        node._targetOpacity = node.style.opacity ?? 1
        if (prev.x !== node.x || prev.y !== node.y || prev.w !== node.w || prev.h !== node.h) {
          node._targetX = node.x
          node._targetY = node.y
          node._targetW = node.w
          node._targetH = node.h
          node.x = prev.x
          node.y = prev.y
          node.w = prev.w ?? node.w
          node.h = prev.h ?? node.h
          hasChanges = true
        }
      } else {
        // Entering node
        node._targetOpacity = node.style.opacity ?? 1
        node.style = { ...node.style, opacity: 0 }
        hasChanges = true
      }
    } else if (node.type === "wedge") {
      if (prev) {
        matchedPrevKeys.add(key)
        node._targetOpacity = node.style.opacity ?? 1
        if (prev.startAngle !== node.startAngle || prev.endAngle !== node.endAngle) {
          node._targetStartAngle = node.startAngle
          node._targetEndAngle = node.endAngle
          node.startAngle = prev.startAngle!
          node.endAngle = prev.endAngle!
          hasChanges = true
        }
      } else {
        // Entering wedge: collapse to zero arc at start angle, then sweep open
        node._targetOpacity = node.style.opacity ?? 1
        node._targetStartAngle = node.startAngle
        node._targetEndAngle = node.endAngle
        const collapsed = node.startAngle
        node.startAngle = collapsed
        node.endAngle = collapsed
        node.style = { ...node.style, opacity: 0 }
        // Store synthetic prev so advanceTransition has a "from"
        prevPositionMap.set(key, {
          x: node.cx, y: node.cy,
          startAngle: collapsed, endAngle: collapsed,
          innerRadius: node.innerRadius, outerRadius: node.outerRadius,
          opacity: 0
        })
        hasChanges = true
      }
    }
  }

  // Detect exit nodes
  state.exitNodes = []
  for (const [key, prev] of prevPositionMap) {
    // A fading mark's entry belongs to a live node, not to one that left.
    if (matchedPrevKeys.has(key) || prev.fade) continue
    const exit = {
      style: snapshotOpacity(prev), datum: null,
      _targetOpacity: 0, _transitionKey: key
    }
    if (key.startsWith("p:")) {
      state.exitNodes.push({
        ...exit,
        type: "point", x: prev.x, y: prev.y, r: prev.r ?? 3,
      })
    } else if (key.startsWith("r:")) {
      state.exitNodes.push({
        ...exit,
        type: "rect", x: prev.x, y: prev.y, w: prev.w ?? 0, h: prev.h ?? 0,
        style: { ...exit.style, fill: "#999" }
      })
    } else if (key.startsWith("w:")) {
      // Exiting wedge: collapse arc to midpoint and fade out
      const midAngle = ((prev.startAngle ?? 0) + (prev.endAngle ?? 0)) / 2
      const exitNode: WedgeSceneNode = {
        ...exit,
        type: "wedge",
        cx: prev.x, cy: prev.y,
        innerRadius: prev.innerRadius ?? 0,
        outerRadius: prev.outerRadius ?? 100,
        startAngle: prev.startAngle ?? 0,
        endAngle: prev.endAngle ?? 0,
        category: key.slice(2),
        _targetStartAngle: midAngle,
        _targetEndAngle: midAngle,
      }
      state.exitNodes.push(exitNode)
    }
    hasChanges = true
  }

  // Append exit nodes (at end to preserve existing indices)
  if (state.exitNodes.length > 0) {
    state.scene = [...state.scene, ...state.exitNodes]
  }

  if (intro) {
    state.activeTransition = {
      startTime: startTime + intro.delay,
      duration,
      intro: true,
      ...((intro.stagger > 0 || typeof intro.schedule === "function") && { staged: true as const })
    }
    // Bake the first frame. With no duration there is nothing to animate:
    // land on the final state rather than divide zero by zero.
    advanceTransition(
      ctx, duration > 0 ? state.activeTransition.startTime : Infinity, transition, state, prevPositionMap
    )
  } else if (hasChanges) {
    // Farther-moving marks take longer. An intro's duration is settled by
    // the store, which knows the plot it crosses.
    if (transition.travelDuration) {
      duration = resolveTravelDuration(transition.travelDuration, sceneTravel(state.scene), duration)
    }
    state.activeTransition = { startTime, duration }
  }
  return state
}

// ── Advance Transition ─────────────────────────────────────────────────

/** Advance the transition. Returns true while it is still animating. */
export function advanceTransition(
  ctx: OrdinalTransitionContext,
  now: number,
  transition: TransitionConfig | undefined,
  state: OrdinalTransitionState,
  prevPositionMap: Map<string, OrdinalPrevPosition>
): boolean {
  if (!state.activeTransition) return false

  const rawT = computeRawProgress(now, state.activeTransition)
  const easing = transition?.easing
  const shared = computeEasing(rawT, easing)
  state.activeTransition.progress = shared
  // A staggered or scheduled intro gives each mark its own progress;
  // everything else shares one.
  const staged = state.activeTransition.staged

  for (const node of state.scene) {
    // Use stable key stored during startTransition (immune to exit node shifts)
    const key = node._transitionKey
    if (!key) continue
    const prev = prevPositionMap.get(key)
    const t = staged ? timedProgress(rawT, prev, easing) : shared

    if (prev?.fade) {
      advanceFade(node, prev, t)
    } else if (node.type === "point") {
      // Interpolate opacity for enter/exit
      if (node._targetOpacity !== undefined) {
        node.style.opacity = clamp(lerp(prev ? (prev.opacity ?? 1) : 0, node._targetOpacity, t), 0, 1)
      }
      if (node._targetX !== undefined && prev) {
        node.x = lerp(prev.x, node._targetX, t)
        node.y = lerp(prev.y, node._targetY!, t)
      }
      if (node._targetR !== undefined && prev?.r !== undefined) {
        node.r = Math.max(0, lerp(prev.r, node._targetR, t))
      }
    } else if (node.type === "rect") {
      if (node._targetOpacity !== undefined) {
        node.style.opacity = clamp(lerp(prev ? (prev.opacity ?? 1) : 0, node._targetOpacity, t), 0, 1)
      }
      if (node._targetX === undefined || !prev) continue
      node.x = lerp(prev.x, node._targetX, t)
      node.y = lerp(prev.y, node._targetY!, t)
      if (prev.w !== undefined) {
        node.w = Math.max(0, lerp(prev.w, node._targetW!, t))
        node.h = Math.max(0, lerp(prev.h!, node._targetH!, t))
      }
    } else if (node.type === "wedge") {
      if (node._targetOpacity !== undefined) {
        node.style = { ...node.style, opacity: clamp(lerp(prev ? (prev.opacity ?? 1) : 0, node._targetOpacity, t), 0, 1) }
      }
      if (node._targetStartAngle !== undefined && node._targetEndAngle !== undefined) {
        if (prev && prev.startAngle !== undefined) {
          node.startAngle = lerp(prev.startAngle, node._targetStartAngle, t)
          node.endAngle = lerp(prev.endAngle!, node._targetEndAngle, t)
        }
      }
    }
  }

  if (rawT >= 1) {
    finishFades(state.scene, prevPositionMap)
    snapSceneTargets(state.scene)
    // Remove exit nodes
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

/**
 * The ordinal transition engine as one value, so `OrdinalPipelineStore` can
 * load it on demand instead of retaining it in every ordinal chart's bundle.
 */
export const ordinalTransitionEngine = {
  tickMotion,
  snapSceneTargets,
  snapshotPositions,
  startTransition,
  advanceTransition,
  getNodeKey,
  synthesizeIntro,
  finishFades
}
