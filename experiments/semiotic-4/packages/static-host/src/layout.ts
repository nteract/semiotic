import { observeSemanticPages, semanticBox, type SemanticScene } from "./core/semantic.js"
import type { InteractionMark, StabilityReport } from "./runtime.js"

type Key = string | number
type Box = ReturnType<typeof semanticBox>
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

export function layoutComparison(stability: (a: InteractionMark[], b: InteractionMark[]) => StabilityReport) {
  // Keep neither the DOM nor an old dataset alive after its owner/checkpoint is released.
  const owners = new WeakMap<LayoutOwner, symbol>()
  const checkpoints = new WeakMap<LayoutSnapshot, { token: symbol; boxes: Map<Key, Box> }>()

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
      if (!samePlot(plot, evidence.plot) || evidence.component !== component || table.totalRows !== total ||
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
    checkpoints.set(snapshot, { token, boxes })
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
  return { captureLayout, layoutStability }
}
