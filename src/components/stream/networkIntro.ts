/**
 * Intro choreography for network charts.
 *
 * A network intro takes one of two routes. Layout intros invent a "previous"
 * layout (`_prev*` on nodes and edges) and let the store's ordinary relayout
 * transition carry the chart from there to its settled positions. Scene
 * intros leave the layout alone and restyle each rebuilt scene: opacity, and
 * for `scale` the size of every cell.
 *
 * Loaded on demand (`networkIntroEngine.ts`): only charts that set `animate`
 * need it. Keep runtime imports to `introPlan`, which is lazy-only as well; a
 * bundler hoists anything a lazy chunk takes from a shared module into the
 * eager bundle of every chart.
 */
import { clamp } from "../utils/clamp"
import type {
  NetworkPipelineConfig,
  NetworkRectNode,
  NetworkSceneEdge,
  NetworkSceneNode,
  RealtimeEdge,
  RealtimeNode
} from "./networkTypes"
import type { EasingMode, IntroOrder, ResolvedIntro } from "./pipelineTransitionUtils"
import { introProgress, orderFractions } from "./introPlan"

/** A fade or scale intro in flight, applied to each rebuilt scene until it ends. */
export interface NetworkSceneIntro {
  motion: "fade" | "scale"
  stagger: number
  order: IntroOrder
  /** Raw progress, 0 to 1. The store advances it every frame. */
  progress: number
  /** Set by the store when no relayout is under way: the intro moves nothing. */
  still?: boolean
}

// Layouts whose positions do not depend on a simulation or a clock, so a
// synthesized starting layout does not fight them.
const SETTLED_LAYOUTS = /* @__PURE__ */ new Set(["sankey", "tree", "cluster", "treemap", "circlepack", "partition"])
const CELL_LAYOUTS = /* @__PURE__ */ new Set(["treemap", "circlepack", "partition"])

type IntroMotion = "center" | "thickness" | NetworkSceneIntro["motion"]

/** What a chart does for the requested kind; a kind it cannot perform is its own `auto`. */
function introMotion(kind: ResolvedIntro["kind"], chartType: string): IntroMotion {
  if (kind === "fade" || !SETTLED_LAYOUTS.has(chartType)) return "fade"
  if (kind === "grow" && chartType === "sankey") return "thickness"
  if (kind === "scale" && CELL_LAYOUTS.has(chartType)) return "scale"
  return "center"
}

const middle = (node: RealtimeNode | string, fallback: number): number =>
  typeof node === "string" ? fallback : (node.y0 + node.y1) / 2

/**
 * Arm an intro on a settled layout.
 *
 * For a layout intro this seeds `_prev*` and returns `null`: the store then
 * starts its relayout transition from those positions. For a scene intro it
 * touches nothing and returns the intro to apply to each scene.
 */
export function armNetworkIntro(
  nodes: Iterable<RealtimeNode>,
  edges: Iterable<RealtimeEdge>,
  intro: ResolvedIntro,
  config: Pick<NetworkPipelineConfig, "chartType" | "orientation">,
  size: [number, number]
): NetworkSceneIntro | null {
  const motion = introMotion(intro.kind, config.chartType)
  if (motion === "fade" || motion === "scale") {
    return { motion, stagger: intro.stagger, order: intro.order ?? "index", progress: 0 }
  }

  // `nodes` and `edges` may be one-shot iterators: walk each exactly once.
  const thickness = motion === "thickness"
  // A vertical sankey lays out with its axes swapped.
  const transposed = config.chartType === "sankey" && config.orientation === "vertical"
  const cx = size[transposed ? 1 : 0] / 2
  const cy = size[transposed ? 0 : 1] / 2
  for (const node of nodes) {
    // Thickness: a Sankey node opens where it sits, from its own midline.
    // Otherwise every node starts as a point at the center of the plot.
    const mid = (node.y0 + node.y1) / 2
    node._prevX0 = thickness ? node.x0 : cx
    node._prevX1 = thickness ? node.x1 : cx
    node._prevY0 = thickness ? mid : cy
    node._prevY1 = thickness ? mid : cy
  }
  for (const edge of edges) {
    // A band starts with no width, on the midlines of the nodes it joins (or
    // at the center), so it stays inside them as they open.
    edge._prevY0 = thickness ? middle(edge.source, edge.y0) : cy
    edge._prevY1 = thickness ? middle(edge.target, edge.y1) : cy
    edge._prevSankeyWidth = 0
    edge._introFromZero = true
    // A looping band keeps its route and only widens. A replay arrives with
    // the previous route already cleared.
    if (edge._targetCircularPathData && !edge._prevCircularPathData) {
      edge._prevCircularPathData = { ...edge._targetCircularPathData }
    }
  }
  return null
}

/** Where a node sits along the stagger axis, before normalizing. */
function orderValue(node: NetworkSceneNode, index: number, order: IntroOrder): number {
  if (order === "index") return index
  const x = order === "x"
  if (node.type === "rect") return x ? node.x + node.w / 2 : node.y + node.h / 2
  return x ? node.cx : node.cy
}

type AnchoredRect = NetworkRectNode & {
  _targetX?: number
  _targetY?: number
  _targetW?: number
  _targetH?: number
}

/**
 * Restyle a freshly built scene for a fade or scale intro. Every mark gets
 * its own style object, since layouts may share one between marks.
 *
 * Nodes follow the stagger order. Edges are not staggered: they take the
 * whole intro, so they arrive with the last node.
 */
export function applyNetworkSceneIntro(
  scene: { sceneNodes: NetworkSceneNode[]; sceneEdges: NetworkSceneEdge[] },
  intro: NetworkSceneIntro,
  easing?: EasingMode
): void {
  const { sceneNodes, sceneEdges } = scene
  const { progress, stagger, motion } = intro
  const shared = introProgress(progress, 0, 0, easing)
  for (const edge of sceneEdges) {
    edge.style = { ...edge.style, opacity: clamp((edge.style.opacity ?? 1) * shared, 0, 1) }
  }

  const order = stagger > 0
    ? orderFractions(sceneNodes.map((node, i) => orderValue(node, i, intro.order)))
    : null
  for (let i = 0; i < sceneNodes.length; i++) {
    const node = sceneNodes[i]
    const t = order ? introProgress(progress, order[i], stagger, easing) : shared
    node.style = { ...node.style, opacity: clamp((node.style.opacity ?? 1) * t, 0, 1) }
    if (motion !== "scale") continue
    // Each cell grows from nine tenths of its size about its own center.
    const shrink = Math.min(1, (1 - t) * 0.1)
    if (node.type === "rect") {
      // Record where the cell is going, so a fill pattern stays anchored to
      // the settled cell instead of sliding as the cell grows.
      const rect: AnchoredRect = node
      rect._targetX = node.x
      rect._targetY = node.y
      rect._targetW = node.w
      rect._targetH = node.h
      node.x += (node.w * shrink) / 2
      node.y += (node.h * shrink) / 2
      node.w *= 1 - shrink
      node.h *= 1 - shrink
    } else if (node.type === "circle") {
      node.r *= 1 - shrink
    }
  }
}

/**
 * The network intro engine as one value, so `NetworkPipelineStore` can load
 * it on demand instead of retaining it in every network chart's bundle.
 */
export const networkIntroEngine = {
  arm: armNetworkIntro,
  applyScene: applyNetworkSceneIntro
}
