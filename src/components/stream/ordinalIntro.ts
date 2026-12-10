/**
 * Intro synthesis for ordinal scenes: the invented "previous" state the first
 * scene animates in from, and the fade that marks with no identity perform.
 *
 * Part of the on-demand ordinal transition chunk (`ordinalTransitions.ts`).
 * Keep runtime imports to `introPlan`, which is lazy-only as well.
 */
import { clamp } from "../utils/clamp"
import type { OrdinalSceneNode } from "./ordinalTypes"
import type { Style } from "./types"
import type { IntroMark, IntroOrder, ResolvedIntro } from "./pipelineTransitionUtils"
import { introDuration, orderFractions, planIntroTimings, type IntroTimed } from "./introPlan"
import type {
  OrdinalIntroGeometry,
  OrdinalIntroSeed,
  OrdinalPrevPosition,
  OrdinalTransitionContext
} from "./ordinalTransitionTypes"

type PrevMap = Map<string, OrdinalPrevPosition>
type KeyFn = (
  ctx: OrdinalTransitionContext,
  node: OrdinalSceneNode,
  keyCounts: Map<string, number>
) => string | null

/** Where a mark sits along the stagger axis, before normalizing. */
function orderValue(node: OrdinalSceneNode, index: number, order: IntroOrder): number {
  if (order === "index") return index
  const x = order === "x"
  switch (node.type) {
    case "rect":
      return x ? node.x + node.w / 2 : node.y + node.h / 2
    case "violin":
      if (node.bounds) {
        return x ? node.bounds.x + node.bounds.width / 2 : node.bounds.y + node.bounds.height / 2
      }
      return x ? node.translateX : node.translateY
    case "connector":
      return x ? (node.x1 + node.x2) / 2 : (node.y1 + node.y2) / 2
    case "trapezoid": {
      let sum = 0
      for (const point of node.points) sum += point[x ? 0 : 1]
      return sum / node.points.length
    }
    case "wedge":
      return index
    default:
      return x ? node.x : node.y
  }
}

/**
 * Seed the state an intro animates from. An intro is an ordinary transition
 * whose starting state is invented: `kind` chooses that state per mark type,
 * and a kind a mark cannot perform falls back to the mark's own.
 *
 * Marks the transition engine cannot identify (boxplot, violin, connector,
 * trapezoid, glyph, symbol) get an intro-only entry and fade in.
 *
 * A plot-wide reveal seeds nothing: every mark keeps its final state, and the
 * frame wipes the plot in.
 *
 * A stagger or a schedule also gives each mark its start and span, and a
 * schedule or a travel scale sets the intro's duration.
 */
export function synthesizeIntro(
  ctx: OrdinalTransitionContext,
  scene: OrdinalSceneNode[],
  intro: ResolvedIntro,
  geometry: OrdinalIntroGeometry,
  prevPositionMap: PrevMap,
  getNodeKey: KeyFn
): OrdinalIntroSeed {
  prevPositionMap.clear()
  // A pie has no left edge to wipe from: its wedges sweep open instead.
  const kind = intro.kind === "reveal" && scene.some((node) => node.type === "wedge")
    ? "auto"
    : intro.kind
  const vertical = geometry.projection !== "horizontal"
  const order: IntroOrder = intro.order
    ?? (geometry.projection === "radial" ? "index" : vertical ? "x" : "y")
  const height = geometry.height ?? 0
  const { duration, travelled } = introDuration(
    intro, order, { width: geometry.width, height, transition: geometry.transition }
  )
  if (kind === "reveal") return { reveal: true, duration: travelled }

  const fade = kind === "fade"
  const scale = kind === "scale"
  const scheduled = typeof intro.schedule === "function"
  const staggered = intro.stagger > 0 || scheduled
  const keyCounts = new Map<string, number>()
  const keys: string[] = []
  const orderValues: number[] = []
  const marks: IntroMark[] = []
  const wedgeKeys: string[] = []
  const wedgeMarks: IntroMark[] = []
  let wedgeStartOffset: number | undefined
  const describe = (node: OrdinalSceneNode, index: number): IntroMark => ({
    type: node.type,
    u: 0,
    index: 0,
    x: orderValue(node, index, "x"),
    y: orderValue(node, index, "y"),
    group: (node as { group?: string }).group,
    datum: (node as { datum?: unknown }).datum
  })

  for (let i = 0; i < scene.length; i++) {
    const node = scene[i]
    let key = getNodeKey(ctx, node, keyCounts)
    const opacity = node.style?.opacity ?? 1

    if (!key) {
      // No identity: an intro-only entry, addressed by scene position.
      key = `i:${i}`
      node._transitionKey = key
      prevPositionMap.set(key, {
        x: 0,
        y: 0,
        fade: node.style,
        // A symbol scales up like a point unless asked only to fade.
        ...(node.type === "symbol" && !fade && { size: node.size })
      })
    } else if (node.type === "rect") {
      if (fade) {
        prevPositionMap.set(key, { x: node.x, y: node.y, w: node.w, h: node.h, opacity: 0 })
      } else if (scale) {
        prevPositionMap.set(key, {
          x: node.x + node.w * 0.05, y: node.y + node.h * 0.05,
          w: node.w * 0.9, h: node.h * 0.9, opacity: 0
        })
      } else if (geometry.chartType === "funnel") {
        // Funnel bars are mirrored around the plot's center axis.
        prevPositionMap.set(key, { x: geometry.width / 2, y: node.y, w: 0, h: node.h, opacity })
      } else if (geometry.chartType === "timeline" || !Number.isFinite(geometry.baseline)) {
        // A range bar has no shared baseline: it grows from its own start.
        prevPositionMap.set(key, vertical
          ? { x: node.x, y: node.y + node.h, w: node.w, h: 0, opacity }
          : { x: node.x, y: node.y, w: 0, h: node.h, opacity })
      } else {
        prevPositionMap.set(key, vertical
          ? { x: node.x, y: geometry.baseline, w: node.w, h: 0, opacity }
          : { x: geometry.baseline, y: node.y, w: 0, h: node.h, opacity })
      }
    } else if (node.type === "point") {
      prevPositionMap.set(key, { x: node.x, y: node.y, r: fade ? node.r : 0, opacity: 0 })
    } else if (node.type === "wedge") {
      // Every arc starts collapsed at the first wedge's start angle and the
      // pie unfolds; a fade keeps the arcs where they are.
      if (wedgeStartOffset === undefined) wedgeStartOffset = node.startAngle
      prevPositionMap.set(key, {
        x: node.cx, y: node.cy,
        startAngle: fade ? node.startAngle : wedgeStartOffset,
        endAngle: fade ? node.endAngle : wedgeStartOffset,
        innerRadius: node.innerRadius, outerRadius: node.outerRadius,
        opacity: 0
      })
      if (staggered) {
        wedgeKeys.push(key)
        // A wedge has no place on an axis: it reports the pie's center.
        if (scheduled) wedgeMarks.push({ ...describe(node, i), x: node.cx, y: node.cy })
      }
      continue
    }

    if (staggered) {
      keys.push(key)
      orderValues.push(orderValue(node, i, order))
      if (scheduled) marks.push(describe(node, i))
    }
  }

  if (!staggered) return { reveal: false, duration: travelled }
  orderFractions(orderValues)
  const entries: IntroTimed[] = []
  const place = (key: string, u: number, mark: IntroMark | undefined) => {
    const entry = prevPositionMap.get(key)
    if (!entry) return
    entry.u = u
    if (mark) {
      mark.u = u
      entry.mark = mark
    }
    entries.push(entry)
  }
  for (let i = 0; i < keys.length; i++) place(keys[i], orderValues[i], marks[i])
  // Wedges fan open one after another in draw order, whatever the axis.
  const lastWedge = wedgeKeys.length - 1
  for (let i = 0; i <= lastWedge; i++) place(wedgeKeys[i], lastWedge > 0 ? i / lastWedge : 0, wedgeMarks[i])
  const planned = planIntroTimings(
    entries,
    { stagger: intro.stagger, schedule: scheduled ? intro.schedule : undefined, order, width: geometry.width, height },
    duration
  )
  return { reveal: false, duration: scheduled ? planned.duration : travelled }
}

/** The style a fading mark paints with at progress `t`. */
function fadedStyle(node: OrdinalSceneNode, base: Style, t: number): Style {
  // A connector's stroke defaults to half strength and its fill to full, so
  // one multiplier cannot stand in for both: carry the stroke's half
  // separately and let `opacity` run 0 to 1.
  if (node.type === "connector" && base.opacity === undefined) {
    return { ...base, opacity: t, strokeOpacity: 0.5 * (base.strokeOpacity ?? 1) }
  }
  return { ...base, opacity: (base.opacity ?? 1) * t }
}

/** Advance one fading mark. */
export function advanceFade(node: OrdinalSceneNode, prev: OrdinalPrevPosition, t: number): void {
  // A restyle or pulse replaced the style since the last frame: fade from that.
  if (prev.written && node.style !== prev.written) prev.fade = node.style
  prev.written = node.style = fadedStyle(node, prev.fade!, clamp(t, 0, 1))
  if (prev.size !== undefined && node.type === "symbol") node.size = Math.max(0, prev.size * t)
}

/**
 * Put every fading mark back to the style and size it was built with. Runs
 * when the intro ends and when it is cancelled, before the entries are dropped.
 */
export function finishFades(scene: OrdinalSceneNode[], prevPositionMap: PrevMap): void {
  for (const node of scene) {
    const prev = node._transitionKey ? prevPositionMap.get(node._transitionKey) : undefined
    if (!prev?.fade) continue
    // Keep a style something else installed after the fade's last write.
    if (!prev.written || node.style === prev.written) node.style = prev.fade
    if (prev.size !== undefined && node.type === "symbol") node.size = prev.size
    node._transitionKey = undefined
    prev.fade = undefined
  }
}
