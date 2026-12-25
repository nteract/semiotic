import { compareViews, type CompareViews, type ViewComparison, type ViewAnalogy } from "./analogy.js"
export type { ViewComparison, ViewAnalogy, Formula, Ambiguity, Exchange } from "./analogy.js"
import { isContributorReading, observeSemanticPages, type SemanticRow, type SemanticScene } from "./semantic.js"
import type { IntentReading } from "./intent.js"
import { compareReadings, copyEvidence, readingPin, readingTrace,
  type ReadingPin, type ReadingEvidence, type ReadingTrace, type CompareReadings } from "./readings.js"
export type { ReadingBindings, ReadingFact, ReadingEvidence, ReadingCandidate, ReadingPin, ReadingTrace } from "./readings.js"

export type ContributorId = string | number
type Id = ContributorId
export interface ContributorMark {
  readonly id: Id
  readonly members: readonly Id[]
}
export interface ContributorFrame {
  readonly generation: number
  readonly sourceRevision: number
  readonly marks: readonly (ContributorMark & ReadingEvidence)[]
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
  /** Preserve an explicitly named question on the pinned records. */
  pinReading(id: Id, frames: readonly IntentReading[]): ReadingPin
  traceReading(pin: ReadingPin): ReadingTrace
  /** Explicitly export the checked membership relation for native recommendation.
   * This contains record IDs. A retired frame cannot export its old relation. */
  snapshot(): ContributorSnapshot
  /** Combine the current view and additional live views, in argument order. */
  filter(pin: ObservationPin, ...additional: ContinuityFrame[]): ContinuityFilter
  pin(id: Id): ObservationPin
  trace(pin: ObservationPin): ContinuityReading
}
export type ContinuityUpdate<T = ContinuityReading> = { reading: T; error?: never } | { reading: null; error: unknown }
type LiveOwner = ContinuityOwner & { subscribe(listener: () => void): () => void }
type MarkMembers = (mark: SemanticRow) => readonly Id[]
/** Name the contributors of each mark, or keep the chart's own and say which source records are behind each one. */
type Members = MarkMembers | { records(rowId: Id): readonly Id[]; members?: MarkMembers }
/** A chart's rows can be totals. Replace each with its source records, counting a shared record once. */
export function expandMembers(rows: readonly Id[], records: (rowId: Id) => readonly Id[]): Id[] {
  const ids = new Set<Id>()
  for (const row of rows) {
    const behind = records(row)
    if (!Array.isArray(behind)) throw TypeError("Expected the source records of " + row)
    for (const id of behind) ids.add(id)
  }
  return [...ids]
}
type Evidence = (mark: SemanticRow) => ReadingEvidence
export interface ContinuityReader {
  /** Compare quantitative questions across whole views without retiring a published frame. */
  compareViews(input: ViewComparison): ViewAnalogy
  /** Track this pin across displayed revisions. Dedicate one reader per live target.
   * Hover, focus, selection and theme notifications require no new projection. */
  follow(owner: LiveOwner, pin: ObservationPin, receive: (update: ContinuityUpdate) => void, members?: Members): () => void
  followReading(owner: LiveOwner, pin: ReadingPin, receive: (update: ContinuityUpdate<ReadingTrace>) => void,
    evidence: Evidence, members?: Members): () => void
  /** Supply a complete relation for a custom frame. Publishing retires the previous frame. */
  publish(frame: ContributorFrame): ContinuityFrame
  /** Read only drawn marks. Supply a mapping when the owner does not retain contributors. */
  read(owner: ContinuityOwner, members?: Members, evidence?: Evidence): Promise<ContinuityFrame>
  /** Let go of the index this reader keeps in the engine. A reader that is dropped lets go of it when it is collected. */
  dispose(): void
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
    plan: (marks: number[][], ids: number[]) => FilterResult, compare: CompareReadings & CompareViews,
    release: () => void = () => {}): ContinuityReader {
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
    const evidence = new Map<Id, ReadingEvidence>()
    const ids: Id[] = []
    const rows = marks.map(mark => {
      const { id, members } = mark
      if (records.has(valid(id))) throw Error("Duplicate mark identity")
      if (!Array.isArray(members)) throw TypeError("Expected contributor list")
      if (mark.bindings !== undefined || mark.coefficients !== undefined)
        evidence.set(id, copyEvidence(mark, members.length))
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
      pinReading(id, frames) {
        const pin = readingPin(frame.pin(id), frames, evidence.get(id) ?? {})
        // Refuse a question the source itself cannot support.
        compareReadings(compare, pin, [])
        return pin
      },
      traceReading(pin) {
        const selection = frame.trace(pin.observation)
        const from = readingPin(selection.from, pin.frames, pin)
        const targets = selection.matches
          .filter(m => m.whole && m.total === selection.from.members.length)
          .map(({ id }) => ({ id, members: records.get(id)!, ...evidence.get(id) }))
        return readingTrace(from, selection, compareReadings(compare, from, targets))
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
  function subscribe<T>(owner: LiveOwner, project: (frame: ContinuityFrame) => T,
      receive: (update: ContinuityUpdate<T>) => void, members?: Members, evidence?: Evidence) {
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
        let event: ContinuityUpdate<T>
        try {
          const frame = await reader.read(owner, members, evidence)
          event = { reading: project(frame) }
        } catch (error) {
          event = { reading: null, error }
        }
        if (active && token === epoch) receive(event)
      })
    }
    const stop = owner.subscribe(update)
    update()
    return () => { active = false; stop() }
  }
  const reader: ContinuityReader = {
    compareViews(input) { return compareViews(compare, input) },
    dispose() { release() },
    follow(owner, pin, receive, members) {
      return subscribe(owner, frame => frame.trace(pin), receive, members)
    },
    followReading(owner, pin, receive, evidence, members) {
      return subscribe(owner, frame => frame.traceReading(pin), receive, members, evidence)
    },
    publish(frame) { return publish(frame, ++request, "declared") },
    async read(owner, mapping, evidence) {
      const members = typeof mapping === "function" ? mapping : mapping?.members
      const records = typeof mapping === "function" ? undefined : mapping?.records
      const ticket = ++request
      const { generation, sourceRevision } = owner.state()
      const retained = members ? undefined : owner.contributorFrame?.()
      if (!members && !retained) throw Error("Provide explicit mark contributors or enable idField")
      if (retained && retained.sourceRevision !== sourceRevision) stale()
      const lookup = new Map(retained?.marks.map(m => [m.id, m.members]))
      if (retained && lookup.size !== retained.marks.length) throw Error("Duplicate retained mark")
      const marks: (ContributorMark & ReadingEvidence)[] = []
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
          if (!isContributorReading(row)) continue
          const own = members ? members(row) : lookup.get(row.id)
          if (!own) throw Error("Missing mark contributors")
          if (!Array.isArray(own)) throw TypeError("Expected contributor list")
          const contributors = records ? expandMembers(own, records) : own
          const declared = evidence ? copyEvidence(evidence(row), contributors.length) : {}
          marks.push({ id: row.id, members: [...contributors], ...declared })
        }
      }
      return publish({ generation, sourceRevision, marks }, ticket, retained && !records ? "retained" : "declared", owner)
    }
  }
  return reader
}
