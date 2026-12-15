/** Keys in contracts/frame-vocabulary.json. The Rust registry decides which a frame requires. */
export type ReadingFact = "encodedValue" | "categoryMembership" | "orderedObservations" |
  "linkedItems" | "directedLinks" | "transferAmounts" | "parentChild" | "geographicReference" |
  "simulationRule" | "commonWhole" | "distributionSummary"
type BindingKey = string | number
/** Name a meaning, such as ["price","USD"], or an ordered tuple of endpoints. */
export type ReadingBindings = Readonly<Partial<Record<ReadingFact, BindingKey | readonly BindingKey[]>>>

function binding(value: unknown) {
  const tuple = Array.isArray(value) ? [...value] : [value]
  if (!tuple.length || !tuple.every(k => typeof k === "string" ? k.trim() : Number.isSafeInteger(k)))
    throw TypeError("Expected nonempty reading keys or safe integer IDs")
  return Object.freeze(tuple) as readonly BindingKey[]
}

/** Freeze a reusable set of fact bindings for authored or mounted marks. */
export function defineBindings(bindings: ReadingBindings): ReadingBindings {
  if (!bindings || typeof bindings !== "object" || Array.isArray(bindings))
    throw TypeError("Expected reading bindings")
  return Object.freeze(Object.fromEntries(
    Object.entries(bindings).map(([name, value]) => [name, binding(value)])))
}

/** A mark's evidence is resolved before choosing a drawing or a narrative role. */
type Key = string
type Pair = readonly [Key, Key]
export type MarkDefinition = { id: Key; label: string; bindings?: ReadingBindings } & (
  | { kind: "reading"; record: string | number; value: number }
  | { kind: "sum"; subjects: readonly Key[] }
  | { kind: "change"; subjects: Pair }
  | { kind: "reference"; subjects: readonly [Key]; bindings?: never }
)
export interface MarkEvidence {
  readonly id: Key
  readonly label: string
  readonly kind: MarkDefinition["kind"]
  readonly value: number
  readonly members: readonly (string | number)[]
  readonly subjects: readonly Key[]
  /** Signed contribution of each record, in members order, including cancelled records. */
  readonly coefficients?: readonly number[]
  readonly bindings?: ReadingBindings
}

export type Box = { x: number; y: number; width: number; height: number }
type Segment = { x1: number; y1: number; x2: number; y2: number }
export type Arrow = { kind: "arrow" } & Segment
export type MarkShape =
  | ({ kind: "rect" } & Box)
  | ({ kind: "line" } & Segment)
  | Arrow
  | { kind: "circle"; cx: number; cy: number; r: number }
export type MarkRole = "chart" | "annotation"
export type ProjectedMark = MarkEvidence & { readonly role: MarkRole; readonly shape: Readonly<MarkShape> }

export interface MarkSet {
  get(id: Key): MarkEvidence
  project(id: Key, shape: MarkShape, role?: MarkRole): ProjectedMark
}

function geometry(shape: MarkShape) {
  const { kind } = shape
  let coordinates: number[]
  if (kind === "rect") {
    const { x, y, width, height } = shape
    if (width < 0 || height < 0) throw RangeError("Negative extent")
    coordinates = [x, y, width, height, x + width, y + height]
  } else if (kind === "circle") {
    if (shape.r < 0) throw RangeError("Negative radius")
    coordinates = [shape.cx, shape.cy, shape.r]
  } else if (kind === "line" || kind === "arrow") {
    coordinates = [shape.x1, shape.x2, shape.y1, shape.y2, Math.hypot(shape.x1 - shape.x2, shape.y1 - shape.y2)]
  } else throw TypeError("Unknown mark geometry")
  if (!coordinates.every(Number.isFinite)) throw RangeError("Non-finite mark geometry")
  return Object.freeze({ ...shape })
}

/** Definitions refer backwards. This makes the graph acyclic and permits
 * annotation of an annotation without a second lookup or recursion scheme. */
export function composeMarks(definitions: readonly MarkDefinition[]): MarkSet {
  const index = new Map<Key, MarkEvidence & { readonly coefficients: readonly number[] }>()
  function get(id: Key) {
    const evidence = index.get(id)
    if (!evidence) throw Error("Unknown or forward mark reference: " + id)
    return evidence
  }
  for (const def of definitions) {
    const { id, label, kind } = def
    if (typeof id !== "string" || !id.trim() || index.has(id) || typeof label !== "string" || !label.trim())
      throw TypeError("Expected unique mark IDs and nonempty labels")
    // References share the immutable calculation, regardless of annotation depth.
    if (kind === "reference") {
      if (!Array.isArray(def.subjects) || def.subjects.length !== 1) throw TypeError("Expected one reference subject")
      if (def.bindings !== undefined) throw TypeError("References inherit their subject's bindings")
      const target = get(def.subjects[0])
      index.set(id, Object.freeze({ ...target, id, label, kind, subjects: Object.freeze([target.id]) }))
      continue
    }
    const terms = new Map<string | number, number>()
    const subjects: Key[] = []
    let value: number
    if (kind === "reading") {
      if (!(typeof def.record === "string" ? def.record.trim() : Number.isSafeInteger(def.record)))
        throw TypeError("Expected a source record ID")
      terms.set(def.record, 1)
      value = def.value
    } else {
      if (!Array.isArray(def.subjects) || !def.subjects.length) throw TypeError("Expected mark subjects")
      for (const subject of def.subjects) {
        const child = get(subject)
        subjects.push(subject)
        const sign = kind === "change" && subjects.length === 1 ? -1 : 1
        for (const [i, member] of child.members.entries()) {
          if (kind === "sum" && terms.has(member)) throw Error("A sum cannot count the same observation twice")
          const coefficient = (terms.get(member) ?? 0) + sign * child.coefficients[i]
          if (!Number.isSafeInteger(coefficient)) throw RangeError("Mark coefficient exceeds the safe integer range")
          terms.set(member, coefficient)
        }
      }
      if (kind === "change" && subjects.length === 2) value = get(subjects[1]).value - get(subjects[0]).value
      else if (kind === "sum") value = subjects.reduce((sum, key) => sum + get(key).value, 0)
      else throw TypeError("Invalid mark operation or number of subjects")
    }
    if (!Number.isFinite(value)) throw RangeError("Non-finite mark value")
    index.set(id, Object.freeze({ id, kind, label, value,
      ...(def.bindings !== undefined && { bindings: defineBindings(def.bindings) }),
      subjects: Object.freeze(subjects), members: Object.freeze([...terms.keys()]),
      coefficients: Object.freeze([...terms.values()]) }))
  }
  function project(id: Key, shape: MarkShape, role: MarkRole = "chart"): ProjectedMark {
    if (role !== "chart" && role !== "annotation") throw TypeError("Unknown mark role")
    return Object.freeze({ ...get(id), shape: geometry(shape), role })
  }
  return Object.freeze({ get, project })
}

/** Shared by path construction and stroke occupancy. */
export function arrowHead(shape: Arrow) {
  const { x1, y1, x2, y2 } = geometry(shape) as Arrow
  const length = Math.hypot(x2 - x1, y2 - y1)
  if (!length) return null
  const scale = Math.min(0.6, 8 / length)
  const u = (x2 - x1) * scale, v = (y2 - y1) * scale
  return [{ x: x2 - u - v / 2, y: y2 - v + u / 2 }, { x: x2 - u + v / 2, y: y2 - v - u / 2 }] as const
}

/** A zero-length arrow has no direction. Its reading still exists. */
export function arrowPath(shape: Arrow): string {
  const head = arrowHead(shape)
  if (!head) return ""
  const [a, b] = head
  const { x1, y1, x2, y2 } = shape
  return `M${x1} ${y1}L${x2} ${y2}M${a.x} ${a.y}L${x2} ${y2}L${b.x} ${b.y}`
}
