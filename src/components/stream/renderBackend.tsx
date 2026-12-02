import * as React from "react"
import type {
  SceneRenderBackend,
  SceneRenderMode,
  Style
} from "./types"
import type { SceneRenderDatum } from "./sceneRenderBackendTypes"
import { withSceneMarkCursor } from "./sceneCursor"
import { dataStateMarkKind, expandDataState, loadingPatternStyle, type DataStateLooks } from "./dataStateStyle"
import {
  fillPatternEngineOrLoad,
  fillPatternSVGEngineOrLoad,
  fillPatternMotionClock,
  isFillableNodeType,
  wantsFillPattern,
  type FillPatternMotionClock,
  type FillPatternCurveResolver
} from "./fillPattern/runtime"

type SceneLike = {
  type?: string
  datum?: unknown
  style?: Style
}

const warnedFallbacks = new Set<string>()

/**
 * Does this node ask for a `fillPattern` this paint path handles? Connector
 * segments are excluded: their fill is one polygon assembled from a group of
 * nodes, which the connector renderer patterns itself.
 */
function isPatterned(node: SceneLike): boolean {
  return node.type !== "connector" && wantsFillPattern(node.style)
}

const hasDataState = (node: SceneLike): boolean => node.style?.dataState != null

/** A point's size field: `r` for points and circles, an area for symbols. */
type Sized = { r?: number; size?: number }

/**
 * The node as it is painted under its `dataState`: the state's look for this
 * mark type in place of the token, and a point's radius scaled by its look.
 */
function dataStateView<Node extends SceneLike>(node: Node, looks: DataStateLooks | undefined): Node {
  const style = node.style as Style
  const { style: expanded, radius } = expandDataState(style, dataStateMarkKind(node.type, style), looks)
  const view = { ...node, style: expanded }
  if (radius !== 1) {
    const sized = view as Sized
    if (typeof sized.r === "number") sized.r *= radius
    // A symbol's size is an area.
    else if (typeof sized.size === "number") sized.size *= radius * radius
  }
  return view
}

/**
 * Put each node's `dataState` look on the node for the length of a paint,
 * so every renderer below reads one resolved style. Returns the undo.
 */
function applyDataStates<Node extends SceneLike>(nodes: Node[], looks: DataStateLooks | undefined): () => void {
  const undo: Array<() => void> = []
  for (const node of nodes) {
    if (!hasDataState(node)) continue
    const host = node as SceneLike & Sized
    const { style, r, size } = host
    const view = dataStateView(node, looks) as SceneLike & Sized
    host.style = view.style
    if (view.r !== r) host.r = view.r
    if (view.size !== size) host.size = view.size
    undo.push(() => {
      host.style = style
      if (view.r !== r) host.r = r
      if (view.size !== size) host.size = size
    })
  }
  return () => { for (const restore of undo) restore() }
}

/** Paint one node through the built-in renderer with a substitute style. */
function paintWithStyle<Node extends SceneLike>(
  node: Node,
  style: Style,
  paintBuiltIn: (nodes: Node[]) => void
): void {
  const host = node as SceneLike
  const original = host.style
  host.style = style
  try {
    paintBuiltIn([node])
  } finally {
    host.style = original
  }
}

/** Stream decay fades a node through `_decayOpacity`; its cells fade with it. */
function decayOpacity(node: SceneLike): number | undefined {
  const value = (node as { _decayOpacity?: unknown })._decayOpacity
  return typeof value === "number" ? value : undefined
}

function isBackend<Node>(value: unknown): value is SceneRenderBackend<Node> {
  if (!value || typeof value !== "object") return false
  const candidate = value as Partial<SceneRenderBackend<Node>>
  return typeof candidate.id === "string" &&
    typeof candidate.cacheKey === "function" &&
    typeof candidate.drawCanvas === "function" &&
    typeof candidate.renderStaticSVG === "function"
}

/** Resolve a whole-scene or per-datum renderer. The legacy `sketchy` token
 * stays on the existing built-in rendering path. */
export function resolveSceneRenderBackend<Node extends SceneLike>(
  renderMode: SceneRenderMode<Node> | undefined,
  node: Node
): SceneRenderBackend<Node> | undefined {
  const candidate = typeof renderMode === "function"
    ? renderMode((node.datum ?? null) as SceneRenderDatum<Node>, node)
    : renderMode
  return isBackend<Node>(candidate) ? candidate : undefined
}

function warnFallback(backendId: string, nodeType: string): void {
  if (process.env.NODE_ENV === "production") return
  const warningKey = `${backendId}:${nodeType}`
  if (warnedFallbacks.has(warningKey)) return
  warnedFallbacks.add(warningKey)
  console.warn(
    `[Semiotic] Render backend "${backendId}" does not support scene node ` +
    `"${nodeType}"; using the built-in renderer.`
  )
}

/**
 * Paint nodes in scene order, delegating unsupported runs to the built-in
 * renderer. Returns `true` when a pattern with `motion` was drawn against
 * `now`, so the frame should paint again.
 */
export function paintSceneWithBackend<Node extends SceneLike>(args: {
  context: CanvasRenderingContext2D
  nodes: Node[]
  renderMode: SceneRenderMode<Node> | undefined
  pixelRatio: number
  paintBuiltIn: (nodes: Node[]) => void
  /** Shared with a built-in painter that assembles a mark from several nodes. */
  motionClock?: FillPatternMotionClock
  /** The pipeline's curve resolver, when its scene can hold curved areas. */
  resolveCurve?: FillPatternCurveResolver
  /** The frame's clock in ms. Unset (reduced motion, a still frame): moving patterns hold still. */
  now?: number
  /** The theme's `dataStates`, replacing default looks per state and mark type. */
  dataStateLooks?: DataStateLooks
}): boolean {
  const { nodes, renderMode } = args
  const hasBackend = Boolean(renderMode) && renderMode !== "sketchy"
  // A state is a look: resolve it first, so a state that asks for a texture
  // counts as patterned below.
  const restoreStates = nodes.some(hasDataState) ? applyDataStates(nodes, args.dataStateLooks) : null
  try {
    return paintResolvedScene(args, hasBackend)
  } finally {
    restoreStates?.()
  }
}

function paintResolvedScene<Node extends SceneLike>(
  args: Parameters<typeof paintSceneWithBackend<Node>>[0],
  hasBackend: boolean
): boolean {
  const { context, nodes, renderMode, pixelRatio, paintBuiltIn, resolveCurve } = args
  const hasPatterns = nodes.some(isPatterned)
  if (!hasBackend && !hasPatterns) {
    paintBuiltIn(nodes)
    return args.motionClock?.animated ?? false
  }
  // The engine loads on first use; the frame repaints when it is ready.
  const engine = hasPatterns ? fillPatternEngineOrLoad() : null
  const motion = args.motionClock ?? (engine ? fillPatternMotionClock(args.now) : undefined)

  let fallback: Node[] = []
  const flushFallback = () => {
    if (!fallback.length) return
    paintBuiltIn(fallback)
    fallback = []
  }
  for (const node of nodes) {
    if (isPatterned(node)) {
      const style = node.style as Style
      // The built-in renderer paints the outline, then the cells go on top —
      // before any later mark, so scene order holds.
      const paintMark = (markStyle: Style) => {
        flushFallback()
        paintWithStyle(node, markStyle, paintBuiltIn)
      }
      if (engine) {
        // A mark with no interior, or too small to hold a cell, is declined
        // and takes the ordinary path below.
        const patterned = engine.paint({
          context,
          style,
          node,
          owner: node,
          datum: node.datum,
          alpha: decayOpacity(node),
          resolveCurve,
          motion,
          paintMark
        })
        if (patterned) continue
      } else if (isFillableNodeType(node.type)) {
        // Still loading: an outline now, cells on the repaint. Never a solid
        // stand-in, which would read as measured data. A state's look already
        // carries its own stand-in (a faint or empty interior).
        paintMark(loadingPatternStyle(style))
        continue
      }
    }

    const backend = hasBackend ? resolveSceneRenderBackend(renderMode, node) : undefined
    if (!backend) {
      fallback.push(node)
      continue
    }

    // A backend mark must not leapfrog an earlier built-in mark. Flush each
    // contiguous fallback run before painting the next backend-supported node.
    flushFallback()
    context.save()
    let handled: boolean
    try {
      handled = backend.drawCanvas({
        context,
        node,
        style: node.style ?? {},
        pixelRatio
      })
    } finally {
      context.restore()
    }
    if (!handled) {
      warnFallback(backend.id, node.type ?? "unknown")
      paintBuiltIn([node])
    }
  }
  flushFallback()
  return motion?.animated ?? false
}

/** How static SVG resolves a scene: curves for patterned areas, a theme's state looks. */
export interface SceneElementOptions {
  /** The pipeline's curve resolver, when its scene can hold curved areas. */
  resolveCurve?: FillPatternCurveResolver
  /** The theme's `dataStates`, replacing default looks per state and mark type. */
  dataStateLooks?: DataStateLooks
}

function renderSceneElementWithBackend<Node extends SceneLike>(
  node: Node,
  index: number,
  renderMode: SceneRenderMode<Node> | undefined,
  fallback: (node: Node, index: number) => React.ReactNode,
  options: SceneElementOptions,
  entry?: RenderedSceneEntry<Node>
): React.ReactNode {
  const { resolveCurve, dataStateLooks } = options
  // Layouts are cached against the scene's own node, not the per-render view.
  const owner = node
  if (hasDataState(node)) node = dataStateView(node, dataStateLooks)
  if (isPatterned(node)) {
    const style = node.style as Style
    const renderMark = (markStyle: Style) => fallback({ ...node, style: markStyle }, index)
    const engine = fillPatternSVGEngineOrLoad()
    if (engine) {
      // A mark with no interior, or too small to hold a cell, is declined
      // and takes the ordinary path below.
      const patterned = engine.render({
        style,
        node,
        key: `fill-pattern-${index}`,
        owner,
        datum: node.datum,
        alpha: decayOpacity(node),
        resolveCurve,
        renderMark
      })
      if (patterned !== undefined) return patterned
    } else if (isFillableNodeType(node.type)) {
      // Still loading (a client component rendered on the server without a
      // preload): an outline, never a solid stand-in.
      return renderMark(loadingPatternStyle(style))
    }
  }

  const backend = resolveSceneRenderBackend(renderMode, node)
  let element = backend?.renderStaticSVG({
    node,
    style: node.style ?? {},
    key: `${backend.id}-${index}`
  })
  const renderedByBackend = element != null
  if (entry) entry.renderedByBackend = renderedByBackend
  if (renderedByBackend) {
    element = withSceneMarkCursor(
      element,
      node,
      `${backend!.id}-${index}-cursor`
    )
  } else {
    if (backend) warnFallback(backend.id, node.type ?? "unknown")
    element = fallback(node, index)
  }
  return element
}

/** Try a backend for SSR/static SVG, then invoke the existing converter. */
export function renderSceneWithBackend<Node extends SceneLike>(args: {
  node: Node
  index: number
  renderMode: SceneRenderMode<Node> | undefined
  /** Receives the node to serialize: the original, or its patterned backdrop. */
  fallback: (node: Node) => React.ReactNode
} & SceneElementOptions): React.ReactNode {
  return renderSceneElementWithBackend(args.node, args.index, args.renderMode, args.fallback, args)
}

/** Paint live marks without allocating per-mark fallback closures or evidence entries. */
export function renderSceneElements<Node extends SceneLike>(
  nodes: Node[], renderMode: SceneRenderMode<NoInfer<Node>> | undefined,
  fallback: (node: Node, index: number) => React.ReactNode,
  options: SceneElementOptions = {}
) {
  return nodes.map((node, index) => renderSceneElementWithBackend(node, index, renderMode, fallback, options))
}

export interface RenderedSceneEntry<Node> {
  node: Node
  element: React.ReactNode
  index: number
  renderedByBackend: boolean
}

/**
 * Render a scene once and retain only nodes that produced static output.
 * Static evidence and SVG markup consume the same entries, preventing an
 * unpaintable node from being reported as a successful rendered mark.
 */
export function renderSceneListWithBackend<Node extends SceneLike>(args: {
  nodes: Node[]
  renderMode: SceneRenderMode<Node> | undefined
  fallback: (node: Node, index: number) => React.ReactNode
} & SceneElementOptions): RenderedSceneEntry<Node>[] {
  const entries: RenderedSceneEntry<Node>[] = []
  args.nodes.forEach((node, index) => {
    const entry: RenderedSceneEntry<Node> = {
      node,
      index,
      element: null,
      renderedByBackend: false
    }
    // Evidence needs an entry; live SVG callers need only the element. Keep
    // that metadata allocation out of the per-mark live rendering path.
    entry.element = renderSceneElementWithBackend(
      node,
      index,
      args.renderMode,
      args.fallback,
      args,
      entry
    )
    if (entry.element != null && entry.element !== false) {
      entries.push(entry)
    }
  })
  return entries
}
