import type { ProjectedAnnotationFrame } from "./annotation-layer.js"
import type { MotionEncoding, MotionItem, MotionOptions, MotionRequest } from "./motion-annotations.js"
import type { AnnotationRect } from "./annotation-obstacles.js"
import {
  resolveAnnotations,
  type AnnotationPoint,
  type ChartAnnotation
} from "./annotation-spec.js"
export { annotateMark, mountAnnotationLayer } from "./annotation-entry.js"

type FrameNote = Exclude<
  ChartAnnotation,
  {
    type:
      | "trend"
      | "forecast"
      | "anomaly-band"
      | "envelope"
      | "category-highlight"
      | "difference"
  }
>
interface SubjectId {
  pointId?: string | number
  nodeId?: string
  edgeId?: string
  part?: "in" | "out"
  bodyId?: string
}
type Enclosure = Extract<FrameNote, { type: "enclose" | "rect-enclose" }>
export type FrameAnnotation = (
  | Exclude<FrameNote, Enclosure>
  | (Omit<Enclosure, "coordinates"> & {
      coordinates: readonly (Enclosure["coordinates"][number] & SubjectId)[]
    })
) &
  SubjectId
export interface FrameAnnotationOptions {
  sticky?: Map<string, AnnotationPoint>
}
type Point = AnnotationPoint & { id: string | number }
type Size = { width: number; height: number }
export type PhysicsFrameAnnotation =
  | FrameAnnotation
  | {
      type?: undefined
      id: string
      bodyId?: string
      x?: number
      y?: number
      label: string
      description?: string
      allowedDataOverlap?: number
      dx?: number
      dy?: number
    }
interface Body {
  id: string
  radius: number
}
export interface PhysicsAnnotationBoard extends Size {
  bodies: readonly Body[]
}
interface NetworkNode extends AnnotationPoint {
  id: string
  shape: "rect" | "arc" | "circle"
  width?: number
  height?: number
  left?: number
  top?: number
  r?: number
  path?: string
  strokeWidth?: number
}
interface NetworkEdge {
  id: string
  shape: "line" | "ribbon" | "cell"
  path: string
  transform?: string
  width?: number
  part?: "in" | "out"
  records?: readonly { id: string }[]
}
interface NetworkScene extends Size {
  nodes: readonly NetworkNode[]
  edges: readonly NetworkEdge[]
}
type Snapshot = Record<string, unknown> | null
const ns = "http://www.w3.org/2000/svg"

function size(plot: SVGSVGElement): Size {
  const { width, height } = plot.viewBox.baseVal
  return { width, height }
}

function resolveFrame(
  board: Size,
  nodes: Point[],
  targets: Point[],
  specs: readonly FrameAnnotation[],
  obstacles: AnnotationRect[],
  options: FrameAnnotationOptions,
  find: (a: SubjectId) => string | number | undefined
): ProjectedAnnotationFrame {
  const notes: ChartAnnotation[] = specs.map((a) => {
    const pointId = find(a)
    if (a.type === "enclose" || a.type === "rect-enclose") {
      return {
        ...a,
        pointId,
        coordinates: a.coordinates.map((c) => ({ ...c, pointId: find(c) }))
      }
    }
    return { ...a, pointId }
  })
  const { width, height } = board
  const annotations = resolveAnnotations(
    {
      chart: "scatter",
      plot: board,
      points: targets,
      rows: nodes,
      xDomain: [0, width],
      yDomain: [height, 0],
      categories: [],
      bars: []
    },
    notes,
    options.sticky
  )
  return { width, height, annotations, obstacles }
}

function circleBounds(x: number, y: number, r: number): AnnotationRect {
  return { x: x - r, y: y - r, width: r * 2, height: r * 2 }
}

interface Measurement {
  path: SVGPathElement
  anchor?: Point
  edge?: NetworkEdge
  stroke: number
}

function pathFor(group: SVGGElement, d: string, transform?: string) {
  const path = group.ownerDocument.createElementNS(ns, "path")
  path.setAttribute("d", d)
  if (transform) path.setAttribute("transform", transform)
  group.append(path)
  return path
}

function measured(m: Measurement) {
  const { path, stroke } = m
  const b = path.getBBox()
  const transform = path.transform.baseVal.consolidate()?.matrix
  const point = (x: number, y: number) =>
    transform
      ? {
          x: transform.a * x + transform.c * y + transform.e,
          y: transform.b * x + transform.d * y + transform.f
        }
      : { x, y }
  const corners = [
    point(b.x, b.y),
    point(b.x + b.width, b.y),
    point(b.x, b.y + b.height),
    point(b.x + b.width, b.y + b.height)
  ]
  const x = Math.min(...corners.map((p) => p.x)) - stroke / 2
  const y = Math.min(...corners.map((p) => p.y)) - stroke / 2
  const bounds = {
    x,
    y,
    width: Math.max(...corners.map((p) => p.x)) - x + stroke / 2,
    height: Math.max(...corners.map((p) => p.y)) - y + stroke / 2
  }
  const length = path.getTotalLength()
  const along = (distance: number) => {
    const p = path.getPointAtLength(distance)
    return point(p.x, p.y)
  }
  const center = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2)
  const anchor =
    m.anchor ??
    (m.edge?.shape !== "line" && path.isPointInFill(center)
      ? point(center.x, center.y)
      : along(length / 2))
  if (!stroke || !m.edge || !length) return { anchor, obstacles: [bounds] }

  // Arc length bounds displacement from a subarc midpoint. Splitting long strokes keeps
  // the unpainted inside of an arch available. See scripts/check-frame-annotations.mjs.
  const scale = transform
    ? Math.hypot(transform.a, transform.b, transform.c, transform.d)
    : 1
  const parts = Math.max(1, Math.min(32, Math.ceil((length * scale) / 24)))
  const radius = (length * scale) / (2 * parts) + stroke / 2
  const obstacles: AnnotationRect[] = []
  for (let i = 0; i < parts; i++) {
    const mid = along(((i + 0.5) * length) / parts)
    const left = Math.max(x, mid.x - radius),
      top = Math.max(y, mid.y - radius)
    const right = Math.min(x + bounds.width, mid.x + radius),
      bottom = Math.min(y + bounds.height, mid.y + radius)
    if (right > left && bottom > top)
      obstacles.push({
        x: left,
        y: top,
        width: right - left,
        height: bottom - top
      })
  }
  return { anchor, obstacles }
}

function selectedScene(snapshot: Snapshot): NetworkScene | undefined {
  if (!snapshot) return
  const ranked = snapshot as {
    ranking?: { selected: number }
    candidates?: { scene?: NetworkScene }[]
    scene?: NetworkScene
  }
  const scene =
    ranked.ranking && ranked.candidates
      ? ranked.candidates[ranked.ranking.selected]?.scene
      : ranked.scene
  if (!scene)
    throw new Error(
      "Network annotations need a rendered network scene; select includeScene for optimal profiles"
    )
  return scene
}

export function networkAnnotationFrame(
  plot: SVGSVGElement,
  snapshot: Snapshot,
  specs: readonly FrameAnnotation[],
  options: FrameAnnotationOptions = {}
): ProjectedAnnotationFrame & { routeObstacles: AnnotationRect[] } {
  const scene = selectedScene(snapshot)
  const routeObstacles: AnnotationRect[] = []
  if (!scene) return { ...size(plot), annotations: [], obstacles: [], routeObstacles }
  const nodes: Point[] = [],
    targets: Point[] = [],
    obstacles: AnnotationRect[] = []
  const refs = new Map<string, number>()
  const ref = (id: string, part = "") => JSON.stringify([id, part])
  const measurements: Measurement[] = []
  const group = plot.ownerDocument.createElementNS(ns, "g")
  group.setAttribute("visibility", "hidden")
  group.setAttribute("aria-hidden", "true")
  for (const n of scene.nodes) {
    const p = { id: n.id, x: n.x, y: n.y }
    nodes.push(p)
    targets.push(p)
    if (n.shape === "rect") {
      const width = n.width!,
        height = n.height!
      obstacles.push({
        x: n.left ?? n.x - width / 2,
        y: n.top ?? n.y - height / 2,
        width,
        height
      })
    } else if (n.shape === "circle") {
      obstacles.push(circleBounds(n.x, n.y, n.r!))
    } else if (n.path) {
      measurements.push({
        path: pathFor(group, n.path),
        anchor: p,
        stroke: n.strokeWidth ?? 1.25
      })
    }
  }
  for (const edge of scene.edges) {
    measurements.push({
      path: pathFor(group, edge.path, edge.transform),
      edge,
      stroke: edge.shape === "line" ? (edge.width ?? 2) : 0
    })
  }
  plot.append(group)
  try {
    for (const m of measurements) {
      const result = measured(m)
      obstacles.push(...result.obstacles)
      if (!m.edge) continue
      routeObstacles.push(...result.obstacles)
      const edge = m.edge
      const key = targets.length
      targets.push({ ...result.anchor, id: key })
      for (const name of [edge.id, ...(edge.records ?? []).map((r) => r.id)]) {
        if (edge.part !== undefined) refs.set(ref(name, edge.part), key)
        if (!refs.has(ref(name))) refs.set(ref(name), key)
      }
    }
  } finally {
    group.remove()
  }
  const frame = resolveFrame(scene, nodes, targets, specs, obstacles, options, (a) =>
    a.edgeId === undefined
      ? (a.nodeId ?? a.pointId)
      : (refs.get(ref(a.edgeId, a.part)) ?? -1)
  )
  return { ...frame, routeObstacles }
}

interface PhysicsSnapshot {
  projection?: { request: PhysicsAnnotationBoard } | null
  report: {
    optimized: { positions: AnnotationPoint[] }
    trace: AnnotationPoint[][]
  }
}
function physicsSource(snapshot: Snapshot, source?: PhysicsAnnotationBoard) {
  const { report, projection } = snapshot as unknown as PhysicsSnapshot
  const board = projection?.request ?? source
  if (!board)
    throw new Error(
      "A direct PhysicsFrame requires its current source body IDs, radii and board dimensions"
    )
  return { board, report }
}

/** A simulation trace has tick indices, not a wall clock. Require a time scale
 * and restrict the history to samples actually recorded for this board. */
export function physicsMotionRequest(
  snapshot: Snapshot,
  options: MotionOptions & {
    tickMs: number
    tick?: number
    history?: number
    kind?: MotionEncoding
    source?: PhysicsAnnotationBoard
    priority?: ReadonlyMap<string, number>
  }
): MotionRequest {
  if (!snapshot) throw new Error("Expected a physics snapshot")
  const { board, report } = physicsSource(snapshot, options.source)
  const { tickMs, tick = report.trace.length - 1, history = 4,
    kind = "velocity", priority, source: _source, ...limits } = options
  if (!Number.isFinite(tickMs) || tickMs <= 0 || !Number.isInteger(tick) ||
      tick < 1 || tick >= report.trace.length || !Number.isInteger(history) || history < 2 || history > 16)
    throw new RangeError("Expected a positive tick duration and 2 to 16 recorded positions")
  const start = Math.max(0, tick + 1 - history)
  const trace = report.trace.slice(start, tick + 1)
  if (trace.some(row => row.length !== board.bodies.length))
    throw new Error("Physics body IDs and positions must belong to the same snapshot")
  const items: MotionItem[] = board.bodies.map(({ id, radius }, i) => ({
    id, radius, kind, priority: priority?.get(id) ?? 1,
    samples: trace.map((row, j) => ({ x: row[i].x, y: row[i].y, atMs: (start + j) * tickMs }))
  }))
  return { ...limits, width: board.width, height: board.height, items }
}

export function physicsAnnotationFrame(
  plot: SVGSVGElement,
  snapshot: Snapshot,
  specs: readonly PhysicsFrameAnnotation[],
  options: FrameAnnotationOptions & {
    source?: PhysicsAnnotationBoard
    tick?: number
  } = {}
): ProjectedAnnotationFrame {
  if (!snapshot) return { ...size(plot), annotations: [], obstacles: [] }
  const { board, report } = physicsSource(snapshot, options.source)
  const tick = options.tick
  const positions =
    tick === undefined ? report.optimized.positions : report.trace[tick]
  if (!positions || (tick !== undefined && !Number.isInteger(tick)))
    throw new RangeError("Physics trace tick outside the report")
  if (positions.length !== board.bodies.length)
    throw new Error(
      "Physics body IDs and positions must belong to the same snapshot"
    )
  const nodes = positions.map((p, i) => ({
    id: board.bodies[i].id,
    x: p.x,
    y: p.y
  }))
  const obstacles = nodes.map((p, i) =>
    circleBounds(p.x, p.y, board.bodies[i].radius)
  )
  const notes: FrameAnnotation[] = specs.map((a) => {
    if ("physics" in a && (a.physics === "barrier" || a.physics === "sensor")) {
      throw new Error(
        "Physics collider annotations require a simulation with barrier or sensor support"
      )
    }
    return a.type === undefined ? { ...a, type: "label" } : a
  })
  return resolveFrame(
    board,
    nodes,
    nodes,
    notes,
    obstacles,
    options,
    (a) => a.bodyId ?? a.pointId
  )
}
