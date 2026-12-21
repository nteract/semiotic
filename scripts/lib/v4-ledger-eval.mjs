import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { judgeReading, readingLedgers, readingQuestions } from "../../experiments/semiotic-4/examples/ledger-readings.mjs"

const conditions = ["png-only", "png-plus-grounding", "grounding-only"]
const instruction = "Use only the supplied observations. Answer with an exact category name, a JSON number, an exact ID, " +
  "or null if the evidence is insufficient. Return a JSON object with answer and a citations array. Cite each relevant total " +
  "as stage/category and each relevant record as stage/ID. Use lowercase before or after for stage. " +
  "For comparisons cite both sides. For a changed ID cite that record in both versions. For null cite nothing."

export function ledgerSuite() {
  const ledgers = readingLedgers()
  const jobs = []
  const key = new Map()
  for (const ledger of ledgers) {
    for (const q of readingQuestions(ledger.change)) {
      const fixtureId = ledger.id + "/" + q.id
      key.set(fixtureId, q)
      for (const condition of conditions) {
        const job = { fixtureId, condition, prompt: q.prompt }
        if (condition !== "grounding-only") job.images = q.stages.map(stage => ledger.id + "-" + stage + ".png")
        if (condition !== "png-only") job.grounding = q.stages.map(stage => ledger[stage].evidence)
        jobs.push(job)
      }
    }
  }
  // Include the renderer requests and rubric in the revision without publishing the key.
  const charts = ledgers.flatMap(l => [l.before.chart, l.after.chart])
  const fixtureRevision = createHash("sha256").update(JSON.stringify([instruction, jobs, charts, [...key]])).digest("hex")
  return { ledgers, key, queue: { fixtureRevision, instruction, jobs } }
}

const nonempty = value => typeof value === "string" && value.trim().length > 0

function scoreAttempt(question, hasRecords, input) {
  assert.ok(input && Object.keys(input).length === 2, "Expected answer and citations")
  const { answer, citations } = input
  assert.ok(answer === null || nonempty(answer) || Number.isFinite(answer), "Use null for abstention")
  assert.ok(Array.isArray(citations) && citations.every(nonempty), "Expected citation strings")
  const outcome = judgeReading(question, answer, hasRecords)
  const expected = question.citations
  let support
  if (answer === null) support = citations.length ? "invalid" : "none"
  else if (!citations.length) support = "missing"
  else if (outcome === "unsupportedClaim" || citations.length !== expected.length ||
      !expected.every(c => citations.includes(c))) support = "invalid"
  else support = "matched"
  return { answer, citations, outcome, support }
}

export function scoreLedgers({ metadata, responses }, { queue, key } = ledgerSuite()) {
  assert.equal(metadata?.fixtureRevision, queue.fixtureRevision, "Wrong ledger revision")
  assert.ok(nonempty(metadata.modelId) && nonempty(metadata.clientVersion) && nonempty(metadata.date) &&
    /^\d{4}-\d{2}-\d{2}$/.test(metadata.date) && Number.isFinite(Date.parse(metadata.date)) &&
    new Date(metadata.date).toISOString().startsWith(metadata.date), "Supply a model, client version and calendar date")
  assert.ok(Array.isArray(responses) && responses.length === queue.jobs.length, "Expected one response per job")
  const pending = new Set(queue.jobs.map(job => job.fixtureId + "/" + job.condition))
  const counts = {}
  const results = responses.map(({ fixtureId, condition, attempts }) => {
    assert.ok(key.has(fixtureId) && conditions.includes(condition) && pending.delete(fixtureId + "/" + condition),
      "Unknown or repeated job")
    assert.ok(Array.isArray(attempts) && attempts.length >= 1 && attempts.length <= 2, "Expected a first attempt and at most one repair")
    const question = key.get(fixtureId)
    const stage = question.stages.length === 1 ? question.stages[0] : "comparison"
    const scores = attempts.map((input, i) => {
      const result = scoreAttempt(question, condition !== "png-only", input)
      const group = [condition, stage, i ? "repair" : "first"].join("/")
      const row = counts[group] ??= { total: 0, correctClaim: 0, incorrectClaim: 0, unsupportedClaim: 0,
        correctAbstention: 0, missedAnswer: 0, matched: 0, missing: 0, invalid: 0, none: 0 }
      row.total++
      row[result.outcome]++
      row[result.support]++
      return result
    })
    return { fixtureId, condition, attempts: scores }
  })
  return { metadata, counts, results }
}
