/** A mark's evidence is resolved before choosing a drawing or a narrative role. */
type Key = string
type Pair = readonly [Key, Key]
export type MarkDefinition = { id: Key; label: string } & (
  | { kind: "reading"; record: string | number; value: number }
  | { kind: "sum"; subjects: readonly Key[] }
  | { kind: "change"; subjects: Pair }
  | { kind: "reference"; subjects: readonly [Key] }
)
export interface MarkEvidence {
  readonly id: Key
  readonly label: string
  readonly kind: MarkDefinition["kind"]
  readonly value: number
  readonly members: readonly (string | number)[]
  readonly subjects: readonly Key[]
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
  const index = new Map<Key, MarkEvidence>()
  function get(id: Key) {
    const evidence = index.get(id)
    if (!evidence) throw Error("Unknown or forward mark reference: " + id)
    return evidence
  }
  for (const def of definitions) {
    const { id, label, kind } = def
    if (typeof id !== "string" || !id.trim() || index.has(id) || typeof label !== "string" || !label.trim())
      throw TypeError("Expected unique mark IDs and nonempty labels")
    const members = new Set<string | number>()
    const subjects: Key[] = []
    let value: number
    if (kind === "reading") {
      if (!(typeof def.record === "string" ? def.record.trim() : Number.isSafeInteger(def.record)))
        throw TypeError("Expected a source record ID")
      members.add(def.record)
      value = def.value
    } else {
      if (!Array.isArray(def.subjects) || !def.subjects.length) throw TypeError("Expected mark subjects")
      for (const subject of def.subjects) {
        const child = get(subject)
        subjects.push(subject)
        for (const member of child.members) {
          if (kind === "sum" && members.has(member)) throw Error("A sum cannot count the same observation twice")
          members.add(member)
        }
      }
      if (kind === "reference" && subjects.length === 1) value = get(subjects[0]).value
      else if (kind === "change" && subjects.length === 2) value = get(subjects[1]).value - get(subjects[0]).value
      else if (kind === "sum") value = subjects.reduce((sum, key) => sum + get(key).value, 0)
      else throw TypeError("Invalid mark operation or number of subjects")
    }
    if (!Number.isFinite(value)) throw RangeError("Non-finite mark value")
    index.set(id, Object.freeze({ id, kind, label, value,
      subjects: Object.freeze(subjects), members: Object.freeze([...members]) }))
  }
  function project(id: Key, shape: MarkShape, role: MarkRole = "chart"): ProjectedMark {
    if (role !== "chart" && role !== "annotation") throw TypeError("Unknown mark role")
    return Object.freeze({ ...get(id), shape: geometry(shape), role })
  }
  return Object.freeze({ get, project })
}

/** A zero-length arrow has no direction. Its reading still exists. */
export function arrowPath(shape: Arrow): string {
  const { x1, y1, x2, y2 } = geometry(shape) as Arrow
  const length = Math.hypot(x2 - x1, y2 - y1)
  if (!length) return ""
  const scale = Math.min(0.6, 8 / length)
  const u = (x2 - x1) * scale, v = (y2 - y1) * scale
  return `M${x1} ${y1}L${x2} ${y2}M${x2 - u - v / 2} ${y2 - v + u / 2}L${x2} ${y2}L${x2 - u + v / 2} ${y2 - v - u / 2}`
}
