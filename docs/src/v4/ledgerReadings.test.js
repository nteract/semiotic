import { expect, it } from "vitest"
import challenge from "../../../evals/reports/v4-ledgers-qwen3vl-8b-2026-12-30/challenge.json"
import { deliveryCase } from "../../../experiments/semiotic-4/examples/ledger-readings.mjs"
import { verifiedLedgerAnswer, compareRouting, groundedSwing, ledgerSuite, scoreLedgers } from "../../../scripts/lib/v4-ledger-eval.mjs"

const { queue } = ledgerSuite()

it("keeps totals, units and omitted records aligned without exposing a second snapshot or an answer key", () => {
  expect(queue.jobs).toHaveLength(42)
  const counts = {}
  for (const job of queue.jobs) {
    const { fixtureId, images, grounding, condition } = job
    counts[condition] = (counts[condition] ?? 0) + 1
    const [ledger, name] = fixtureId.split("/")
    const stages = name.includes("-") ? [name.split("-")[0]] : ["before", "after"]
    expect(images).toEqual(condition === "grounding-only" ? undefined : stages.map(stage => ledger + "-" + stage + ".png"))
    expect(grounding?.map(g => g.stage)).toEqual(condition === "png-only" ? undefined : stages)
    expect(JSON.stringify(job)).not.toMatch(/"(leader|answer|citations|changes|shift|expected)"/)
    if (!grounding) expect(JSON.stringify(job)).not.toMatch(/Refund|B18/)
    for (const { totals, unit, records, stage } of grounding ?? []) {
      const corrected = stage === "after"
      expect(unit).toBe(ledger === "orders" ? "USD" : "books")
      expect(totals.map(t => t.value)).toEqual(ledger === "orders" ?
        corrected ? [155, 147] : [150, 154] : corrected ? [30, 40] : [38, 32])
      for (const { value, category } of totals) {
        expect(records.filter(r => !r.omission && r.category === category).reduce((s, r) => s + r.value, 0)).toBe(value)
      }
      if (ledger === "orders") {
        expect(records.find(r => r.id === "Pending")).toMatchObject({ value: null, omission: "missingValue" })
        expect(records.find(r => r.id === "Gift").value).toBe(0)
      }
    }
  }
  expect(counts).toEqual({ "png-only": 14, "png-plus-grounding": 14, "grounding-only": 14 })
})

// Independent hand readings of the two fixtures in question order.
function oracle() {
  const values = {
    orders: ["South", 4, "North", 8, 12, "Refund", null],
    books: ["Grove", 6, "Lake", 10, 16, "B18", null],
  }
  const fields = ["before-leader", "before-lead", "after-leader", "after-lead", "swing", "record", "approver"]
  const responses = queue.jobs.map(({ fixtureId, condition }) => {
    const [ledger, name] = fixtureId.split("/")
    const index = fields.indexOf(name)
    const answer = name === "record" && condition === "png-only" ? null : values[ledger][index]
    const labels = ledger === "orders" ? ["North", "South"] : ["Lake", "Grove"]
    const stages = index < 2 ? ["before"] : index < 4 ? ["after"] : ["after", "before"]
    const citations = answer === null ? [] : stages.flatMap(stage =>
      (name === "record" ? [answer] : labels).map(id => stage + "/" + id))
    return { fixtureId, condition, attempts: [{ answer, citations }] }
  })
  return { metadata: { fixtureRevision: queue.fixtureRevision, date: "2026-12-20", modelId: "test", clientVersion: "1" }, responses }
}

it("grounds all 34 answerable readings and expects eight abstentions across the two ledgers", () => {
  const { counts, results } = scoreLedgers(oracle())
  expect(results.filter(r => r.attempts[0].outcome === "correctAbstention")).toHaveLength(8)
  expect(results.filter(r => r.attempts[0].outcome === "correctClaim" && r.attempts[0].support === "matched")).toHaveLength(34)
  expect(counts["png-only/comparison/first"]).toMatchObject({ total: 6, correctClaim: 2, correctAbstention: 4 })
  expect(counts["grounding-only/comparison/first"]).toMatchObject({ total: 6, correctClaim: 4, correctAbstention: 2 })
})

it("separates a lucky guess, unsupported citations, stale answers, missed answers and repairs", () => {
  const input = oracle()
  const change = (id, condition, answer, citations) => {
    const row = input.responses.find(r => r.fixtureId === id && r.condition === condition)
    row.attempts.unshift({ answer, citations })
  }
  change("orders/record", "png-only", "Refund", ["before/Refund", "after/Refund"])
  change("orders/after-leader", "png-only", "South", ["before/North", "before/South"])
  change("books/record", "grounding-only", "B18", ["before/B18", "before/B18"])
  change("orders/swing", "grounding-only", null, [])
  change("books/approver", "grounding-only", "manager", [])
  const { counts } = scoreLedgers(input)
  expect(counts["png-only/after/first"]).toMatchObject({ incorrectClaim: 1, invalid: 1 })
  expect(counts["png-only/comparison/first"]).toMatchObject({ unsupportedClaim: 1, invalid: 1 })
  expect(counts["png-only/comparison/repair"]).toMatchObject({ total: 1, correctAbstention: 1, none: 1 })
  expect(counts["grounding-only/comparison/first"]).toMatchObject({ invalid: 1, missedAnswer: 1, unsupportedClaim: 1, missing: 1 })
  expect(counts["grounding-only/comparison/repair"]).toMatchObject({ total: 3, correctClaim: 2, matched: 2, correctAbstention: 1 })
})

it("rejects incomplete, mixed, duplicate and stale runs instead of silently changing the denominator", () => {
  for (const mutate of [
    input => input.responses.pop(),
    input => { input.responses[0] = input.responses[1] },
    input => { input.responses[0].condition = "other" },
    input => { input.responses[0].attempts = [] },
    input => { input.responses[0].attempts[0].answer = "" },
    input => { input.metadata.date = "2026-02-29" },
    input => { input.metadata.fixtureRevision = "older" },
  ]) {
    const input = oracle()
    mutate(input)
    expect(() => scoreLedgers(input)).toThrow()
  }
})

it("calculates the size of the signed change from supplied records, including a lead that shrinks", () => {
  const checked = []
  for (const suite of [ledgerSuite(), ledgerSuite("holdout")]) {
    for (const job of suite.queue.jobs) {
      const result = groundedSwing(job)
      if (!job.fixtureId.endsWith("/swing") || job.condition === "png-only") {
        expect(result).toBeNull()
        continue
      }
      checked.push(result.answer)
      expect(result.citations).toEqual(suite.key.get(job.fixtureId).citations)
      const shuffled = structuredClone(job)
      shuffled.grounding[1].totals.reverse()
      shuffled.grounding[1].records.reverse()
      expect(groundedSwing(shuffled)).toEqual(result)
    }
  }
  expect(checked).toEqual([12, 12, 16, 16, 13, 13, 21, 21])
})

it("preserves the first attempt, image-only errors and the scoring denominator", () => {
  const input = oracle()
  for (const row of input.responses.filter(row => row.fixtureId.endsWith("/swing"))) row.attempts[0].answer = 42
  const original = structuredClone(input)
  const { raw, assisted, routed } = compareRouting(input, ledgerSuite())
  expect(input).toEqual(original)
  expect(raw).toEqual(scoreLedgers(input))
  expect(routed).toHaveLength(4)
  expect(assisted.results).toHaveLength(42)
  const wrong = report => report.results.filter(row => row.attempts[0].outcome === "incorrectClaim")
  expect(wrong(raw)).toHaveLength(6)
  expect(wrong(assisted).map(row => row.condition)).toEqual(["png-only", "png-only"])
  expect(() => compareRouting(input, ledgerSuite("holdout"))).toThrow(/revision/)
})

it("refuses to silently reconcile malformed snapshots or unknown omissions", () => {
  for (const mutate of [
    g => g.reverse(),
    g => g[1].revision = g[0].revision,
    g => g[1].unit = "EUR",
    g => g[1].totals[0].value++,
    g => g[0].records.pop(),
    g => g[1].records[0].omission = "filtered",
    g => g[0].records[0].value = Number.MAX_SAFE_INTEGER + 1,
    g => g[1].records[1].id = g[1].records[0].id,
  ]) {
    const job = structuredClone(queue.jobs.find(j => j.fixtureId === "orders/swing" && j.grounding))
    mutate(job.grounding)
    expect(() => groundedSwing(job)).toThrow()
  }
})

it("answers only the defined ledger tasks from the observations sent to that client", () => {
  for (const suite of [ledgerSuite(), ledgerSuite("holdout")]) {
    for (const job of suite.queue.jobs) {
      const q = suite.key.get(job.fixtureId)
      const result = verifiedLedgerAnswer(job)
      if (job.condition !== "png-only") expect(result).toEqual({ answer: q.value, citations: q.citations })
      else if (["record", "approver"].includes(q.id)) expect(result).toEqual({ answer: null, citations: [] })
      else expect(result).toBeNull()
    }
  }
})

it("distinguishes identical totals, refuses ambiguous edits and rejects unmatched rosters", () => {
  const job = structuredClone(queue.jobs.find(j => j.fixtureId === "books/record" && j.grounding))
  const alternative = deliveryCase("B12", 22)
  expect(verifiedLedgerAnswer(job).answer).toBe("B18")
  expect(alternative.after.evidence.totals).toEqual(job.grounding[1].totals)
  job.grounding[1] = alternative.after.evidence
  const { records } = job.grounding[1]
  records.reverse()
  expect(verifiedLedgerAnswer(job)).toEqual({ answer: "B12", citations: ["before/B12", "after/B12"] })
  records.find(r => r.id === "B12").value++
  records.find(r => r.id === "B23").value--
  expect(verifiedLedgerAnswer(job)).toEqual({ answer: null, citations: [] })
  records[0].id = "foreign"
  expect(() => verifiedLedgerAnswer(job)).toThrow(/matched roster/)
})

it("reports the guarded replay separately and never invents a winner", () => {
  const input = oracle()
  for (const row of input.responses) row.attempts = [{ answer: "manager", citations: [] }]
  const { guarded, raw } = compareRouting(input, ledgerSuite())
  const count = report => report.results.filter(r => r.attempts[0].outcome === "unsupportedClaim").length
  expect(count(raw)).toBe(8)
  expect(count(guarded)).toBe(0)
  expect(guarded.results.filter(r => r.attempts[0].outcome === "incorrectClaim")).toHaveLength(10)
  const job = structuredClone(queue.jobs.find(j => j.fixtureId === "books/before-leader" && j.grounding))
  job.grounding[0] = deliveryCase("B18", 16).before.evidence
  expect(verifiedLedgerAnswer(job)).toEqual({ answer: null, citations: [] })
  job.fixtureId = "books/before-lead"
  expect(verifiedLedgerAnswer(job).answer).toBe(0)
})

it("separates masked identity from verified totals on fresh ledgers", () => {
  const suite = ledgerSuite("challenge")
  const jobs = suite.queue.jobs
  expect(jobs).toHaveLength(63)
  for (const job of jobs.filter(j => j.grounding)) {
    const q = suite.key.get(job.fixtureId)
    expect(verifiedLedgerAnswer(job)).toEqual({ answer: q.value, citations: q.citations })
  }
  for (const [name, gap] of [["roast", 17], ["sails", 1]]) {
    const job = structuredClone(jobs.find(j => j.fixtureId === name + "/record" && j.grounding))
    expect(JSON.stringify(job)).not.toMatch(/K25|S4|S1"/)
    expect(verifiedLedgerAnswer(job)).toEqual({ answer: null, citations: [] })
    job.fixtureId = name + "/swing"
    expect(groundedSwing(job).answer).toBe(gap)
    job.grounding[1].identity = "unverified"
    expect(() => groundedSwing(job)).toThrow()
  }
})

it("accounts for repairs that regress an answer or only fix citations", () => {
  const input = oracle()
  const a = input.responses.find(r => r.condition === "png-only" && r.fixtureId === "orders/swing")
  a.attempts.push({ ...a.attempts[0], answer: 7 })
  const b = input.responses.find(r => r.condition === "png-only" && r.fixtureId === "books/swing")
  b.attempts.unshift({ ...b.attempts[0], citations: [] })
  const pair = scoreLedgers(input).repairs["png-only"]
  expect(pair.answer).toMatchObject({ retained: 1, regressed: 1 })
  expect(pair.citation).toMatchObject({ fixed: 1, retained: 1 })
  expect(pair.both).toMatchObject({ fixed: 1, regressed: 1 })
})

it("can replay the archived paired trial without a model or private scoring inputs", () => {
  const { raw, guarded } = compareRouting(challenge, ledgerSuite("challenge"))
  const count = (report, category) => report.results.filter(r => r.attempts[0].outcome === category).length
  expect(count(raw, "correctClaim")).toBe(40)
  expect(count(raw, "correctAbstention")).toBe(13)
  expect(count(guarded, "correctClaim")).toBe(44)
  expect(count(guarded, "correctAbstention")).toBe(16)
  for (const row of Object.values(raw.repairs)) {
    expect(row.both.retained + row.both.missedBoth).toBe(21)
    expect(row.answer.fixed + row.answer.regressed).toBe(0)
  }
})
