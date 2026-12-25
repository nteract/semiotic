import type { ChartAnnotation } from "./annotation-spec.js"
import type { AnswerCallout } from "@semiotic-experiment/host-core/core/semantic.js"
export const answerOrigin = Symbol("answer-callout")

/** Answer IDs must not replace an authored annotation, including an implicit ID. */
export function withAnswerNotes(specs: readonly ChartAnnotation[], notes: readonly AnswerCallout[]): readonly ChartAnnotation[] {
  if (!notes.length) return specs
  const used = new Set(specs.map((note, i) => note.id ?? "annotation-" + i))
  let nextId = 0
  return [...specs, ...notes.map(note => {
    let id
    do { id = "answer-" + nextId++ } while (used.has(id))
    return { id, type: "callout" as const, pointId: note.pointId, label: note.label, [answerOrigin]: true }
  })]
}
