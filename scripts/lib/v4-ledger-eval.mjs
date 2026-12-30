import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { judgeReading, ledger, readingLedgers, readingQuestions } from "../../experiments/semiotic-4/examples/ledger-readings.mjs"
import { ledgerTotals } from "../../experiments/semiotic-4/examples/ledger-totals.mjs"
import { explainTotalChange } from "../../experiments/semiotic-4/packages/communication/total-change.mjs"

const conditions = ["png-only", "png-plus-grounding", "grounding-only"]
const instruction = "Use only the supplied observations. Answer with an exact category name, a JSON number, an exact ID, " +
  "or null if the evidence is insufficient. Return a JSON object with answer and a citations array. Cite each relevant total " +
  "as stage/category and each relevant record as stage/ID. Use lowercase before or after for stage. " +
  "For comparisons cite both sides. For a changed ID cite that record in both versions. For null cite nothing."

// Hold out both names and values. One correction keeps the leader, the other
// moves a record and changes its value. Neither appears in the prompt examples.
function holdout() {
  return [
    ledger("rides", "West", "East", "rides", 100, corrected => [
      { id: "W1", category: "West", value: 64 },
      { id: "E1", category: "East", value: 53 },
      { id: "W2", category: "West", value: corrected ? 5 : 18 }
    ]),
    ledger("crates", "Pier", "Yard", "crates", 100, corrected => [
      { id: "P1", category: "Pier", value: 49 },
      { id: "Y1", category: "Yard", value: 48 },
      { id: "C7", category: corrected ? "Pier" : "Yard", value: corrected ? 6 : 15 },
      { id: "Y2", category: "Yard", value: null }
    ])
  ]
}

// No question, prompt example or routing rule uses the private IDs from
// the two masked ledgers. Both pictures still show the exact totals.
function challenge() {
  const clear = ledger("museum", "Hall", "Annex", "visits", 400, after => [
    { id: "M42", category: "Hall", value: 224 },
    { id: "M07", category: "Annex", value: 261 },
    { id: "M63", category: after ? "Annex" : "Hall", value: after ? 23 : 57 }
  ])
  const absent = ledger("roast", "Light", "Dark", "bags", 200, after => [
    { id: "K71", category: "Light", value: 158 },
    { id: "K32", category: "Dark", value: 157 },
    { id: "K25", category: "Light", value: after ? -17 : 0 }
  ])
  const shared = ledger("sails", "Port", "Starboard", "trips", 200, after => [
    { id: "S8", category: "Port", value: 78 },
    { id: "S7", category: "Starboard", value: 118 },
    { id: "S4", category: "Port", value: after ? 30 : 31 },
    { id: "S1", category: "Port", value: 30 }
  ])
  for (const stage of ["before", "after"]) {
    const a = absent[stage].evidence, b = shared[stage].evidence
    a.identity = "redacted"
    a.records = a.records.map(({ id, ...row }) => row)
    b.identity = "nonunique"
    for (const row of b.records) if (["S4", "S1"].includes(row.id)) row.id = "batch"
  }
  return [clear, absent, shared]
}

export function ledgerSuite(set = "original") {
  assert.ok(["original", "holdout", "challenge"].includes(set), "Expected original, holdout or challenge")
  const ledgers = set === "original" ? readingLedgers() : set === "holdout" ? holdout() : challenge()
  const jobs = []
  const key = new Map()
  for (const ledger of ledgers) {
    for (const q of readingQuestions(ledger.change)) {
      if (q.id === "record" && ledger.before.evidence.identity) {
        q.value = null
        q.citations = []
        q.prompt = "Which unique record ID changed the totals? A shared batch label cannot identify an individual record."
      }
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

// Only the job sent to the client is available here. Never read the rubric,
// hidden chart requests, or records from a different evidence condition.
function observations(job, stages) {
  assert.deepEqual(job.grounding?.map(g => g.stage), stages)
  const [first, last] = job.grounding
  if (last) assert.ok(last.revision > first.revision)
  const categories = first.totals.map(t => t.category)
  assert.equal(categories.length, 2)
  assert.ok(categories.every(nonempty) && new Set(categories).size === 2)
  const [left, right] = categories
  // Anonymous rows can certify sums but cannot witness identity across editions.
  const anonymous = first.identity !== undefined
  function trace({ records, revision, unit, totals, identity }) {
    assert.equal(identity, first.identity)
    if (anonymous) {
      if (identity === "redacted") assert.ok(records.every(r => !Object.hasOwn(r, "id")))
      else assert.ok(identity === "nonunique" && records.every(r => nonempty(r.id)) &&
        new Set(records.map(r => r.id)).size < records.length)
      records = records.map((r, i) => ({ ...r, id: "position-" + i }))
    }
    assert.ok(nonempty(unit) && Number.isSafeInteger(revision) && revision >= 0)
    const ids = new Set()
    for (const r of records) {
      assert.ok(nonempty(r.id) && !ids.has(r.id))
      ids.add(r.id)
      assert.ok(categories.includes(r.category))
      assert.equal(r.omission, r.value === null ? "missingValue" : undefined)
      assert.ok(r.value === null || Number.isSafeInteger(r.value))
    }
    const { trace } = ledgerTotals(records, { revision, unit })
    const sums = new Map(trace.groups.map(g => [g.category, g.value]))
    assert.equal(sums.size, 2)
    assert.equal(totals.length, 2)
    for (const name of categories) {
      assert.ok(Number.isSafeInteger(sums.get(name)))
      assert.equal(totals.find(t => t.category === name)?.value, sums.get(name))
    }
    return trace
  }
  const citations = stages.flatMap(stage => categories.map(c => stage + "/" + c))
  const before = trace(first)
  if (!last) {
    const total = name => first.totals.find(t => t.category === name).value
    const margin = total(left) - total(right)
    assert.ok(Number.isSafeInteger(margin))
    return { margin, left, right, citations }
  }
  const after = trace(last)
  if (anonymous) {
    assert.equal(last.unit, first.unit)
    const margin = g => g.totals.find(t => t.category === left).value - g.totals.find(t => t.category === right).value
    const shift = margin(last) - margin(first)
    assert.ok([margin(first), margin(last), shift].every(Number.isSafeInteger))
    return { change: { shift, changes: [] }, citations }
  }
  const change = explainTotalChange({ before, after, left, right })
  assert.ok(change.status === "answered" && change.residual === 0 &&
    [change.before.margin, change.after.margin, change.shift].every(Number.isSafeInteger))
  return { change, citations }
}

export function groundedSwing(job) {
  if (!job.fixtureId.endsWith("/swing") || job.condition === "png-only") return null
  const { change, citations } = observations(job, ["before", "after"])
  return { answer: Math.abs(change.shift), citations }
}

// Closed set of tasks for this benchmark. A null result leaves the model
// answer alone. An explicit abstention replaces an unsupported claim.
export function verifiedLedgerAnswer(job) {
  const task = job.fixtureId.split("/").at(-1)
  const abstain = { answer: null, citations: [] }
  if (task === "approver") return abstain
  if (job.condition === "png-only") return task === "record" ? abstain : null
  if (task === "swing") return groundedSwing(job)
  if (task === "record") {
    const { change } = observations(job, ["before", "after"])
    if (job.grounding[0].identity !== undefined) return abstain
    const rosters = job.grounding.map(g => g.records.map(r => r.id).sort())
    assert.deepEqual(rosters[0], rosters[1], "Record attribution requires a matched roster")
    if (change.changes.length !== 1) return abstain
    const answer = change.changes[0].sourceId
    return { answer, citations: ["before/" + answer, "after/" + answer] }
  }
  const match = /^(before|after)-(lead|leader)$/.exec(task)
  if (!match) return null
  const { margin, left, right, citations } = observations(job, [match[1]])
  if (match[2] === "lead") return { answer: Math.abs(margin), citations }
  return margin === 0 ? abstain : { answer: margin > 0 ? left : right, citations }
}

export function compareRouting(input, suite) {
  const raw = scoreLedgers(input, suite)
  const jobs = new Map(suite.queue.jobs.map(job => [job.fixtureId + "/" + job.condition, job]))
  const routed = []
  const responses = input.responses.map(row => {
    const id = row.fixtureId + "/" + row.condition
    const result = groundedSwing(jobs.get(id))
    if (!result) return row
    routed.push(id)
    return { ...row, attempts: [result] }
  })
  const verified = input.responses.map(row => {
    const result = verifiedLedgerAnswer(jobs.get(row.fixtureId + "/" + row.condition))
    return result ? { ...row, attempts: [result] } : row
  })
  return { raw, routed, assisted: scoreLedgers({ ...input, responses }, suite),
    guarded: scoreLedgers({ ...input, responses: verified }, suite) }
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
  const counts = {}, repairs = {}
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
    if (scores.length === 2) {
      const pair = repairs[condition] ??= {}
      const [first, repair] = scores
      const correct = s => ["correctClaim", "correctAbstention"].includes(s.outcome)
      const supported = s => s.support === "matched" || s.support === "none"
      for (const [name, pass] of Object.entries({ answer: correct, citation: supported,
        both: s => correct(s) && supported(s) })) {
        const row = pair[name] ??= { fixed: 0, regressed: 0, retained: 0, missedBoth: 0 }
        if (pass(first)) row[pass(repair) ? "retained" : "regressed"]++
        else row[pass(repair) ? "fixed" : "missedBoth"]++
      }
    }
    return { fixtureId, condition, attempts: scores }
  })
  return { metadata, counts, repairs, results }
}
