import { observeSemanticPages, type SemanticRow, type SemanticScene } from "./semantic.js"

export type ContributorId = string | number
type Id = ContributorId
export interface ContributorMark {
  readonly id: Id
  readonly members: readonly Id[]
}
export interface ContributorFrame {
  readonly generation: number
  readonly sourceRevision: number
  readonly marks: readonly ContributorMark[]
}
interface Stamp {
  readonly scope: string
  readonly generation: number
  readonly sourceRevision: number
  readonly origin: "retained" | "declared"
}
export interface ObservationPin extends Stamp, ContributorMark {}
export interface ContinuityMatch {
  readonly id: Id
  readonly shared: number
  readonly total: number
  readonly whole: boolean
}
export interface ContinuityReading extends Stamp {
  readonly from: ObservationPin
  readonly matches: readonly ContinuityMatch[]
  /** Distinct original observations recoverable by whole marks alone. */
  readonly covered: number
  /** Present, but only inside marks containing an outsider. */
  readonly blocked: readonly Id[]
  /** No mark in this frame represents the observation. */
  readonly missing: readonly Id[]
  readonly exact: boolean
  /** Only one mark can represent the original selection by itself. */
  readonly single: Id | null
  readonly motion: "follow" | "regroup" | "explain"
  readonly text: string
  readonly incidences: number
}
interface EngineResult {
  overlaps: { mark: number; shared: number; total: number }[]
  covered: number
  blocked: number[]
  missing: number[]
  incidences: number
}
export interface ContinuityOwner {
  state(): { generation: number; sourceRevision: number }
  semanticScene(offset: number, limit: number): SemanticScene | Promise<SemanticScene>
  contributorFrame?(): Omit<ContributorFrame, "generation">
}
export interface ContinuityFilter {
  readonly from: ObservationPin
  readonly views: readonly Stamp[]
  /** OR the clauses. Within each clause require membership in every named mark. */
  readonly clauses: readonly (readonly { readonly view: number; readonly id: Id }[])[]
  readonly covered: number
  readonly exact: boolean
  readonly rescued: readonly Id[]
  readonly inseparable: readonly { readonly member: Id; readonly outsider: Id }[]
  readonly missing: readonly Id[]
}
interface FilterResult {
  clauses: number[][]
  rescued: number[]
  inseparable: [number, number][]
  missing: number[]
}
const relations = new WeakMap<ContinuityFrame, {
  stamp: Stamp; records: ReadonlyMap<Id, readonly Id[]>; check(): void
}>()

export interface ContributorSnapshot extends ContributorFrame, Stamp {}
export interface ContinuityFrame {
  /** Explicitly export the checked membership relation for native recommendation.
   * This contains record IDs. A retired frame cannot export its old relation. */
  snapshot(): ContributorSnapshot
  /** Combine the current view and additional live views, in argument order. */
  filter(pin: ObservationPin, ...additional: ContinuityFrame[]): ContinuityFilter
  pin(id: Id): ObservationPin
  trace(pin: ObservationPin): ContinuityReading
}
export type ContinuityUpdate = { reading: ContinuityReading; error?: never } | { reading: null; error: unknown }
export interface ContinuityReader {
  /** Track this pin across displayed revisions. Dedicate one reader per live target.
   * Hover, focus, selection and theme notifications require no new projection. */
  follow(owner: ContinuityOwner & { subscribe(listener: () => void): () => void },
    pin: ObservationPin, receive: (update: ContinuityUpdate) => void,
    members?: (mark: SemanticRow) => readonly Id[]): () => void
  /** Supply a complete relation for a custom frame. Publishing retires the previous frame. */
  publish(frame: ContributorFrame): ContinuityFrame
  /** Read only drawn marks. Supply a mapping when the owner does not retain contributors. */
  read(owner: ContinuityOwner, members?: (mark: SemanticRow) => readonly Id[]): Promise<ContinuityFrame>
}

function valid(id: Id) {
  if (typeof id === "string" ? !id.length : !Number.isSafeInteger(id)) throw TypeError("Invalid contributor or mark identity")
  return id
}
function revision(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw RangeError("Invalid contribution revision")
}
function stale(): never { throw Error("The contribution frame changed. Read it again.") }

/** One index per reader. Only compact integers cross the query boundary.
 * Pins keep the original identities even after a lossy intermediate grouping. */
export function createContinuity(scope: string, index: (marks: number[][]) => void,
    query: (ids: number[]) => EngineResult,
    plan: (marks: number[][], ids: number[]) => FilterResult): ContinuityReader {
  if (typeof scope !== "string" || !scope.trim()) throw TypeError("Expected a source namespace")
  let request = 0
  let current = 0
  function publish({ generation, sourceRevision, marks }: ContributorFrame, ticket: number,
      origin: Stamp["origin"], owner?: ContinuityOwner): ContinuityFrame {
    revision(generation)
    revision(sourceRevision)
    const stamp = { scope, generation, sourceRevision, origin }
    const codes = new Map<Id, number>()
    const records = new Map<Id, readonly Id[]>()
    const ids: Id[] = []
    const rows = marks.map(({ id, members }) => {
      if (records.has(valid(id))) throw Error("Duplicate mark identity")
      if (!Array.isArray(members)) throw TypeError("Expected contributor list")
      ids.push(id)
      records.set(id, Object.freeze([...members]))
      return members.map(member => {
        if (!codes.has(valid(member))) codes.set(member, codes.size)
        return codes.get(member)!
      })
    })
    function checkSource() {
      const state = owner?.state()
      if (state && (state.generation !== generation || state.sourceRevision !== sourceRevision)) stale()
    }
    checkSource()
    if (ticket !== request) stale()
    index(rows)
    current = ticket
    function check() {
      checkSource()
      if (current !== ticket) stale()
    }
    function original(pin: ObservationPin) {
      check()
      if (pin.scope !== scope || pin.generation !== generation) throw Error("Different source or generation")
      valid(pin.id)
      revision(pin.sourceRevision)
      if (!Array.isArray(pin.members) || new Set(pin.members).size !== pin.members.length) throw TypeError("Expected distinct contributors")
      return Object.freeze({ ...pin, members: Object.freeze([...pin.members]) })
    }
    const frame: ContinuityFrame = {
      snapshot() {
        check()
        const marks = Array.from(records, ([id, members]) => Object.freeze({ id, members }))
        return Object.freeze({ ...stamp, marks: Object.freeze(marks) })
      },
      filter(pin, ...additional) {
        const from = original(pin)
        const { members } = from
        const dictionary = new Map<Id, number>()
        const encode = (id: Id) => {
          if (!dictionary.has(valid(id))) dictionary.set(id, dictionary.size)
          return dictionary.get(id)!
        }
        const labels: { view: number; id: Id }[] = []
        const marks: number[][] = []
        const views = [frame, ...additional].map((target, view) => {
          const relation = relations.get(target)
          if (!relation || relation.stamp.scope !== scope || relation.stamp.generation !== generation) {
            throw Error("Different source or generation")
          }
          relation.check()
          for (const [id, group] of relation.records) {
            labels.push({ view, id })
            marks.push(group.map(encode))
          }
          return Object.freeze({ ...relation.stamp })
        })
        const result = plan(marks, members.map(encode))
        const sources = [...dictionary.keys()]
        const clauses = Object.freeze(result.clauses.map(clause => Object.freeze(clause.map(i => Object.freeze(labels[i])))))
        const rescued = Object.freeze(result.rescued.map(i => members[i]))
        const missing = Object.freeze(result.missing.map(i => members[i]))
        const inseparable = Object.freeze(result.inseparable.map(([i, j]) =>
          Object.freeze({ member: members[i], outsider: sources[j] })))
        const covered = members.length - missing.length - inseparable.length
        return Object.freeze({ from, views: Object.freeze(views), clauses, rescued, missing, inseparable,
          covered, exact: covered === members.length })
      },
      pin(id) {
        check()
        const members = records.get(id)
        if (!members) throw Error("Unknown contribution mark")
        return Object.freeze({ ...stamp, id, members })
      },
      trace(pin) {
        const from = original(pin)
        const { members } = from
        const result = query(members.map((id, i) => codes.get(valid(id)) ?? codes.size + i))
        const { covered, incidences } = result
        const matches = Object.freeze(result.overlaps.map(({ mark, shared, total }) =>
          Object.freeze({ id: ids[mark], shared, total, whole: shared === total })))
        const blocked = Object.freeze(result.blocked.map(i => members[i]))
        const missing = Object.freeze(result.missing.map(i => members[i]))
        const exact = covered === members.length
        const equals = matches.filter(m => m.whole && m.total === members.length)
        const single = equals.length === 1 ? equals[0].id : null
        const motion = single !== null ? "follow" : exact ? "regroup" : "explain"
        const text = covered + " of " + members.length + " pinned records represented by whole marks. " +
          blocked.length + " only in mixed marks. " + missing.length + " absent from this view."
        return Object.freeze({ ...stamp, from, matches, covered, blocked, missing, exact, single, motion, text, incidences })
      }
    }
    relations.set(frame, { stamp, records, check })
    return frame
  }
  const reader: ContinuityReader = {
    follow(owner, pin, receive, members) {
      let generation: number | undefined
      let revision: number | undefined
      let epoch = 0
      let active = true
      const update = () => {
        const state = owner.state()
        if (!active || (generation === state.generation && revision === state.sourceRevision)) return
        generation = state.generation
        revision = state.sourceRevision
        const token = ++epoch
        // A burst of synchronous pushes publishes only its final displayed revision.
        queueMicrotask(async () => {
          if (!active || token !== epoch) return
          let event: ContinuityUpdate
          try {
            const frame = await reader.read(owner, members)
            event = { reading: frame.trace(pin) }
          } catch (error) {
            event = { reading: null, error }
          }
          if (active && token === epoch) receive(event)
        })
      }
      const stop = owner.subscribe(update)
      update()
      return () => { active = false; stop() }
    },
    publish(frame) { return publish(frame, ++request, "declared") },
    async read(owner, members) {
      const ticket = ++request
      const { generation, sourceRevision } = owner.state()
      const retained = members ? undefined : owner.contributorFrame?.()
      if (!members && !retained) throw Error("Provide explicit mark contributors or enable idField")
      if (retained && retained.sourceRevision !== sourceRevision) stale()
      const lookup = new Map(retained?.marks.map(m => [m.id, m.members]))
      if (retained && lookup.size !== retained.marks.length) throw Error("Duplicate retained mark")
      const marks: ContributorMark[] = []
      let offset = 0
      let total: number | undefined
      for await (const page of observeSemanticPages(owner, { pageSize: 512 })) {
        const { presentation } = page.evidence
        if (ticket !== request || page.sourceRevision !== sourceRevision ||
            (page.sourceGeneration !== undefined && page.sourceGeneration !== generation) ||
            (presentation && presentation.presentedRevision !== sourceRevision)) stale()
        const table = page.table
        total ??= table.totalRows
        const next = offset + table.rows.length
        if (!Number.isSafeInteger(total) || table.totalRows !== total || table.offset !== offset || next > total ||
            (next < total && next === offset) || table.nextOffset !== (next < total ? next : null)) stale()
        for (const row of table.rows) {
          if (row.rowIndex !== offset++) stale()
          const s = row.shape
          if (!s || (s.kind === "rect" ? !(s.width > 0 && s.height > 0) : !(s.radius > 0))) continue
          const contributors = members ? members(row) : lookup.get(row.id)
          if (!contributors) throw Error("Missing mark contributors")
          marks.push({ id: row.id, members: contributors })
        }
      }
      return publish({ generation, sourceRevision, marks }, ticket, retained ? "retained" : "declared", owner)
    }
  }
  return reader
}
