import { observeSemanticPages, semanticBox, type SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { InteractionMark, StabilityReport } from "./runtime.js"
import { planMotion, type MotionEncoding, type MotionItem, type MotionOptions, type MotionRequest, type MotionSelector } from "./motion-annotations.js"
import type { AnnotationRect } from "./annotation-obstacles.js"

type Key = string | number
export interface TimedLayout { layout: LayoutSnapshot; atMs: number }
export interface MotionSeries {
  id: Key
  label?: string
  priority?: number
  kind?: MotionEncoding
  observations: readonly { id: Key; atMs: number }[]
}
export interface LayoutMotionOptions extends MotionOptions {
  ids?: readonly Key[]
  kind?: MotionEncoding
  priority?: ReadonlyMap<Key, number>
}
type Box = ReturnType<typeof semanticBox>
const rect = (box: Box) => ({ x: box.left, y: box.top, width: box.width, height: box.height })
const sample = (box: Box, atMs: number) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2, atMs })
export interface LayoutOwner {
  /** Advances on restyling that can change geometry without changing the data. */
  readonly geometryRevision?: number
  state(): { generation: number; sourceRevision: number }
  semanticScene(offset: number, limit: number): SemanticScene | Promise<SemanticScene>
}

/** A detached, same-owner checkpoint. Geometry stays private to the interaction reader. */
export interface LayoutSnapshot {
  readonly component: string
  readonly generation: number
  readonly sourceRevision: number
  readonly plot: Readonly<SemanticScene["evidence"]["plot"]>
  readonly plotted: number
  readonly omitted: number
  /** Extra readings at exactly the same center. This is not a test of visible occlusion. */
  readonly coincident: number
  readonly firstCoincidence: readonly [Key, Key] | null
}

export interface LayoutChange extends StabilityReport {
  /** A different dataset generation never inherits the previous one's identities. */
  reset: boolean
  /** Equal plot-local boxes among matched readings. */
  unchanged: number
  plotChanged: boolean
}

type Plot = LayoutSnapshot["plot"]
const samePlot = (a: Plot, b: Plot) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

export function layoutComparison(stability: (a: InteractionMark[], b: InteractionMark[]) => StabilityReport, select: MotionSelector) {
  // Keep neither the DOM nor an old dataset alive after its owner/checkpoint is released.
  const owners = new WeakMap<LayoutOwner, symbol>()
  const checkpoints = new WeakMap<LayoutSnapshot, { token: symbol; boxes: Map<Key, Box>; geometryRevision: number | undefined; domains: string }>()

  async function captureLayout(owner: LayoutOwner, options: { pageSize?: number; signal?: AbortSignal } = {}): Promise<LayoutSnapshot> {
    const { generation, sourceRevision } = owner.state()
    // A theme can re-measure words or change mark sizes at a fixed viewport.
    // Ignore hover and focus, which advance presentationRevision independently.
    const geometryRevision = owner.geometryRevision
    function checkGeometry() {
      if (owner.geometryRevision !== geometryRevision) throw Error("Chart changed during layout capture")
    }
    const boxes = new Map<Key, Box>()
    const omitted = new Set<Key>()
    const centers = new Map<string, Key>()
    let firstCoincidence: LayoutSnapshot["firstCoincidence"] = null
    let plot: Plot | undefined
    let domains = ""
    let component: string | undefined
    let total: number | undefined
    const pageSize = options.pageSize ?? 512
    for await (const page of observeSemanticPages(owner, { ...options, pageSize })) {
      checkGeometry()
      const { evidence, table } = page
      if (page.sourceRevision !== sourceRevision || (page.sourceGeneration ?? generation) !== generation ||
          (evidence.presentation && evidence.presentation.presentedRevision !== sourceRevision))
        throw Error("Layout does not match the presented revision")
      plot ??= { ...evidence.plot }
      component ??= evidence.component
      total ??= table.totalRows
      const end = table.offset + table.rows.length
      const scale = JSON.stringify([evidence.xDomain, evidence.yDomain])
      domains ||= scale
      if (scale !== domains || !samePlot(plot, evidence.plot) || evidence.component !== component || table.totalRows !== total ||
          table.offset !== boxes.size + omitted.size || !Number.isSafeInteger(total) || end > total ||
          table.rows.length > pageSize || (end < total && !table.rows.length) ||
          table.nextOffset !== (end < total ? end : null))
        throw Error("Inconsistent layout pages")
      for (const { id, shape } of table.rows) {
        if ((typeof id !== "string" && !Number.isSafeInteger(id)) || boxes.has(id) || omitted.has(id))
          throw Error("Expected distinct layout reading IDs")
        if (!shape) {
          omitted.add(id)
          continue
        }
        const box = semanticBox(shape)
        const x = shape.kind === "point" ? shape.x : box.left + box.width / 2
        const y = shape.kind === "point" ? shape.y : box.top + box.height / 2
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(box.width * box.height) ||
            box.width < 0 || box.height < 0) throw Error("Invalid layout footprint")
        boxes.set(id, box)
        const key = x + "/" + y
        const other = centers.get(key)
        if (other === undefined) centers.set(key, id)
        else firstCoincidence ??= Object.freeze([other, id] as const)
      }
    }
    const current = owner.state()
    checkGeometry()
    if (!plot || component === undefined || generation !== current.generation || sourceRevision !== current.sourceRevision)
      throw Error("Chart changed during layout capture")
    const token = owners.get(owner) ?? Symbol()
    owners.set(owner, token)
    const snapshot = Object.freeze({ component, generation, sourceRevision, plot: Object.freeze(plot),
      plotted: boxes.size, omitted: omitted.size, coincident: boxes.size - centers.size, firstCoincidence })
    checkpoints.set(snapshot, { token, boxes, geometryRevision, domains })
    return snapshot
  }

  function layoutStability(before: LayoutSnapshot, after: LayoutSnapshot): LayoutChange {
    const a = checkpoints.get(before), b = checkpoints.get(after)
    if (!a || !b || a.token !== b.token || before.component !== after.component)
      throw Error("Compare checkpoints from the same chart and interaction reader")
    const reset = before.generation !== after.generation
    const result: LayoutChange = { reset, plotChanged: !samePlot(before.plot, after.plot),
      matched: 0, unchanged: 0, entered: after.plotted, exited: before.plotted,
      maxDisplacement: 0, totalDisplacement: 0, totalAreaChange: 0 }
    if (reset) return result

    // Transfer only changed pairs. Dense local keys preserve typed source IDs
    // without sending long keys or an unbounded JSON request through WASM.
    const left: InteractionMark[] = [], right: InteractionMark[] = []
    function flush() {
      if (!left.length) return
      const delta = stability(left, right)
      result.maxDisplacement = Math.max(result.maxDisplacement, delta.maxDisplacement)
      result.totalDisplacement += delta.totalDisplacement
      result.totalAreaChange += delta.totalAreaChange
      left.length = right.length = 0
    }
    for (const [key, x] of a.boxes) {
      const y = b.boxes.get(key)
      if (!y) continue
      result.matched++
      if (x.left === y.left && x.top === y.top && x.width === y.width && x.height === y.height) {
        result.unchanged++
        continue
      }
      const id = left.length
      left.push({ id, x: x.left, y: x.top, width: x.width, height: x.height })
      right.push({ id, x: y.left, y: y.top, width: y.width, height: y.height })
      if (left.length === 512) flush()
    }
    flush()
    if (!Number.isFinite(result.totalAreaChange) || !Number.isFinite(result.totalDisplacement))
      throw RangeError("Layout change exceeds numerical range")
    result.entered -= result.matched
    result.exited -= result.matched
    return result
  }
  /** Compare committed chart positions only. Never treat layout coordinates as physical units. */
  function layoutMotion(frames: readonly TimedLayout[], options: LayoutMotionOptions = {}) {
    if (frames.length < 2 || frames.length > 16) throw RangeError("Expected 2 to 16 checkpoints")
    const { layout } = frames[frames.length - 1]
    const last = checkpoints.get(layout)
    if (!last) throw Error("Expected a checkpoint from this reader")
    const series = frames.map(({ layout: frame, atMs }, i) => {
      const record = checkpoints.get(frame)
      if (!record || record.token !== last.token || frame.component !== layout.component ||
          frame.generation !== layout.generation || record.geometryRevision !== last.geometryRevision ||
          record.domains !== last.domains || !samePlot(frame.plot, layout.plot))
        throw Error("Motion requires one owner, generation, plot, domain and geometry revision")
      if (!Number.isFinite(atMs) || (i && (atMs <= frames[i - 1].atMs ||
          frame.sourceRevision < frames[i - 1].layout.sourceRevision)))
        throw Error("Expected increasing event times and ordered source revisions")
      return { atMs, boxes: record.boxes }
    })
    const subjects = new Map<Key, AnnotationRect[]>()
    for (const [id, box] of last.boxes) subjects.set(id, [rect(box)])
    const items: MotionItem[] = []
    const missing: Key[] = []
    const ids = options.ids ?? [...last.boxes.keys()]
    if (ids.length > 4096 || new Set(ids).size !== ids.length)
      throw RangeError("Choose up to 4096 distinct motion subjects")
    for (const id of ids) {
      const samples = []
      for (const { boxes, atMs } of series) {
        const box = boxes.get(id)
        if (!box) break
        samples.push(sample(box, atMs))
      }
      if (samples.length !== frames.length) missing.push(id)
      else items.push({ id, samples, kind: options.kind ?? "velocity", priority: options.priority?.get(id) ?? 1 })
    }
    const { width, height } = layout.plot
    const scene = planMotion(select, { ...options, width, height, items,
      obstacles: options.obstacles ?? [] }, subjects)
    return { ...scene, basis: "layout" as const, component: layout.component, generation: layout.generation,
      revisions: frames.map(frame => frame.layout.sourceRevision), missing }
  }

  /** Different observations of a series in one plot, e.g. a streaming line.
   * Order and time always come from the caller, never from DOM order. */
  function seriesMotion(layout: LayoutSnapshot, series: readonly MotionSeries[], options: MotionOptions = {}) {
    const record = checkpoints.get(layout)
    if (!record) throw Error("Expected a checkpoint from this reader")
    if (series.length > 4096) throw RangeError("Choose up to 4096 series")
    const subjects = new Map<Key, AnnotationRect[]>(), claimed = new Set<Key>()
    const items: MotionItem[] = [], missing: Key[] = []
    const members = new Map<Key, Key[]>()
    for (const { observations, kind = "trajectory", ...spec } of series) {
      if (members.has(spec.id)) throw TypeError("Duplicate series identity")
      if (observations.length < 2 || observations.length > 16)
        throw RangeError("Expected 2 to 16 observations per series")
      members.set(spec.id, observations.map(o => o.id))
      const samples = [], boxes = []
      for (const [i, { id, atMs }] of observations.entries()) {
        if (!Number.isFinite(atMs) || (i && atMs <= observations[i - 1].atMs))
          throw RangeError("Expected increasing observation times")
        const box = record.boxes.get(id)
        if (box) {
          samples.push(sample(box, atMs))
          boxes.push(rect(box))
        }
      }
      if (samples.length !== observations.length) { missing.push(spec.id); continue }
      // A path may retrace its own observations, never another series.
      const first = kind === "trajectory" ? 0 : observations.length - 1
      for (const { id } of observations.slice(first)) {
        if (claimed.has(id)) throw TypeError("Duplicate motion subject")
        claimed.add(id)
      }
      subjects.set(spec.id, boxes.slice(first))
      items.push({ ...spec, kind, samples })
    }
    const obstacles = [...(options.obstacles ?? [])]
    for (const [id, box] of record.boxes) if (!claimed.has(id)) obstacles.push(rect(box))
    const { width, height } = layout.plot
    const scene = planMotion(select, { ...options, width, height, items, obstacles }, subjects)
    return { ...scene, basis: "series" as const, component: layout.component, generation: layout.generation,
      revision: layout.sourceRevision, missing, series: Array.from(members, ([id, ids]) => ({ id, ids })) }
  }
  return { captureLayout, layoutStability, layoutMotion, seriesMotion,
    motionAnnotations: (request: MotionRequest) => planMotion(select, request) }
}
