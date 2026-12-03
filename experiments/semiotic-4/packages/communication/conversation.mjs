import { answerChart, observeChartAnswer } from "./answer.mjs"

/** A turn keeps its question when a push changes the evidence used to answer it. */
export function createChartConversation(owner, sourceId, { capacity = 8, ...observation } = {}) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 128) throw RangeError("Expected a history capacity from 1 to 128")
  let sequence = 0
  const turns = new Map()
  const pending = new Set()
  let disposed = false
  function active() { if (disposed) throw Error("Conversation is disposed") }
  async function evaluate(record) {
    const generation = ++record.generation
    const answer = await observeChartAnswer(owner, { sourceId, question: record.question }, observation)
    active()
    if ((!pending.has(record) && turns.get(record.id) !== record) || generation !== record.generation) throw Error("Turn was superseded")
    const previous = record.answer
    const stable = previous && JSON.stringify(previous) === JSON.stringify(answer)
    let change = "initial"
    if (previous) {
      if (stable) change = "unchanged"
      else if (answer.status === "answered") change = "revised"
      else if (previous.status === "answered" && answer.status === "not-found") change = "retracted"
      else change = "unavailable"
    }
    record.answer = answer
    return { id: record.id, change, previousRevision: previous?.source.revision ?? null, answer: structuredClone(answer) }
  }
  return {
    async ask(question) {
      active()
      if (pending.size >= capacity) throw Error("Conversation has too many pending questions")
      const record = { id: ++sequence, question: structuredClone(question), generation: 0 }
      pending.add(record)
      try {
        const result = await evaluate(record)
        turns.set(record.id, record)
        if (turns.size > capacity) turns.delete(Math.min(...turns.keys()))
        return result
      } finally { pending.delete(record) }
    },
    async refresh(id) {
      active()
      const record = turns.get(id)
      if (!record) throw RangeError("Turn is outside the retained conversation")
      return evaluate(record)
    },
    history() { active(); return [...turns.values()].sort((a, b) => a.id - b.id).map(r => ({ id: r.id, answer: structuredClone(r.answer) })) },
    dispose() { disposed = true; turns.clear(); pending.clear() }
  }
}

/** Preserve third-party attribution. Only the source reference and quoted cells are checked here. */
export function bindExternalFinding(page, sourceId, finding) {
  if (!finding || typeof finding.provider !== "string" || !finding.provider.trim() || finding.provider.length > 256 ||
      typeof finding.message !== "string" || !finding.message.trim() || finding.message.length > 4096 ||
      !Array.isArray(finding.cells) || finding.cells.length !== 2 || !Object.hasOwn(finding, "revision"))
    throw TypeError("Expected a provider, message, source revision, target ID and two quoted cells")
  const { provider, message } = finding
  if (finding.sourceId !== sourceId) return { status: "stale-source", provider, message, citation: null }
  const answer = answerChart(page, { sourceId, expectedRevision: finding.revision, question: { kind: "lookup", id: finding.id } })
  const citation = answer.citations[0]
  if (answer.status !== "answered" || !citation) return { status: answer.status, provider, message, citation: null }
  if (!citation.cells.every((value, i) => value === finding.cells[i])) return { status: "witness-mismatch", provider, message, citation: null }
  return { status: "source-matched", provider, message, source: answer.source, citation }
}
