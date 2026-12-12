import type { ContributorId, ContributorMark, ContinuityReading, ObservationPin } from "./continuity.js"
import type { IntentReading } from "./intent.js"
import { defineBindings, type ReadingBindings, type ReadingFact } from "./marks.js"
export type { ReadingBindings, ReadingFact } from "./marks.js"

type Key = ContributorId
export interface ReadingEvidence {
  readonly bindings?: ReadingBindings
  /** Signed integer coefficients in contributor order. Absent for purely declared evidence. */
  readonly coefficients?: readonly number[]
}
export interface ReadingPin extends ReadingEvidence {
  readonly observation: ObservationPin
  readonly frames: readonly IntentReading[]
}
interface Decision {
  readonly missing: readonly ReadingFact[]
  readonly changed: readonly ReadingFact[]
  readonly sameCalculation: boolean
  readonly compatible: boolean
}
export interface ReadingCandidate extends Decision {
  readonly id: Key
  /** Response to adding one unit to just this record, in exact arithmetic. */
  readonly correction: { readonly record: Key; readonly before: number; readonly after: number } | null
}
export interface ReadingTrace {
  readonly records: ContinuityReading
  /** Which evidence was requested by the original pin, independent of the target. */
  readonly frames: readonly IntentReading[]
  readonly basis: "declared" | "linear"
  /** Only marks citing exactly the complete source set are eligible for comparison. */
  readonly candidates: readonly ReadingCandidate[]
  readonly matches: readonly Key[]
  readonly single: Key | null
  readonly motion: "follow" | "explain"
  readonly text: string
}

export function copyEvidence({ bindings, coefficients }: ReadingEvidence, count: number): ReadingEvidence {
  if (coefficients !== undefined && (!Array.isArray(coefficients) || coefficients.length !== count ||
      ![...coefficients].every(Number.isSafeInteger))) throw TypeError("Expected one integer coefficient per record")
  return Object.freeze({
    ...(bindings !== undefined && { bindings: defineBindings(bindings) }),
    ...(coefficients !== undefined && { coefficients: Object.freeze([...coefficients]) })
  })
}

export function readingPin(observation: ObservationPin, frames: readonly IntentReading[], evidence: ReadingEvidence): ReadingPin {
  if (!Array.isArray(frames) || !frames.length || ![...frames].every(f => typeof f === "string"))
    throw TypeError("Choose at least one reading")
  return Object.freeze({ observation, frames: Object.freeze([...frames]), ...copyEvidence(evidence, observation.members.length) })
}

interface Witness { facts: [string, number][]; coefficients?: readonly number[] }
export type CompareReadings = (request: {
  op: "compareReadings"; frames: readonly IntentReading[]; source: Witness; candidates: Witness[]
}) => (Decision & { firstDifference: number | null })[]

// The names and IDs stay on the host. Intern exact, typed tuples within one
// request. JSON arrays distinguish ["a,b"] from ["a","b"], and "7" from 7.
export function compareReadings(compare: CompareReadings, pin: ReadingPin,
    targets: readonly (ContributorMark & ReadingEvidence)[]): readonly ReadingCandidate[] {
  const symbols = new Map<string, number>()
  function facts(e: ReadingEvidence): [string, number][] {
    return Object.entries(e.bindings ?? {}).map(([name, key]) => {
      const token = JSON.stringify(key)
      if (!symbols.has(token)) symbols.set(token, symbols.size)
      return [name, symbols.get(token)!]
    })
  }
  const source = { facts: facts(pin), ...(pin.coefficients && { coefficients: pin.coefficients }) }
  const candidates: Witness[] = targets.map(mark => {
    const { coefficients } = mark
    if (!coefficients) return { facts: facts(mark) }
    const byId = new Map(mark.members.map((id, i) => [id, coefficients[i]]))
    return { facts: facts(mark), coefficients: pin.observation.members.map(id => byId.get(id)!) }
  })
  const results = compare({ op: "compareReadings", frames: pin.frames, source, candidates })
  if (results.length !== targets.length) throw Error("Incomplete reading comparison")
  return Object.freeze(results.map(({ missing, changed, sameCalculation, compatible, firstDifference: k }, i) => {
    const correction = k === null ? null : Object.freeze({
      record: pin.observation.members[k], before: pin.coefficients![k], after: candidates[i].coefficients![k]
    })
    return Object.freeze({ id: targets[i].id, missing: Object.freeze(missing), changed: Object.freeze(changed),
      sameCalculation, compatible, correction })
  }))
}

export function readingTrace(from: ReadingPin, records: ContinuityReading, candidates: readonly ReadingCandidate[]): ReadingTrace {
  const matches = Object.freeze(candidates.filter(c => c.compatible).map(c => c.id))
  const single = matches.length === 1 ? matches[0] : null
  const correction = candidates.length === 1 && candidates[0].correction
  const text = single !== null ? "One mark supports the same reading."
    : matches.length ? "Several marks support the reading. Choose one to follow."
    : !candidates.length ? "No single mark represents exactly these records. " + records.text
    : correction ? "Adding one unit to record " + JSON.stringify(correction.record) +
      " would change the original result by " + correction.before + " and the new result by " + correction.after + "."
    : "The records still match. The requested reading is no longer supported by the same evidence."
  return Object.freeze({ records, frames: from.frames, basis: from.coefficients ? "linear" : "declared",
    candidates, matches, single, motion: single !== null ? "follow" : "explain", text })
}
